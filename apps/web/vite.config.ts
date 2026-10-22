import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const webPort = Number(process.env.SCENEMATE_WEB_PORT ?? 5173);
const mcpPort = Number(process.env.SCENEMATE_MCP_PORT ?? 3001);

export default defineConfig({
  plugins: [react()],
  server: {
    port: webPort,
    strictPort: true,
    proxy: {
      "/mcp": {
        target: `http://127.0.0.1:${mcpPort}`,
        changeOrigin: true,
      },
      "/health": {
        target: `http://127.0.0.1:${mcpPort}`,
        changeOrigin: true,
      },
    },
  },
});
