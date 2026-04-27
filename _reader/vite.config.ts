import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  build: {
    minify: false,
    cssMinify: false,
    reportCompressedSize: false
  },
  server: {
    port: 5173,
    proxy: {
      "/api": "http://127.0.0.1:4174"
    }
  }
});
