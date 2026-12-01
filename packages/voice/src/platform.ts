import * as childProcess from "node:child_process"
import * as crypto from "node:crypto"
import * as fs from "node:fs"
import * as http from "node:http"
import * as https from "node:https"
import * as os from "node:os"
import * as path from "node:path"
import type { Duplex } from "node:stream"
import { fileURLToPath } from "node:url"
import WebSocket, { WebSocketServer } from "ws"

export interface HttpRequestOptions {
  readonly url: string
  readonly method: string
  readonly headers?: Readonly<Record<string, string>>
  readonly body?: Uint8Array | string
  readonly timeoutMs?: number
}

export interface HttpRawResponse {
  readonly statusCode: number
  readonly headers: Readonly<Record<string, string>>
  readonly body: Uint8Array
}

export interface MultipartField {
  readonly name: string
  readonly filename?: string
  readonly contentType?: string
  readonly data: Uint8Array
}

export interface SpawnedProcess {
  readonly pid: number
  /** @throws {never} */
  exitCode(): number | null
  /** @throws {never} */
  isAlive(): boolean
  /** @throws {never} */
  signal(sig: NodeJS.Signals): boolean
  /** @throws {never} */
  recentLogs(): readonly string[]
}

export interface WebSocketSession {
  /** @throws {never} */
  sendText(text: string): void
  /** @throws {never} */
  sendBinary(data: Uint8Array): void
  /** @throws {never} */
  close(code?: number, reason?: string): void
  /** @throws {never} */
  onMessage(handler: (data: Uint8Array | string, isBinary: boolean) => void): void
  /** @throws {never} */
  onClose(handler: (code: number) => void): void
  /** @throws {never} */
  onError(handler: (err: Error) => void): void
}

/** @throws {never} */
export function nowMs(): number {
  return Date.now()
}

/** @throws {never} */
export function randomHex(byteCount: number): string {
  return crypto.randomBytes(byteCount).toString("hex")
}

/** @throws {never} */
export function readEnv(name: string): string | undefined {
  const value = process.env[name]
  return value !== undefined && value.trim().length > 0 ? value.trim() : undefined
}

/** @throws {never} */
export function currentPlatform(): { readonly os: string; readonly arch: string } {
  return { os: process.platform, arch: process.arch }
}

/** @throws {never} */
export function resolveDefaultDataDir(override?: string, cwd?: string): string {
  const raw = override?.trim() || readEnv("BLUEBOX_DATA_DIR") || path.join(os.homedir(), ".bluebox")
  const expanded = raw === "~" ? os.homedir() : raw.startsWith("~/") ? path.join(os.homedir(), raw.slice(2)) : raw
  return path.resolve(cwd ?? process.cwd(), expanded)
}

/** @throws {never} */
export function resolveHomePath(...segments: readonly string[]): string {
  return path.join(os.homedir(), ...segments)
}

/** @throws {never} */
export function joinPath(...segments: readonly string[]): string {
  return path.join(...segments)
}

/** @throws {never} */
export function resolveNativeFile(filename: string): string {
  const currentDir = path.dirname(fileURLToPath(import.meta.url))
  const candidates = [
    path.resolve(currentDir, "../native", filename),
    path.resolve(currentDir, "../../native", filename),
  ]
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate
    }
  }
  return candidates[0] ?? path.resolve(currentDir, "../native", filename)
}

/** @throws {never} */
export function pathExists(targetPath: string): boolean {
  try {
    return fs.existsSync(targetPath)
  } catch {
    return false
  }
}

/** @throws {never} */
export function isExecutableFile(targetPath: string): boolean {
  try {
    const resolved = fs.realpathSync(targetPath)
    fs.accessSync(resolved, fs.constants.X_OK)
    return fs.statSync(resolved).isFile()
  } catch {
    return false
  }
}

/** @throws {never} */
export function probeCommandOnPath(command: string): string | undefined {
  const pathEnv = process.env.PATH ?? ""
  for (const dir of pathEnv.split(path.delimiter)) {
    if (!dir) continue
    const candidate = path.join(dir, command)
    if (isExecutableFile(candidate)) {
      return candidate
    }
  }
  return undefined
}

export function ensurePrivateDir(dirPath: string): void {
  fs.mkdirSync(dirPath, { recursive: true, mode: 0o700 })
  try {
    fs.chmodSync(dirPath, 0o700)
  } catch {
    return
  }
}

export function writePrivateFile(filePath: string, data: Uint8Array | string): void {
  ensurePrivateDir(path.dirname(filePath))
  const tmpPath = `${filePath}.${crypto.randomBytes(6).toString("hex")}.tmp`
  fs.writeFileSync(tmpPath, data, { mode: 0o600 })
  fs.renameSync(tmpPath, filePath)
  try {
    fs.chmodSync(filePath, 0o600)
  } catch {
    return
  }
}

export function readFileTextIfExists(filePath: string): string | undefined {
  if (!fs.existsSync(filePath)) {
    return undefined
  }
  return fs.readFileSync(filePath, "utf8")
}

export function listSubdirectories(dirPath: string): readonly string[] {
  if (!fs.existsSync(dirPath)) {
    return []
  }
  return fs
    .readdirSync(dirPath, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
}

export function removeDirectory(dirPath: string): void {
  if (fs.existsSync(dirPath)) {
    fs.rmSync(dirPath, { recursive: true, force: true })
  }
}

export function httpRequest(options: HttpRequestOptions): Promise<HttpRawResponse> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(options.url)
    const isHttps = parsed.protocol === "https:"
    const transport = isHttps ? https : http
    const headers: Record<string, string> = { ...(options.headers ?? {}) }
    const bodyBuffer =
      options.body === undefined
        ? undefined
        : typeof options.body === "string"
          ? Buffer.from(options.body, "utf8")
          : Buffer.from(options.body)
    if (bodyBuffer !== undefined && headers["content-length"] === undefined && headers["Content-Length"] === undefined) {
      headers["Content-Length"] = String(bodyBuffer.byteLength)
    }

    const req = transport.request(
      {
        protocol: parsed.protocol,
        hostname: parsed.hostname,
        port: parsed.port || (isHttps ? 443 : 80),
        path: `${parsed.pathname}${parsed.search}`,
        method: options.method,
        headers,
        timeout: options.timeoutMs !== undefined && options.timeoutMs > 0 ? options.timeoutMs : undefined,
      },
      (res) => {
        const chunks: Buffer[] = []
        res.on("data", (chunk: Buffer | string) => {
          chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk)
        })
        res.on("end", () => {
          const merged = Buffer.concat(chunks)
          const normalizedHeaders: Record<string, string> = {}
          for (const [k, v] of Object.entries(res.headers)) {
            if (typeof v === "string") {
              normalizedHeaders[k.toLowerCase()] = v
            } else if (Array.isArray(v)) {
              normalizedHeaders[k.toLowerCase()] = v.join(", ")
            }
          }
          resolve({
            statusCode: res.statusCode ?? 500,
            headers: normalizedHeaders,
            body: new Uint8Array(merged.buffer, merged.byteOffset, merged.byteLength),
          })
        })
      },
    )

    req.on("timeout", () => {
      req.destroy(new Error(`HTTP request timed out after ${options.timeoutMs ?? 0}ms`))
    })

    req.on("error", reject)
    if (bodyBuffer !== undefined) {
      req.write(bodyBuffer)
    }
    req.end()
  })
}

export function buildMultipartBody(
  parts: readonly {
    readonly name: string
    readonly value?: string
    readonly filename?: string
    readonly contentType?: string
    readonly bytes?: Uint8Array
  }[],
): { readonly contentType: string; readonly body: Uint8Array } {
  const boundary = `----BlueboxBoundary${crypto.randomBytes(12).toString("hex")}`
  const chunks: Buffer[] = []
  for (const part of parts) {
    chunks.push(Buffer.from(`--${boundary}\r\n`, "utf8"))
    if (part.bytes !== undefined) {
      const fname = (part.filename ?? "audio.wav").replace(/"/g, "")
      const ctype = part.contentType ?? "application/octet-stream"
      chunks.push(
        Buffer.from(
          `Content-Disposition: form-data; name="${part.name}"; filename="${fname}"\r\nContent-Type: ${ctype}\r\n\r\n`,
          "utf8",
        ),
      )
      chunks.push(Buffer.from(part.bytes))
      chunks.push(Buffer.from("\r\n", "utf8"))
    } else {
      chunks.push(Buffer.from(`Content-Disposition: form-data; name="${part.name}"\r\n\r\n`, "utf8"))
      chunks.push(Buffer.from(part.value ?? "", "utf8"))
      chunks.push(Buffer.from("\r\n", "utf8"))
    }
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`, "utf8"))
  const merged = Buffer.concat(chunks)
  return {
    contentType: `multipart/form-data; boundary=${boundary}`,
    body: new Uint8Array(merged.buffer, merged.byteOffset, merged.byteLength),
  }
}

/** @throws {never} */
export function parseMultipartFormData(body: Uint8Array, contentType: string): readonly MultipartField[] {
  const match = /boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(contentType)
  const boundaryToken = match?.[1] ?? match?.[2]
  if (!boundaryToken) {
    return []
  }
  const buf = Buffer.from(body.buffer, body.byteOffset, body.byteLength)
  const delimiter = Buffer.from(`--${boundaryToken}`, "utf8")
  const fields: MultipartField[] = []
  let pos = buf.indexOf(delimiter)
  while (pos >= 0) {
    pos += delimiter.length
    if (buf[pos] === 0x2d && buf[pos + 1] === 0x2d) {
      break
    }
    if (buf[pos] === 0x0d && buf[pos + 1] === 0x0a) {
      pos += 2
    }
    const nextPos = buf.indexOf(delimiter, pos)
    if (nextPos < 0) {
      break
    }
    let partEnd = nextPos
    if (buf[partEnd - 2] === 0x0d && buf[partEnd - 1] === 0x0a) {
      partEnd -= 2
    }
    const headerSep = buf.indexOf(Buffer.from("\r\n\r\n", "utf8"), pos)
    if (headerSep < 0 || headerSep >= partEnd) {
      pos = nextPos
      continue
    }
    const headerText = buf.subarray(pos, headerSep).toString("utf8")
    const dataBuf = buf.subarray(headerSep + 4, partEnd)
    const nameMatch = /name="([^"]+)"/i.exec(headerText)
    if (nameMatch?.[1]) {
      const filenameMatch = /filename="([^"]*)"/i.exec(headerText)
      const ctypeMatch = /content-type:\s*([^\r\n]+)/i.exec(headerText)
      fields.push({
        name: nameMatch[1],
        filename: filenameMatch?.[1],
        contentType: ctypeMatch?.[1]?.trim(),
        data: new Uint8Array(dataBuf.buffer, dataBuf.byteOffset, dataBuf.byteLength),
      })
    }
    pos = nextPos
  }
  return fields
}

export function readNodeRequestBody(req: http.IncomingMessage, maxBytes = 25 * 1024 * 1024): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let total = 0
    req.on("data", (chunk: Buffer | string) => {
      const buf = typeof chunk === "string" ? Buffer.from(chunk) : chunk
      total += buf.byteLength
      if (total > maxBytes) {
        req.destroy()
        reject(new Error(`Request body exceeded ${maxBytes} bytes`))
        return
      }
      chunks.push(buf)
    })
    req.on("end", () => {
      const merged = Buffer.concat(chunks)
      resolve(new Uint8Array(merged.buffer, merged.byteOffset, merged.byteLength))
    })
    req.on("error", reject)
  })
}

/** @throws {never} */
export function writeNodeResponse(
  res: http.ServerResponse,
  statusCode: number,
  headers: Readonly<Record<string, string>>,
  body?: Uint8Array | string,
): void {
  res.writeHead(statusCode, headers)
  if (body === undefined) {
    res.end()
    return
  }
  res.end(typeof body === "string" ? body : Buffer.from(body))
}

/** @throws {never} */
export function readHeader(req: http.IncomingMessage, name: string): string | undefined {
  const value = req.headers[name.toLowerCase()]
  if (typeof value === "string") {
    return value
  }
  if (Array.isArray(value)) {
    return value[0]
  }
  return undefined
}

export function spawnDaemonProcess(
  command: string,
  args: readonly string[],
  envOverrides: Readonly<Record<string, string>>,
): SpawnedProcess {
  const child = childProcess.spawn(command, [...args], {
    env: { ...process.env, ...envOverrides },
    stdio: ["ignore", "pipe", "pipe"],
  })
  const logs: string[] = []
  const pushLine = (chunk: Buffer | string) => {
    const lines = chunk.toString("utf8").split(/\r?\n/)
    for (const line of lines) {
      if (!line.trim()) continue
      logs.push(line)
      if (logs.length > 80) {
        logs.shift()
      }
    }
  }
  child.stdout?.on("data", pushLine)
  child.stderr?.on("data", pushLine)

  return {
    pid: child.pid ?? -1,
    exitCode: () => child.exitCode,
    isAlive: () => child.exitCode === null && !child.killed,
    signal: (sig) => {
      if (child.exitCode !== null) {
        return false
      }
      return child.kill(sig)
    },
    recentLogs: () => [...logs],
  }
}

function rawDataToBuffer(raw: WebSocket.RawData): Buffer {
  if (Buffer.isBuffer(raw)) return raw
  if (Array.isArray(raw)) return Buffer.concat(raw)
  return Buffer.from(raw)
}

export function createWebSocketUpgradeHandler(
  onConnection: (session: WebSocketSession, req: http.IncomingMessage) => void,
): (req: http.IncomingMessage, socket: Duplex, head: Buffer) => void {
  const wss = new WebSocketServer({ noServer: true })
  return (req, socket, head) => {
    wss.handleUpgrade(req, socket, head, (ws) => {
      const session: WebSocketSession = {
        sendText: (text) => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(text)
          }
        },
        sendBinary: (data) => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(Buffer.from(data))
          }
        },
        close: (code, reason) => {
          if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
            ws.close(code, reason)
          }
        },
        onMessage: (handler) => {
          ws.on("message", (raw, isBinary) => {
            const buf = rawDataToBuffer(raw)
            if (isBinary) {
              handler(new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength), true)
            } else {
              handler(buf.toString("utf8"), false)
            }
          })
        },
        onClose: (handler) => {
          ws.on("close", (code) => handler(code))
        },
        onError: (handler) => {
          ws.on("error", (err) => handler(err))
        },
      }
      onConnection(session, req)
    })
  }
}

const MAX_WS_PENDING_FRAMES = 256
const MAX_WS_PENDING_BYTES = 4 * 1024 * 1024

export function proxyWebSocket(
  clientSession: WebSocketSession,
  upstreamUrl: string,
  headers: Readonly<Record<string, string>>,
): void {
  const upstream = new WebSocket(upstreamUrl, { headers: { ...headers } })
  const pending: { readonly data: Uint8Array | string; readonly isBinary: boolean }[] = []
  let pendingBytes = 0

  clientSession.onMessage((data, isBinary) => {
    if (upstream.readyState === WebSocket.OPEN) {
      upstream.send(isBinary && data instanceof Uint8Array ? Buffer.from(data) : data)
    } else if (upstream.readyState === WebSocket.CONNECTING) {
      const size = typeof data === "string" ? Buffer.byteLength(data, "utf8") : data.byteLength
      if (pending.length >= MAX_WS_PENDING_FRAMES || pendingBytes + size > MAX_WS_PENDING_BYTES) {
        pending.length = 0
        pendingBytes = 0
        clientSession.close(1009, "Upstream WebSocket queue overflow")
        upstream.close(1009)
        return
      }
      pendingBytes += size
      pending.push({ data, isBinary })
    }
  })

  upstream.on("open", () => {
    pendingBytes = 0
    for (const item of pending.splice(0, pending.length)) {
      upstream.send(item.isBinary && item.data instanceof Uint8Array ? Buffer.from(item.data) : item.data)
    }
  })

  upstream.on("message", (raw, isBinary) => {
    const buf = rawDataToBuffer(raw)
    if (isBinary) {
      clientSession.sendBinary(new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength))
    } else {
      clientSession.sendText(buf.toString("utf8"))
    }
  })

  upstream.on("close", (code) => {
    clientSession.close(code >= 1000 && code <= 4999 ? code : 1000)
  })
  upstream.on("error", () => {
    clientSession.close(1011, "Upstream voice daemon WebSocket error")
  })
  clientSession.onClose(() => {
    if (upstream.readyState === WebSocket.OPEN || upstream.readyState === WebSocket.CONNECTING) {
      upstream.close(1000)
    }
  })
  clientSession.onError(() => {
    if (upstream.readyState === WebSocket.OPEN || upstream.readyState === WebSocket.CONNECTING) {
      upstream.close(1011)
    }
  })
}
