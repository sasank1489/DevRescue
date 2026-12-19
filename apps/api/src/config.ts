import { resolve } from "node:path";
import { z, LogLevel } from "@devrescue/contracts";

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
    DATABASE_PATH: z.string().min(1).default(".devrescue-local/devrescue.sqlite"),
    OPERATOR_TOKEN: secret,
    DEMO_TOKEN: secret,
    LOG_LEVEL: LogLevel.default("info"),
    AI_LIVE_ENABLED: z.literal("false").default("false"),
  })
  .refine((value) => value.OPERATOR_TOKEN !== value.DEMO_TOKEN, { path: ["DEMO_TOKEN"] })
  .refine((value) => value.API_PORT !== value.DEMO_PORT, { path: ["DEMO_PORT"] });

export function loadConfig(env: NodeJS.ProcessEnv = process.env) {
  const result = schema.safeParse(env);
  if (!result.success)
    throw new Error(
      "Invalid configuration fields: " +
        result.error.issues.map((issue) => issue.path.join(".")).join(", "),
    );
  const config = result.data;
  const releasePath = resolve(".devrescue-local/devrescue.sqlite");
  const databasePath = resolve(config.DATABASE_PATH);
  if (
    (config.API_PORT !== 3001 && databasePath.toLowerCase() === releasePath.toLowerCase()) ||
    (env.NODE_ENV === "test" &&
      (!env.DATABASE_PATH || databasePath.toLowerCase() === releasePath.toLowerCase()))
  ) {
    throw new Error("An isolated database path is required for this launch");
  }
  return { ...config, DATABASE_PATH: databasePath };
}
export type Config = ReturnType<typeof loadConfig>;
