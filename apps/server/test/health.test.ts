import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { createPool } from "../src/db/pool.js";
import type { Pool } from "../src/db/pool.js";
import { loadEnv } from "../src/env.js";

describe("GET /api/health", () => {
  let app: FastifyInstance | undefined;

  afterEach(async () => {
    await app?.close();
  });

  it("returns 200 with {status: ok}", async () => {
    app = await buildApp();
    const res = await app.inject({ method: "GET", url: "/api/health" });

    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toMatch(/application\/json/);
    expect(res.json()).toEqual({ status: "ok" });
  });

  it("returns 404 for an unknown route", async () => {
    app = await buildApp();
    const res = await app.inject({ method: "GET", url: "/api/nope" });

    expect(res.statusCode).toBe(404);
  });
});

describe("GET /api/health without a working database", () => {
  let app: FastifyInstance | undefined;
  let pool: Pool | undefined;

  afterEach(async () => {
    await app?.close();
    await pool?.end();
  });

  it("still answers 200, while a database route fails with the error shape and no stack", async () => {
    // port 1: nothing listens there, so every query fails
    pool = createPool("postgres://nobody:nothing@127.0.0.1:1/none", () => undefined);
    app = await buildApp({ pool });

    const health = await app.inject({ method: "GET", url: "/api/health" });
    expect(health.statusCode).toBe(200);
    expect(health.json()).toEqual({ status: "ok" });

    const matches = await app.inject({ method: "GET", url: "/api/matches" });
    expect(matches.statusCode).toBe(500);
    expect(matches.json()).toEqual({ error: { code: "INTERNAL", message: "internal server error" } });
  });
});

describe("loadEnv", () => {
  const DB = { DATABASE_URL: "postgres://user:secret@localhost:5432/krikbuzz", JWT_SECRET: "j".repeat(32) };

  it("requires DATABASE_URL", () => {
    expect(() => loadEnv({})).toThrow(/DATABASE_URL/);
  });

  it("never puts a value in its error message", () => {
    expect(() => loadEnv({ DATABASE_URL: "mysql://user:secret@x/y" })).toThrow(/^(?!.*secret).*DATABASE_URL/);
  });

  it("applies defaults when only DATABASE_URL and JWT_SECRET are set", () => {
    expect(loadEnv(DB)).toEqual({ ...DB, PORT: 3000, HOST: "0.0.0.0", DATABASE_SSL: false, DB_POOL_MAX: 5, SIM_ENABLED: true, MIGRATE_ON_START: true, ADMIN_NAME: "Admin", TRUST_PROXY: false, GEMINI_MODEL: "gemini-3.5-flash-lite", GROQ_MODEL: "openai/gpt-oss-20b", AI_COMMENTARY_PER_MINUTE: 5, AI_COMMENTARY_PER_HOUR: 40, AI_COMMENTARY_PER_DAY: 200, AI_ASK_PER_HOUR: 60, AI_MODERATION_PER_HOUR: 300, AI_CALLS_PER_MINUTE: 10 });
  });

  it("reads SIM_ENABLED and MIGRATE_ON_START as true or false only", () => {
    expect(loadEnv({ ...DB, SIM_ENABLED: "false", MIGRATE_ON_START: "false" })).toMatchObject({ SIM_ENABLED: false, MIGRATE_ON_START: false });
    expect(() => loadEnv({ ...DB, SIM_ENABLED: "yes" })).toThrow(/SIM_ENABLED/);
  });

  it("rejects a non-numeric PORT", () => {
    expect(() => loadEnv({ ...DB, PORT: "abc" })).toThrow(/PORT/);
  });
});
