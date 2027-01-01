import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    // Unit tests never connect anywhere; these only satisfy the required settings.
    env: {
      DATABASE_URL: "postgresql://test:test@localhost:1/test",
      REDIS_URL: "redis://localhost:1/0",
      LLM_API_KEY: "test-key",
      LOG_LEVEL: "silent",
    },
  },
});
