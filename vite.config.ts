/// <reference types="vitest/config" />
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv, type Plugin } from "vite";
import { handle } from "./server/handler.ts";
import { folderStorage } from "./server/storage.ts";

/** On this computer the API runs inside Vite and keeps its data in the data folder. */
function localApi(password: string | null, folder: string): Plugin {
  return {
    name: "local-api",
    configureServer(server) {
      const storage = folderStorage(folder);
      server.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith("/api/")) return next();
        try {
          const chunks: Buffer[] = [];
          for await (const chunk of req) chunks.push(chunk);
          const request = new Request(`http://${req.headers.host}${req.url}`, {
            method: req.method, headers: Object.entries(req.headers).map(([k, v]): [string, string] => [k, String(v)]),
            body: chunks.length ? Buffer.concat(chunks) : undefined,
          });
          const answer = await handle(request, { storage, password, ip: "local" });
          res.writeHead(answer.status, Object.fromEntries(answer.headers));
          res.end(Buffer.from(await answer.arrayBuffer()));
        } catch (error) { next(error); }
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  return {
    plugins: [react(), localApi(env.APP_PASSWORD || null, env.DATA_DIR || "data")],
    server: { host: "127.0.0.1", port: Number(env.PORT) || 5173, strictPort: true, watch: { ignored: ["**/data/**", "**/.netlify/**"] } },
    test: { include: ["tests/**/*.test.ts"], testTimeout: 30_000 },
  };
});
