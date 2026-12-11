import { defineConfig, devices } from "@playwright/test";

const liveBaseURL = process.env.GEOROUTE_LIVE_BASE_URL;

export default defineConfig({
  testDir: "./tests",
  use: {
    baseURL: liveBaseURL ?? "http://127.0.0.1:15173",
    ...devices["Desktop Chrome"],
  },
  webServer: liveBaseURL ? undefined : [
    {
      command: "node tests/health-api.mjs",
      url: "http://127.0.0.1:15180/api/v1/health",
    },
    {
      command: "npm run dev -- --port 15173",
      url: "http://127.0.0.1:15173",
      env: {
        GEOROUTE_API_PROXY_TARGET: "http://127.0.0.1:15180",
        VITE_MAP_STYLE_URL: "",
      },
    },
  ],
});
