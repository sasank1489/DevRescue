import { z } from "zod";
export const ReadinessMode = z.enum(["accepting", "misconfigured"]);
export const RequestTimeoutMs = z.number().int().min(25).max(1250);
export const RecoveryConfig = z.strictObject({
  requestTimeoutMs: RequestTimeoutMs,
  readinessMode: ReadinessMode,
});
export type RecoveryConfig = z.infer<typeof RecoveryConfig>;
export const RecoveryChange = z.discriminatedUnion("field", [
  z.strictObject({ field: z.literal("requestTimeoutMs"), value: RequestTimeoutMs }),
  z.strictObject({ field: z.literal("readinessMode"), value: ReadinessMode }),
]);
