import { defineConfig } from "vitest/config";
import path from "path";
export default defineConfig({
  test: { environment: "node", include: ["tests/**/*.test.ts"], env: { SD_DB_MEMORY: "1" } },
  resolve: { alias: { "@": path.resolve(__dirname, ".") } },
});
