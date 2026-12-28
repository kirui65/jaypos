import type { RequestHandler, Response } from "express";

export function shopUnavailable(response: Response) {
  return response
    .set("Cache-Control", "no-store")
    .status(503)
    .json({ error: "The shop is temporarily unavailable. Please try again later." });
}

// Express 4 does not forward rejected promises from async request handlers.
export function shopEndpoint(handler: RequestHandler): RequestHandler {
  return (request, response, next) => {
    Promise.resolve(handler(request, response, next)).catch((error: unknown) => {
      if (response.headersSent) return next(error);
      console.error(
        "Shop request failed",
        request.path,
        error instanceof Error ? error.name : "Error",
      );
      shopUnavailable(response);
    });
  };
}
