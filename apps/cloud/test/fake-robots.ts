// spec/cloud/access.md, "Story: Open an account and keep my keys to myself"
import http from "node:http";

export type RobotMode = "pass" | "reject" | "error-500";

export interface RobotCheckCall {
  readonly secret: string;
  readonly response: string;
  readonly remoteip: string;
}

export interface FakeRobots {
  readonly url: string;
  readonly calls: RobotCheckCall[];
  mode: RobotMode;
  readonly close: () => Promise<void>;
}

export async function startRobots(initialMode: RobotMode = "pass"): Promise<FakeRobots> {
  const calls: RobotCheckCall[] = [];
  const state: { mode: RobotMode } = { mode: initialMode };
  const server = http.createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const form = new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
      calls.push({
        secret: form.get("secret") ?? "",
        response: form.get("response") ?? "",
        remoteip: form.get("remoteip") ?? "",
      });
      if (state.mode === "error-500") {
        response.writeHead(500, { "content-type": "application/json" });
        response.end(JSON.stringify({ error: "upstream" }));
        return;
      }
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ success: state.mode === "pass" }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address !== null ? address.port : 0;
  return {
    url: `http://127.0.0.1:${String(port)}`,
    calls,
    get mode() {
      return state.mode;
    },
    set mode(next: RobotMode) {
      state.mode = next;
    },
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
