import type { FastifyInstance } from "fastify";

export interface HealthResponse {
  status: "ok";
}

export async function healthRoutes(app: FastifyInstance): Promise<void> {
  app.get("/api/health", async (): Promise<HealthResponse> => ({ status: "ok" }));
}
