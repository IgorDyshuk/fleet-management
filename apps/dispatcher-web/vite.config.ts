import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath, URL } from "node:url";

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Transitional bridge to the mobile app's platform-independent domain modules.
  resolve: { alias: { "@": fileURLToPath(new URL("../fleet-mobile/src", import.meta.url)) } },
  base: "/fleet-management/",
});
