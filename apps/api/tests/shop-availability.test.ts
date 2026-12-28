import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { prisma } from "../src/db.js";

vi.mock("../src/db.js", () => ({
  prisma: {
    shop: { findUnique: vi.fn() },
    user: { findFirst: vi.fn() },
    authSession: { findUnique: vi.fn() },
  },
}));

describe("shop availability during deployment", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it("keeps the web process healthy and blocks API traffic without a production database", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("DATABASE_URL", "");
    const app = createApp();
    await request(app).get("/health").expect(200);
    await request(app).get("/api/brand").expect("Cache-Control", "no-store").expect(503);
    await request(app).post("/api/auth/login").send({}).expect(503);
    await request(app).get("/api/sales").expect(503);
    expect(prisma.shop.findUnique).not.toHaveBeenCalled();
  });

  it("recovers when the configured shop becomes available", async () => {
    vi.stubEnv("PUBLIC_SHOP_SLUG", "main");
    vi.mocked(prisma.shop.findUnique).mockResolvedValueOnce(null);
    const app = createApp();
    await request(app).get("/api/brand").expect(503);
    vi.mocked(prisma.shop.findUnique).mockResolvedValueOnce({
      id: "1",
      slug: "main",
      name: "Shop",
      phone: null,
      address: null,
      kraPin: null,
      logoUrl: null,
      settingsJson: { brand_name: "Restored shop" },
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const brand = await request(app).get("/api/brand").expect(200);
    expect(brand.body.brandName).toBe("Restored shop");
  });

  it("handles database failures on login page requests without leaking connection details", async () => {
    vi.stubEnv("PUBLIC_SHOP_SLUG", "main");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const failure = new Error("private database details");
    vi.mocked(prisma.shop.findUnique).mockRejectedValueOnce(failure);
    vi.mocked(prisma.user.findFirst).mockRejectedValueOnce(failure);
    vi.mocked(prisma.authSession.findUnique).mockRejectedValueOnce(failure);
    const app = createApp();
    const results = await Promise.all([
      request(app).get("/api/brand"),
      request(app).get("/api/auth/me").set("Cookie", "ej_session=test"),
      request(app).post("/api/auth/login").send({ identifier: "tester", pin: "1234" }),
    ]);
    for (const result of results) {
      expect(result.status).toBe(503);
      expect(result.text).not.toContain(failure.message);
      expect(result.headers["set-cookie"]).toBeUndefined();
    }
    expect(JSON.stringify(log.mock.calls)).not.toContain(failure.message);
    await request(app).get("/health").expect(200);
  });
});
