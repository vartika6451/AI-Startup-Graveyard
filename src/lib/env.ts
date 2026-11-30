import { z } from "./validation/index.ts";

/**
 * Server-side environment validation. Read lazily (not at import time) so
 * `next build` does not require runtime secrets. Never import this from a
 * client component. AUTH_SECRET is optional because sessions are opaque DB-backed
 * tokens; it is only used as a salt to verify legacy password hashes, so it has no
 * length requirement (existing deployments may carry a short value).
 */

const envSchema = z.object({
  DATABASE_URL: z.string().min(1),
  AUTH_SECRET: z.string().min(1).optional(),
  NODE_ENV: z.enum(["development", "test", "production"]).optional(),
  OPENAI_API_KEY: z.string().min(1).optional(),
  ANTHROPIC_API_KEY: z.string().min(1).optional(),
  LEGACY_PASSWORD_SALT: z.string().min(1).optional(),
  // Predictive Risk Engine explanation provider. Disabled unless RISK_LLM_PROVIDER is set.
  RISK_LLM_PROVIDER: z.enum(["none", "openai-compatible"]).optional(),
  RISK_LLM_API_KEY: z.string().min(1).optional(),
  RISK_LLM_BASE_URL: z.string().min(1).optional(),
  RISK_LLM_MODEL: z.string().min(1).optional(),
  RISK_LLM_ALLOWED_HOSTS: z.string().min(1).optional(),
  RISK_LLM_TIMEOUT_MS: z.string().min(1).optional(),
  RISK_LLM_MAX_CONCURRENT: z.string().min(1).optional(),
});

export type Env = {
  DATABASE_URL: string;
  AUTH_SECRET: string | undefined;
  NODE_ENV: "development" | "test" | "production" | undefined;
  OPENAI_API_KEY: string | undefined;
  ANTHROPIC_API_KEY: string | undefined;
  LEGACY_PASSWORD_SALT: string | undefined;
  RISK_LLM_PROVIDER: "none" | "openai-compatible" | undefined;
  RISK_LLM_API_KEY: string | undefined;
  RISK_LLM_BASE_URL: string | undefined;
  RISK_LLM_MODEL: string | undefined;
  RISK_LLM_ALLOWED_HOSTS: string | undefined;
  RISK_LLM_TIMEOUT_MS: string | undefined;
  RISK_LLM_MAX_CONCURRENT: string | undefined;
};

export function parseEnv(source: Record<string, string | undefined>): Env {
  const picked: Record<string, string | undefined> = {};
  for (const key of Object.keys(envSchema.shape)) {
    const value = source[key];
    picked[key] = value === "" ? undefined : value;
  }
  const result = envSchema.safeParse(picked);
  if (!result.success) {
    // Names only: never echo values.
    throw new Error(`Invalid environment configuration: ${result.error.message}`);
  }
  const d = result.data;
  return {
    DATABASE_URL: d.DATABASE_URL,
    AUTH_SECRET: d.AUTH_SECRET,
    NODE_ENV: d.NODE_ENV,
    OPENAI_API_KEY: d.OPENAI_API_KEY,
    ANTHROPIC_API_KEY: d.ANTHROPIC_API_KEY,
    LEGACY_PASSWORD_SALT: d.LEGACY_PASSWORD_SALT,
    RISK_LLM_PROVIDER: d.RISK_LLM_PROVIDER,
    RISK_LLM_API_KEY: d.RISK_LLM_API_KEY,
    RISK_LLM_BASE_URL: d.RISK_LLM_BASE_URL,
    RISK_LLM_MODEL: d.RISK_LLM_MODEL,
    RISK_LLM_ALLOWED_HOSTS: d.RISK_LLM_ALLOWED_HOSTS,
    RISK_LLM_TIMEOUT_MS: d.RISK_LLM_TIMEOUT_MS,
    RISK_LLM_MAX_CONCURRENT: d.RISK_LLM_MAX_CONCURRENT,
  };
}

let cached: Env | undefined;

export function getEnv(): Env {
  if (!cached) cached = parseEnv(process.env);
  return cached;
}
