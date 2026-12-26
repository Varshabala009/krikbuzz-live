import { z } from "zod";
import { AdminEmail, AdminPassword, UserName } from "./auth/fields.js";

const flag = (fallback: "true" | "false") =>
  z.enum(["true", "false"]).default(fallback).transform((v) => v === "true");

/** `KEY=` in a .env file means "not set", not "set to an empty string". */
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((v) => (v === "" ? undefined : v), schema.optional());

/** JWTs are signed with HS256, whose key should be at least 256 bits. */
export const MIN_JWT_SECRET_LENGTH = 32;

/**
 * `false` (default): ignore X-Forwarded-For and use the socket address.
 * A whole number n: trust the last n proxies, so request.ip is the address the nearest
 * proxy saw. The right number depends on the host and must be checked on the live link.
 */
const TrustProxy = z
  .string()
  .regex(/^(false|\d{1,2})$/, "must be false or a whole number of proxy hops")
  .default("false")
  .transform((v) => (v === "false" ? false : Number(v)));

/** The database settings, shared by the server and `npm run migrate`. */
export const DatabaseEnv = z.object({
  DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\//, "must be a postgres:// URL"),
  /** true: connect with TLS and verify the server certificate (hosted providers); false: plain (local) */
  DATABASE_SSL: optional(z.enum(["true", "false"])).transform((v) => v === "true"),
  /**
   * PEM text of the CA that signed the database's certificate, for providers that use their
   * own CA. Used only when DATABASE_SSL=true. A host's single-line field can hold it with
   * literal \n for the line breaks; those become real newlines here.
   */
  DATABASE_CA_CERT: optional(
    z
      .string()
      .transform((v) => v.replace(/\\n/g, "\n").replace(/\r\n/g, "\n").trim())
      .refine((v) => /^-----BEGIN CERTIFICATE-----\n[\s\S]+\n-----END CERTIFICATE-----$/.test(v), "must be PEM text from -----BEGIN CERTIFICATE----- to -----END CERTIFICATE-----"),
  ),
  /** connections the server keeps open; free database tiers allow only a few */
  DB_POOL_MAX: optional(z.coerce.number().int().min(1).max(100)).transform((v) => v ?? 5),
});

// Parsed once at startup so a bad value fails fast instead of surfacing mid-match.
// The simulator's own settings (SIM_INTERVAL_MS, SIM_DEV_CONTROLS) are read by sim/config.ts.
const EnvSchema = z
  .object({
    NODE_ENV: optional(z.string()),
    /** most hosts inject PORT themselves */
    PORT: optional(z.coerce.number().int().min(1).max(65535)).transform((v) => v ?? 3000),
    /** 0.0.0.0 so the host's proxy can reach the server */
    HOST: optional(z.string().min(1)).transform((v) => v ?? "0.0.0.0"),
    ...DatabaseEnv.shape,
    /** run the always-live demo simulator inside the server; tests turn it off */
    SIM_ENABLED: flag("true"),
    /** apply pending migrations at startup, under the advisory lock; tests turn it off */
    MIGRATE_ON_START: flag("true"),
    JWT_SECRET: z.string({ error: "is required" }).min(MIN_JWT_SECRET_LENGTH, `must be at least ${MIN_JWT_SECRET_LENGTH} characters`),
    ADMIN_EMAIL: optional(AdminEmail),
    ADMIN_PASSWORD: optional(AdminPassword),
    ADMIN_NAME: optional(UserName).transform((v) => v ?? "Admin"),
    TRUST_PROXY: optional(TrustProxy).transform((v) => v ?? false),
    // AI: both keys are optional. With neither, commentary uses its template line and Ask
    // answers only what code can match: the app works, just without the model.
    GEMINI_API_KEY: optional(z.string().min(10)),
    GEMINI_MODEL: optional(z.string().min(1)).transform((v) => v ?? "gemini-3.5-flash-lite"),
    GROQ_API_KEY: optional(z.string().min(10)),
    GROQ_MODEL: optional(z.string().min(1)).transform((v) => v ?? "openai/gpt-oss-20b"),
    /** hourly caps per kind, shared across instances (ai_usage); beyond them the fallback is used */
    // live commentary (wickets, fours, sixes on Gemini) gets 5 of Gemini's 15 calls a minute and
    // 200 of its 500 a day; the rest is kept for chat checks and Ask. Counted in ai_calls.
    AI_COMMENTARY_PER_MINUTE: optional(z.coerce.number().int().min(0)).transform((v) => v ?? 5),
    AI_COMMENTARY_PER_HOUR: optional(z.coerce.number().int().min(0)).transform((v) => v ?? 40),
    AI_COMMENTARY_PER_DAY: optional(z.coerce.number().int().min(0)).transform((v) => v ?? 200),
    AI_ASK_PER_HOUR: optional(z.coerce.number().int().min(0)).transform((v) => v ?? 60),
    AI_MODERATION_PER_HOUR: optional(z.coerce.number().int().min(0)).transform((v) => v ?? 300),
    /** chat-check and Ask calls per minute (in memory); with commentary's 5 that is Gemini's 15 */
    AI_CALLS_PER_MINUTE: optional(z.coerce.number().int().min(1)).transform((v) => v ?? 10),
  })
  .superRefine((env, ctx) => {
    const hasEmail = env.ADMIN_EMAIL !== undefined;
    const hasPassword = env.ADMIN_PASSWORD !== undefined;
    if (hasEmail !== hasPassword) {
      ctx.addIssue({ code: "custom", path: [hasEmail ? "ADMIN_PASSWORD" : "ADMIN_EMAIL"], message: "set ADMIN_EMAIL and ADMIN_PASSWORD together, or neither" });
    } else if (!hasEmail && env.NODE_ENV === "production") {
      ctx.addIssue({ code: "custom", path: ["ADMIN_EMAIL"], message: "ADMIN_EMAIL and ADMIN_PASSWORD are required when NODE_ENV=production" });
    }
  });

export type Env = z.infer<typeof EnvSchema>;

/** The admin account to seed, or null when the pair is not set (allowed outside production). */
export function adminFromEnv(env: Env): { email: string; password: string; name: string } | null {
  if (env.ADMIN_EMAIL === undefined || env.ADMIN_PASSWORD === undefined) return null;
  return { email: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD, name: env.ADMIN_NAME };
}

export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  const result = EnvSchema.safeParse(source);
  if (!result.success) {
    // names and rules only, never the values: they may hold secrets such as the database password
    const problems = result.error.issues.map((issue) => `${issue.path.join(".")} ${issue.message}`).join("; ");
    throw new Error(`Invalid environment variables: ${problems}`);
  }
  return result.data;
}
