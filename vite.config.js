// @ts-check
import { defineConfig, loadEnv } from "vite";
import { pathToFileURL } from "node:url";
import { join } from "node:path";

// In development, /api/token runs the same handler Vercel runs in production.
export default defineConfig(({ mode }) => {
  Object.assign(process.env, loadEnv(mode, process.cwd(), ""));
  return {
    plugins: [{
      name: "sic-api",
      configureServer(server) {
        server.middlewares.use(async (req, res, next) => {
          if (!req.url?.startsWith("/api/token")) return next();
          try {
            const mod = await import(pathToFileURL(join(process.cwd(), "api", "token.js")).href);
            const r = await mod.GET(new Request(`http://localhost${req.url}`));
            res.statusCode = r.status;
            r.headers.forEach((/** @type {string} */ v, /** @type {string} */ k) => res.setHeader(k, v));
            res.end(await r.text());
          } catch (e) {
            res.statusCode = 500;
            res.end(JSON.stringify({ error: String(e) }));
          }
        });
      },
    }],
  };
});
