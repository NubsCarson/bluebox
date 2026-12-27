// spec/console/index.md, "Story: Choose between running Bluebox myself and paying for hosting"
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { INSTALL_LINE, START_LINE } from "../src/commands.ts";

const root = path.resolve(import.meta.dirname, "../../..");
const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8");

describe("Running Bluebox yourself", () => {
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
    for (const page of ["App", "cloud/RunPage"]) expect(read(`apps/console/src/${page}.tsx`), page).toContain("INSTALL_LINE");
  });
});
