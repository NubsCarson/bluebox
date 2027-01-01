// spec/voice/index.md, "Story: Track daemon readiness and register or clone voices with consent"
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import { describe, expect, it } from "vitest"
import { inspectVoiceEnvironment } from "../src/index.vibe"
import {
  barePythonCommand,
  commandFileNames,
  isExecutableFile,
  probeCommandOnPath,
  resolveBlueboxFile,
  resolveDataDir,
  venvPythonPath,
  voiceSetupCommand,
  writePrivateFile,
} from "../src/platform.ts"

describe("where the voice worker's Python is, on Windows and elsewhere", () => {
  it("finds the interpreter of a venv where each system puts it", () => {
    expect(venvPythonPath("/home/ada/.bluebox/venv", "linux")).toBe("/home/ada/.bluebox/venv/bin/python")
    expect(venvPythonPath("/Users/ada/.bluebox/venv", "darwin")).toBe("/Users/ada/.bluebox/venv/bin/python")
    expect(venvPythonPath("C:\\Users\\Ada\\.bluebox\\venv", "win32")).toBe(
      "C:\\Users\\Ada\\.bluebox\\venv\\Scripts\\python.exe",
    )
    expect(venvPythonPath("C:/Users/Ada/.bluebox/venv", "win32")).toBe(
      "C:\\Users\\Ada\\.bluebox\\venv\\Scripts\\python.exe",
    )
  })

  it("names the script that sets up the voices on this system, and finds a file of the Bluebox folder", () => {
    expect(voiceSetupCommand("win32")).toBe("powershell -ExecutionPolicy Bypass -File packages\\voice\\native\\setup-voice-env.ps1")
    expect(voiceSetupCommand("linux")).toBe("bash packages/voice/native/setup-voice-env.sh")
    expect(voiceSetupCommand("darwin")).toBe("bash packages/voice/native/setup-voice-env.sh")
    const script = resolveBlueboxFile("scripts", "install-linux-approval.sh")
    expect(script?.endsWith(path.join("scripts", "install-linux-approval.sh"))).toBe(true)
    expect(fs.existsSync(script ?? "")).toBe(true)
    expect(resolveBlueboxFile("scripts", "no-such-script.sh")).toBeUndefined()
  })

  it("falls back to the name each system gives a bare Python", () => {
    expect(barePythonCommand("win32")).toBe("python")
    expect(barePythonCommand("linux")).toBe("python3")
    expect(barePythonCommand("darwin")).toBe("python3")
    expect(barePythonCommand()).toBe(process.platform === "win32" ? "python" : "python3")
  })

  it("reports the venv of a data directory the way this computer lays it out", () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "bluebox-venv-"))
    try {
      const python = venvPythonPath(path.join(dataDir, "venv"))
      const missing = inspectVoiceEnvironment(dataDir)
      expect(missing.venvPython === python || missing.venvPython === venvPythonPath(path.join(os.homedir(), ".bluebox", "venv"))).toBe(true)
      fs.mkdirSync(path.dirname(python), { recursive: true })
      fs.writeFileSync(python, "", { mode: 0o755 })
      const found = inspectVoiceEnvironment(dataDir)
      expect(found.venvPython).toBe(python)
      expect(found.venvExists).toBe(true)
    } finally {
      fs.rmSync(dataDir, { recursive: true, force: true })
    }
  })
})

describe("finding a command on the PATH, on Windows and elsewhere", () => {
  it("tries each PATHEXT ending on Windows and only the bare name elsewhere", () => {
    expect(commandFileNames("python3", "linux")).toEqual(["python3"])
    expect(commandFileNames("python", "win32")).toEqual(["python.COM", "python.EXE", "python.BAT", "python.CMD"])
    expect(commandFileNames("python", "win32", ".exe; .cmd;;bad")).toEqual(["python.exe", "python.cmd"])
    expect(commandFileNames("uv.EXE", "win32", ".exe;.cmd")).toEqual(["uv.EXE"])
    expect(commandFileNames("python", "win32", "  ")).toEqual(["python.COM", "python.EXE", "python.BAT", "python.CMD"])
  })

  it("finds python.exe through Path and PATHEXT on Windows", () => {
    const present = new Set(["d:\\python312\\python.exe", "c:\\tools\\adb.cmd"])
    const probe = {
      platform: "win32",
      env: { Path: "C:\\Windows\\System32;;D:\\Python312;C:\\Tools", PATHEXT: ".COM;.EXE;.CMD" },
      isExecutable: (candidate: string) => present.has(candidate.toLowerCase()),
    }
    expect(probeCommandOnPath("python", probe)).toBe("D:\\Python312\\python.EXE")
    expect(probeCommandOnPath("adb", probe)).toBe("C:\\Tools\\adb.CMD")
    expect(probeCommandOnPath("adb.cmd", probe)).toBe("C:\\Tools\\adb.cmd")
    expect(probeCommandOnPath("python3", probe)).toBeUndefined()
  })

  it("does not read a Windows ending into a name on Linux or a Mac", () => {
    const present = new Set(["/opt/bin/python3", "/opt/bin/python.EXE"])
    const probe = {
      platform: "linux",
      env: { PATH: "/usr/bin::/opt/bin", PATHEXT: ".EXE" },
      isExecutable: (candidate: string) => present.has(candidate),
    }
    expect(probeCommandOnPath("python3", probe)).toBe("/opt/bin/python3")
    expect(probeCommandOnPath("python", probe)).toBeUndefined()
    expect(probeCommandOnPath("python3", { ...probe, env: {} })).toBeUndefined()
  })

  it("finds a real program on this computer's own PATH and refuses one that is not there", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bluebox-path-"))
    try {
      const name = process.platform === "win32" ? "bluebox-probe.cmd" : "bluebox-probe"
      const program = path.join(dir, name)
      fs.writeFileSync(program, "", { mode: 0o755 })
      const env = { PATH: [path.join(dir, "absent"), dir].join(path.delimiter), PATHEXT: ".cmd" }
      expect(probeCommandOnPath("bluebox-probe", { env })).toBe(program)
      expect(probeCommandOnPath("bluebox-absent", { env })).toBeUndefined()
      expect(isExecutableFile(program)).toBe(true)
      expect(isExecutableFile(path.join(dir, "absent"))).toBe(false)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe("where Bluebox keeps its data, on Windows and elsewhere", () => {
  it("opens ~ with either slash on Windows", () => {
    const home = "C:\\Users\\Ada"
    expect(resolveDataDir("~\\.bluebox", "C:\\work", "win32", home)).toBe("C:\\Users\\Ada\\.bluebox")
    expect(resolveDataDir("~/.bluebox", "C:\\work", "win32", home)).toBe("C:\\Users\\Ada\\.bluebox")
    expect(resolveDataDir("~", "C:\\work", "win32", home)).toBe("C:\\Users\\Ada")
    expect(resolveDataDir("data", "C:\\work", "win32", home)).toBe("C:\\work\\data")
    expect(resolveDataDir("D:\\bluebox", "C:\\work", "win32", home)).toBe("D:\\bluebox")
    expect(resolveDataDir("~other\\x", "C:\\work", "win32", home)).toBe("C:\\work\\~other\\x")
  })

  it("opens ~ only before a forward slash on Linux and a Mac", () => {
    const home = "/home/ada"
    expect(resolveDataDir("~/.bluebox", "/work", "linux", home)).toBe("/home/ada/.bluebox")
    expect(resolveDataDir("~", "/work", "darwin", home)).toBe("/home/ada")
    expect(resolveDataDir("~\\.bluebox", "/work", "linux", home)).toBe("/work/~\\.bluebox")
    expect(resolveDataDir("data", "/work", "linux", home)).toBe("/work/data")
    expect(resolveDataDir("/srv/bluebox", "/work", "linux", home)).toBe("/srv/bluebox")
  })

  it("writes a private file without failing where mode bits mean nothing", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bluebox-private-"))
    try {
      const file = path.join(dir, "state", "note.txt")
      writePrivateFile(file, "first")
      writePrivateFile(file, "second")
      expect(fs.readFileSync(file, "utf8")).toBe("second")
      expect(fs.readdirSync(path.dirname(file))).toEqual(["note.txt"])
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})
