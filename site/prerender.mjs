import { createServer } from "vite";

export async function openPages(truth = {}) {
  const server = await createServer({
    root: import.meta.dirname,
    mode: "production",
    appType: "custom",
    logLevel: "error",
    server: { middlewareMode: true, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    plugins: [{ name: "bluebox-truth", enforce: "pre", transform: (text, file) => (file.endsWith("/data/truth.json") ? JSON.stringify({ ...JSON.parse(text), ...truth }) : undefined) }],
  });
  const { draw } = await server.ssrLoadModule("/src/render.tsx");
  return { draw, close: () => server.close() };
}
