/**
 * Environment configuration.
 *
 * Parsed lazily rather than at module load, so `next build` succeeds on a
 * machine with no secrets present. Anything genuinely unsafe is refused at
 * runtime in production instead of being silently defaulted.
 */

import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),

  DATABASE_FILE: z.string().min(1).default("./data/scoretrust.db"),

  AUTH_USERNAME: z.string().min(1).default("admin"),
  AUTH_PASSWORD_HASH: z.string().default(""),
  SESSION_SECRET: z.string().default(""),
  SESSION_TTL_HOURS: z.coerce.number().int().positive().max(720).default(12),

  OBSERVE_MODE: z.enum(["mock", "live"]).default("mock"),
  OBSERVE_API_BASE_URL: z.string().url().default("https://api.observe.ai"),
  OBSERVE_API_TOKEN: z.string().default(""),
  OBSERVE_WEBHOOK_SECRET: z.string().default("dev-webhook-secret-change-me"),

  MIN_SAMPLE_SIZE: z.coerce.number().int().positive().default(30),
  AUTO_SUBMIT_FLOOR: z.coerce.number().min(0).max(1).default(0.9),
  QUARANTINE_FLOOR: z.coerce.number().min(0).max(1).default(0.75),
});

export type Env = z.infer<typeof schema>;

let cached: Env | null = null;

export function env(): Env {
  if (cached) return cached;

  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const detail = parsed.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid environment configuration — ${detail}`);
  }

  const value = parsed.data;

  if (value.QUARANTINE_FLOOR > value.AUTO_SUBMIT_FLOOR) {
    throw new Error(
      "QUARANTINE_FLOOR must be at or below AUTO_SUBMIT_FLOOR, otherwise no question can ever land in the review band.",
    );
  }

  if (value.NODE_ENV === "production") {
    const missing: string[] = [];
    if (value.SESSION_SECRET.length < 32) missing.push("SESSION_SECRET (32+ characters)");
    if (!value.AUTH_PASSWORD_HASH) missing.push("AUTH_PASSWORD_HASH");
    if (value.OBSERVE_WEBHOOK_SECRET === "dev-webhook-secret-change-me") {
      missing.push("OBSERVE_WEBHOOK_SECRET (still the development default)");
    }
    if (missing.length > 0) {
      throw new Error(
        `Refusing to start in production without: ${missing.join(", ")}. Run \`npm run reset -- --password "..."\` to generate credentials.`,
      );
    }
  }

  cached = value;
  return value;
}

/** Development fallback so the app is usable straight after clone. */
export function sessionSecret(): Uint8Array {
  const configured = env().SESSION_SECRET;
  const secret =
    configured.length >= 32
      ? configured
      : "scoretrust-development-only-secret-do-not-use-in-production";
  return new TextEncoder().encode(secret);
}

/** Reset the cache. Tests only. */
export function resetEnvCache(): void {
  cached = null;
}
