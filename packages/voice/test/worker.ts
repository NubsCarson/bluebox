import { spawn, spawnSync } from "node:child_process"
import http from "node:http"
import type { AddressInfo } from "node:net"
import path from "node:path"
import { createInterface } from "node:readline"

export const inCi = process.env.CI !== undefined

/** @throws {never} */
export function findWorkerPython(): string | undefined {
  const python = process.env.BLUEBOX_VOICE_PYTHON ?? "python3"
  const script = "import fastapi, multipart, numpy, sys, uvicorn, websockets; print(sys.executable)"
  const probe = spawnSync(python, ["-c", script], { encoding: "utf8" })
  return probe.status === 0 ? probe.stdout.trim() : undefined
}

export function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = http.createServer()
    probe.on("error", reject)
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as AddressInfo
      probe.close(() => resolve(port))
    })
  })
}

export function runVoiceScript(
  python: string,
  script: string,
  args: readonly string[],
  answer: (event: Record<string, unknown>) => Record<string, unknown> | undefined = () => undefined,
): Promise<readonly Record<string, unknown>[]> {
  return new Promise((resolve, reject) => {
    const child = spawn(python, [path.join(import.meta.dirname, "../native", script), ...args], {
      env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1", PYTHONPATH: path.join(import.meta.dirname, "fake-sound-card") },
    })
    const events: Record<string, unknown>[] = []
    let problem = ""
    child.stderr.on("data", (chunk: Buffer) => {
      problem += chunk.toString("utf8")
    })
    createInterface({ input: child.stdout }).on("line", (line) => {
      const event = JSON.parse(line) as Record<string, unknown>
      events.push(event)
      const command = answer(event)
      if (command !== undefined) child.stdin.write(`${JSON.stringify(command)}\n`)
    })
    child.on("error", reject)
    child.on("close", (code) => {
      if (code === 0) resolve(events)
      else reject(new Error(`${script} ended with ${String(code)}: ${JSON.stringify(events)} ${problem}`))
    })
  })
}
