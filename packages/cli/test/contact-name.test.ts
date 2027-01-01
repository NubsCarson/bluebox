// spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out / The Call window of the Mac is pressed only for the number of this call, and waits no longer than a minute"
import fs from "node:fs";
import path from "node:path";
import type { ContactsSearchExecutor } from "@bluebox/mcp";
import { expect, test } from "vitest";
import { nameInTheCallWindow } from "../src/contact-name.ts";
import { withTmpDir } from "./harness.ts";

const STORY = 'spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out"';
const NUMBER = "+14155550142";
const ANN = { name: "Ann Miller", phones: [{ label: "mobile", raw: NUMBER, e164: NUMBER }] };
const found = (...contacts: readonly (typeof ANN)[]): ContactsSearchExecutor => (query) => Promise.resolve({ supported: true, platform: "darwin", query, contacts });
const notAsked: ContactsSearchExecutor = () => Promise.reject(new Error("Nobody may be asked here."));

test(`the helper says who has the number, and only one name of one contact is given along (${STORY})`, async () => {
  await withTmpDir(async (dir) => {
    const helper = path.join(dir, "helper");
    const says = (answer: object) => fs.writeFileSync(helper, `#!/bin/sh\n[ "$*" = "contact --number ${NUMBER}" ] && echo '${JSON.stringify(answer)}'\n`, { mode: 0o755 });
    for (const [withTheNumber, withTheName, name] of [[1, 1, "Ann Miller"], [1, 2, ""], [2, 1, ""], [0, 0, ""]] as const) {
      says({ ok: true, mayLook: true, withTheNumber, withTheName, name: "Ann Miller" });
      expect(await nameInTheCallWindow(helper, { destination: NUMBER, matchedContact: "Somebody" }, notAsked)).toBe(name);
    }
    says({ ok: true, mayLook: false });
    expect(await nameInTheCallWindow(helper, { destination: NUMBER }, notAsked)).toBe("");
    fs.writeFileSync(helper, "#!/bin/sh\nexit 3\n");
    expect(await nameInTheCallWindow(helper, { destination: NUMBER }, notAsked)).toBe("");
    expect(await nameInTheCallWindow(path.join(dir, "no-helper"), { destination: NUMBER }, notAsked)).toBe("");
  });
});

test(`whoever called by a name from the contacts is known by it, when nobody else has the same one (${STORY})`, async () => {
  const other = { name: "ann miller", phones: [] };
  const look = (search: ContactsSearchExecutor) => nameInTheCallWindow("/no/helper", { destination: NUMBER, matchedContact: "Ann Miller" }, search);
  expect(await look(found(ANN))).toBe("Ann Miller");
  expect(await look(found(ANN, { ...ANN, name: "Ann Miller-Jones", phones: [] }))).toBe("Ann Miller");
  expect(await look(found(ANN, other))).toBe("");
  expect(await look(found(ANN, { ...ANN, name: "Tom" }))).toBe("");
  expect(await look(async (query, limit) => ({ ...(await found(ANN)(query, limit)), truncated: true }))).toBe("");
  expect(await look((query) => Promise.resolve({ supported: false, platform: "darwin", query, contacts: [], reason: "permission_denied" }))).toBe("");
});
