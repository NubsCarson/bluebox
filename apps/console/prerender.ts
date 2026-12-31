import fs from "node:fs";
import path from "node:path";
import { createServer, loadEnv, type Plugin } from "vite";
import type * as renderModule from "./src/site/render.tsx";

const MEASUREMENT_ID = /^G-[A-Z0-9]{4,20}$/;
const SEARCH_CONSOLE_TOKEN = /^[A-Za-z0-9_-]{20,100}$/;

function given(value: string | undefined, shape: RegExp): string | undefined {
  return value !== undefined && shape.test(value) ? value : undefined;
}

function hostedOrigin(raw: string | undefined): string | undefined {
  return raw !== undefined && URL.canParse(raw) && new URL(raw).protocol === "https:" ? new URL(raw).origin : undefined;
}

export function prerenderSite(): Plugin {
  let outDir = "";
  let mode = "production";
  return {
    name: "bluebox-prerender",
    apply: "build",
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
      mode = config.mode;
    },
    async closeBundle() {
      const env = { ...loadEnv(mode, import.meta.dirname, "VITE_"), ...process.env };
      const server = await createServer({
        root: import.meta.dirname,
        mode,
        appType: "custom",
        logLevel: "error",
        server: { middlewareMode: true, ws: false, watch: null },
        optimizeDeps: { noDiscovery: true },
      });
      try {
        const { buildSite } = (await server.ssrLoadModule("/src/site/render.tsx")) as typeof renderModule;
        const template = fs.readFileSync(path.join(outDir, "index.html"), "utf8");
        const files = buildSite(template, {
          hosted: hostedOrigin(env.VITE_BLUEBOX_HOSTED_URL),
          measurementId: given(env.VITE_GA_MEASUREMENT_ID, MEASUREMENT_ID),
          searchConsoleToken: given(env.VITE_GOOGLE_SITE_VERIFICATION, SEARCH_CONSOLE_TOKEN),
        });
        for (const { file, text } of files) {
          const target = path.join(outDir, file);
          fs.mkdirSync(path.dirname(target), { recursive: true });
          fs.writeFileSync(target, text);
        }
      } finally {
        await server.close();
      }
    },
  };
}
