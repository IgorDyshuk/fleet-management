import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath, URL } from "node:url";

// The mobile environment file is the shared API switch for both clients.
const mobileEnvDir = fileURLToPath(new URL("../fleet-mobile", import.meta.url));

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, mobileEnvDir, "EXPO_PUBLIC_API_");
  return {
  envDir: mobileEnvDir,
  define: {
    "import.meta.env.VITE_API_MODE": JSON.stringify(env.EXPO_PUBLIC_API_MODE ?? "http"),
    "import.meta.env.VITE_API_BASE_URL": JSON.stringify(env.EXPO_PUBLIC_API_BASE_URL ?? ""),
    "import.meta.env.VITE_API_TIMEOUT_MS": JSON.stringify(env.EXPO_PUBLIC_API_TIMEOUT_MS ?? "15000"),
  },
  plugins: [react(), tailwindcss()],
  // Transitional bridge to the mobile app's platform-independent domain modules.
  resolve: { alias: { "@": fileURLToPath(new URL("../fleet-mobile/src", import.meta.url)) } },
  base: "/fleet-management/",
  };
});
