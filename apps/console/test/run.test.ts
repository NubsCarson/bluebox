// spec/console/index.md, "Story: Choose between running Bluebox myself and paying for hosting"
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { INSTALL_LINE, START_LINE } from "../src/commands.ts";

const root = path.resolve(import.meta.dirname, "../../..");
const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8");

describe("Running Bluebox yourself", () => {
  test("neither the container nor the install script brings models or starts an engine of its own", () => {
    for (const file of ["Dockerfile", "compose.yaml", "scripts/install.sh"]) {
      expect(read(file), file).not.toMatch(/kokoro|paradee|pocket|phonon|parakeet|whisper|mlx|spawn-voice|--local|HF_HOME/i);
    }
  });

  test("the container's port is open to this computer only", () => {
    const ports = [...read("compose.yaml").matchAll(/^\s+- "([^"]+:4290)"$/gm)].map(([, port]) => port);
    expect(ports).toEqual(["127.0.0.1:4290:4290"]);
  });

  test("the container and the install script use the same Node and pnpm as the project", () => {
    const node = read(".nvmrc").trim();
    const { packageManager } = JSON.parse(read("package.json")) as { readonly packageManager: string };
    const install = read("scripts/install.sh");
    const container = read("Dockerfile");
    expect(install).toContain(`NODE_VERSION=${node}\n`);
    expect(install).toContain(`PNPM_VERSION=${packageManager.replace("pnpm@", "")}\n`);
    expect([...container.matchAll(/^FROM node:([\d.]+)/gm)].map(([, version]) => version)).toEqual([node, node]);
    expect(container).toContain(`npm install --global ${packageManager}\n`);
  });

  test("the install script is whole shell, runs only at its last line and is where the guide says", () => {
    execFileSync("sh", ["-n", path.join(root, "scripts/install.sh")]);
    const lines = read("scripts/install.sh").trimEnd().split("\n");
    expect(lines.at(-1)).toBe('main "$@"');
    expect(INSTALL_LINE).toBe("curl -fsSL https://raw.githubusercontent.com/NubsCarson/bluebox/main/scripts/install.sh | sh");
    expect(read("README.md")).toContain(`${INSTALL_LINE}\n${START_LINE}\n`);
    for (const page of ["cloud/DevelopersPage", "cloud/RunPage"]) expect(read(`apps/console/src/${page}.tsx`), page).toContain("INSTALL_LINE");
  });

  test("running the install line again updates Bluebox and keeps the settings file", () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "bluebox-install-"));
    try {
      const place = path.join(home, ".local/share/bluebox");
      const tools = path.join(place, "tools/node_modules/.bin");
      fs.mkdirSync(tools, { recursive: true });
      for (const tool of ["npm", "pnpm"]) fs.writeFileSync(path.join(tools, tool), "#!/bin/sh\nsleep 1\n", { mode: 0o755 });
      const fake = path.join(home, "fake");
      fs.mkdirSync(fake);
      const onA = (system: "Darwin" | "Linux") => fs.writeFileSync(path.join(fake, "uname"), `#!/bin/sh\n[ "$1" = -m ] && echo arm64 || echo ${system}\n`, { mode: 0o755 });
      onA("Darwin");
      const install = (says: string) => {
        const source = path.join(home, "bluebox-main");
        fs.mkdirSync(path.join(source, "packages/cli/src"), { recursive: true });
        fs.writeFileSync(path.join(source, "packages/cli/src/main.ts"), `process.stdout.write(${JSON.stringify(says)} + " " + process.env.BLUEBOX_COMMAND);`);
        execFileSync("tar", ["-czf", path.join(home, "source.tar.gz"), "-C", home, "bluebox-main"]);
        return execFileSync("sh", [path.join(root, "scripts/install.sh")], {
          encoding: "utf8",
          env: {
            HOME: home,
            PATH: `${fake}:${path.dirname(process.execPath)}:${process.env.PATH ?? ""}`,
            BLUEBOX_SOURCE: `file://${path.join(home, "source.tar.gz")}`,
            BLUEBOX_VOICES: "no",
          },
        });
      };
      const first = install("one");
      expect(first).toContain(`${home}/.local/bin/bluebox console\n`);
      expect(first).toContain(`${home}/.local/bin/bluebox do setup_next\n`);
      expect(first).not.toContain("This was an update");
      onA("Linux");
      const elsewhere = install("one");
      expect(elsewhere).toContain("This computer is not a Mac, so nobody can be called from it.");
      expect(elsewhere).toContain("An AI agent stops here and tells its person: Bluebox belongs on a Mac with an iPhone");
      expect(elsewhere).not.toContain("setup_next");
      onA("Darwin");
      fs.writeFileSync(path.join(place, "current/.env"), "BLUEBOX_SIP_HOST=sip.example.com\n", { mode: 0o600 });
      expect(install("two")).toContain("This was an update. The one that is awake makes room for it by itself when no call is running.");
      expect(execFileSync(path.join(home, ".local/bin/bluebox"), { encoding: "utf8" })).toBe("two ~/.local/bin/bluebox");
      expect(fs.readFileSync(path.join(place, "current/.env"), "utf8")).toBe("BLUEBOX_SIP_HOST=sip.example.com\n");
      expect(fs.statSync(path.join(place, "current/.env")).mode & 0o777).toBe(0o600);

      fs.writeFileSync(path.join(place, "installing"), String(process.pid));
      expect(() => install("three")).toThrow(/installed already, by process \d+\. Wait a few minutes/);
      expect(fs.readFileSync(path.join(place, "installing"), "utf8")).toBe(String(process.pid));
      fs.writeFileSync(path.join(place, "installing"), "999999999");
      expect(install("four")).toContain("This was an update");
      expect(fs.readdirSync(place).filter((name) => /^(?:work|installing)/.test(name))).toEqual([]);
    } finally {
      fs.rmSync(home, { recursive: true, force: true });
    }
  }, 120_000);
});
