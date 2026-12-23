import { defineConfig } from "vitest/config";
export default defineConfig({
  test: {
    include: ["apps/**/test/**/*.test.ts", "tests/**/*.test.ts"],
    fileParallelism: false,
    maxWorkers: 1,
    coverage: {
      provider: "v8",
      include: [
        "apps/api/src/{monitoring,telemetry}.ts",
        "apps/api/src/ai/{gateway,providers}.ts",
        "apps/api/src/recovery/{domain,verify,workflow}.ts",
      ],
      reporter: ["text", "json-summary"],
    },
  },
});
