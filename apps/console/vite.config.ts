import fs from "node:fs";
import path from "node:path";
import { buffer } from "node:stream/consumers";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import vibelang from "vibelang-vite";
import { defineConfig, type Connect, type Plugin } from "vite";
import type * as standInModule from "./test/stand-in.ts";

const SKILL_FILE = path.resolve(import.meta.dirname, "../../skills/bluebox/SKILL.md");
const SKILL_PATHS = new Set(["/SKILL.md", "/.well-known/agent-skills/bluebox/SKILL.md"]);

function readSkillMarkdown(): string {
  return fs.readFileSync(SKILL_FILE, "utf8");
}

function attachConsoleMiddleware(middlewares: Connect.Server): void {
  middlewares.use((req, res, next) => {
    const rawUrl = req.url ?? "";
    const pathname = rawUrl.split("?")[0] ?? "";
    if (req.method === "GET" && SKILL_PATHS.has(pathname)) {
      res.statusCode = 200;
      res.setHeader("Content-Type", "text/markdown; charset=utf-8");
      res.setHeader("Cache-Control", "no-cache");
      res.end(readSkillMarkdown());
      return;
    }
    if (req.method === "GET" && pathname === "/api/console/snapshot") {
      res.statusCode = 200;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Cache-Control", "no-store");
      res.end(JSON.stringify({ mode: "disconnected" }));
      return;
    }
    next();
  });
}

function serveBlueboxSkill(): Plugin {
  return {
    name: "bluebox-skill-endpoints",
    configureServer(server) {
      attachConsoleMiddleware(server.middlewares);
    },
    configurePreviewServer(server) {
      attachConsoleMiddleware(server.middlewares);
    },
    generateBundle() {
      const source = readSkillMarkdown();
      this.emitFile({ type: "asset", fileName: "SKILL.md", source });
      this.emitFile({ type: "asset", fileName: ".well-known/agent-skills/bluebox/SKILL.md", source });
    },
  };
}

function serveStandInCloud(): Plugin {
  return {
    name: "bluebox-stand-in-cloud",
    apply: "serve",
    async configureServer(server) {
      const { StandIn } = (await server.ssrLoadModule("/test/stand-in.ts")) as typeof standInModule;
      let standIn: standInModule.StandIn | undefined;
      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
        standIn ??= new StandIn(url.origin);
        if (url.pathname === "/stand-in/stripe") {
          res.setHeader("content-type", "text/html; charset=utf-8");
          res.end(`<title>Stand-in for Stripe</title><p>No card, no money.</p><a href="/billing${url.search}">Pay and go back</a>`);
          return;
        }
        if (url.pathname === "/stand-in/connect") {
          standIn.connectComputer();
          res.end("connected");
          return;
        }
        const method = req.method ?? "GET";
        const body = method === "GET" ? undefined : new Uint8Array(await buffer(req));
        const headers = { "x-bluebox": String(req.headers["x-bluebox"] ?? "") };
        const answer = await standIn.answer(new Request(url, { method, headers, body }));
        if (answer === undefined) {
          next();
          return;
        }
        res.statusCode = answer.status;
        res.setHeader("content-type", "application/json");
        res.end(await answer.text());
      });
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [
    ...(mode === "stand-in" ? [serveStandInCloud()] : []),
    serveBlueboxSkill(),
    vibelang(),
    react(),
    tailwindcss(),
  ],
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: "vendor-react", test: /node_modules\/(?:react|react-dom|scheduler)\// },
            { name: "vendor-effect", test: /node_modules\/(?:effect|vibelang-runtime)\// },
            { name: "vendor-deeplinks", test: /node_modules\/agent-deeplinks\// },
            { name: "vendor-ui", test: /node_modules\/@radix-ui\// },
          ],
        },
      },
    },
  },
}));
