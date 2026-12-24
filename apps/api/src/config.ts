import { resolve } from "node:path";
import { z, LogLevel, LocalImage } from "@devrescue/contracts";

const port = (fallback: number) =>
  z
    .string()
    .regex(/^\d+$/)
    .default(String(fallback))
    .transform(Number)
    .pipe(z.number().int().min(1024).max(65535));
const secret = z
  .string()
  .regex(/^[A-Za-z0-9_-]{24,128}$/)
  .refine((value) => !value.startsWith("replace-with-"));
const duration = (fallback: number, min: number, max: number) =>
  z
    .string()
    .regex(/^\d+$/)
    .default(String(fallback))
    .transform(Number)
    .pipe(z.number().int().min(min).max(max));
const publicOrigin = z.string().refine((value) => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.origin === value && !url.port;
  } catch {
    return false;
  }
});
const schema = z
  .object({
    API_HOST: z.literal("127.0.0.1").default("127.0.0.1"),
    API_PORT: port(3001),
    DEMO_HOST: z.literal("127.0.0.1").default("127.0.0.1"),
    DEMO_PORT: port(3002),
    WEB_ORIGIN: z
      .string()
      .regex(/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/)
      .refine((value) => Number(value.split(":").at(-1)) <= 65535)
      .default("http://127.0.0.1:3000"),
    DEVRESCUE_PUBLIC_ORIGIN: publicOrigin.optional(),
    DATABASE_PATH: z.string().min(1).default(".devrescue-local/devrescue.sqlite"),
    OPERATOR_TOKEN: secret,
    DEMO_TOKEN: secret,
    LOG_LEVEL: LogLevel.default("info"),
    AI_LIVE_ENABLED: z.enum(["false", "true"]).default("false"),
    AI_LIVE_ROUTES: z.string().max(8192).optional(),
    AI_DIAGNOSIS_LIVE_APPROVED: z.enum(["false", "true"]).default("false"),
    DEVRESCUE_SANDBOX_IMAGE_ID: LocalImage.optional(),
    AI_CACHE_TTL_MS: duration(600000, 1000, 3600000),
    PROBE_INTERVAL_MS: duration(2000, 500, 60000),
    PROBE_DEADLINE_MS: duration(1500, 500, 5000),
  })
  .refine((value) => value.OPERATOR_TOKEN !== value.DEMO_TOKEN, { path: ["DEMO_TOKEN"] })
  .refine((value) => value.API_PORT !== value.DEMO_PORT, { path: ["DEMO_PORT"] })
  .refine((value) => value.AI_LIVE_ENABLED === "false" || Boolean(value.AI_LIVE_ROUTES), {
    path: ["AI_LIVE_ENABLED"],
  });

export function loadConfig(env: NodeJS.ProcessEnv = process.env) {
  const result = schema.safeParse(env);
  if (!result.success)
    throw new Error(
      "Invalid configuration fields: " +
        result.error.issues.map((issue) => issue.path.join(".")).join(", "),
    );
  const config = result.data;
  if (config.DEVRESCUE_PUBLIC_ORIGIN && env.NODE_ENV !== "production")
    throw new Error("Public access requires production mode");
  const releasePath = resolve(".devrescue-local/devrescue.sqlite");
  const databasePath = resolve(config.DATABASE_PATH);
  if (
    (config.API_PORT !== 3001 && databasePath.toLowerCase() === releasePath.toLowerCase()) ||
    (env.NODE_ENV === "test" &&
      (!env.DATABASE_PATH || databasePath.toLowerCase() === releasePath.toLowerCase()))
  ) {
    throw new Error("An isolated database path is required for this launch");
  }
  return {
    ...config,
    WEB_ORIGIN: config.DEVRESCUE_PUBLIC_ORIGIN ?? config.WEB_ORIGIN,
    DATABASE_PATH: databasePath,
    providerSecrets: [env.GEMINI_API_KEY, env.GROQ_API_KEY, env.OPENROUTER_API_KEY].filter(
      (value): value is string => Boolean(value),
    ),
  };
}
export type Config = ReturnType<typeof loadConfig>;

export function isLocalApiHost(host: string | undefined, config: Config) {
  return host === "127.0.0.1:" + config.API_PORT;
}

export function isPublicApiHost(host: string | undefined, config: Config) {
  return Boolean(
    config.DEVRESCUE_PUBLIC_ORIGIN && host === new URL(config.DEVRESCUE_PUBLIC_ORIGIN).host,
  );
}
