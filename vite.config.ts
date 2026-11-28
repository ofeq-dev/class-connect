import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  root: "src/client",
  plugins: [react()],
  build: { outDir: "../../dist/client", emptyOutDir: true },
  server: {
    proxy: {
      "/api/": "http://127.0.0.1:3000",
      "/healthz": "http://127.0.0.1:3000",
      // Word links (cc.ofeq.dev/amber-otter-lamp) are redirects the server makes.
      "^/[a-z]+-[a-z]+-[a-z]+(\\?.*)?$": "http://127.0.0.1:3000",
    },
  },
});
