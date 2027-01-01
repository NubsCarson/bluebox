// spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out / An iPhone that the Mac cannot reach is named, and never counts as somebody who did not pick up"
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { lookIntoTheWifi } from "../src/iphone-look.ts";
import { withDataDir, writePretendWifi } from "./call-rig.ts";

const { PATH } = process.env;
const NEAR = { wifi: "en0", iPhone: "Anns-iPhone" };

async function look(line: unknown, settings: Readonly<Record<string, string>> = {}) {
  let seen: unknown;
  await withDataDir(async (dir) => {
    for (const [name, value] of Object.entries(settings)) fs.writeFileSync(path.join(dir, name), value);
    writePretendWifi(dir, dir);
    process.env.PATH = dir;
    const startedAt = performance.now();
    const found = await lookIntoTheWifi(() => Promise.resolve({ ok: true, line }));
    const log = path.join(dir, "events.log");
    seen = [found.look, found.vpnCarriesAll, fs.existsSync(log) ? fs.readFileSync(log, "utf8").trim().split("\n") : []];
    expect(performance.now() - startedAt).toBeLessThan(5000);
  });
  return seen;
}

describe('the look into the Wi-Fi after a call without a direct link (spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out")', () => {
  afterEach(() => {
    process.env.PATH = PATH;
  });

  test.each([
    ["an iPhone that answers", "answers", {}, ["SeenAndAnswers", false]],
    ["an iPhone that nothing gets through to", "silent", {}, ["SeenButNothingArrives", false]],
    ["the same with a VPN that carries everything", "silent", { vpn: "yes" }, ["SeenButNothingArrives", true]],
  ] as const)('%s (spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out")', async (_, iPhone, more, found) => {
    expect(await look(NEAR, { "iphone-in-wifi": iPhone, ...more })).toEqual([...found, ["asks the Wi-Fi for Anns-iPhone.local", "sends to 192.0.2.77"]]);
  });

  test('a name that nobody in the Wi-Fi has gets nothing sent (spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out")', async () => {
    expect(await look(NEAR, { "iphone-in-wifi": "gone" })).toEqual(["NotSeen", false, ["asks the Wi-Fi for Anns-iPhone.local"]]);
  });

  test('without a name that is safe to ask for, nobody is asked (spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out")', async () => {
    for (const line of [undefined, null, "no", {}, { wifi: "en0" }, { iPhone: "Anns-iPhone" }, { ...NEAR, iPhone: "-C" }, { ...NEAR, iPhone: "Ann's iPhone" }, { ...NEAR, wifi: "-i" }]) {
      expect(await look(line, { "iphone-in-wifi": "answers", vpn: "yes" })).toEqual(["NotLooked", true, []]);
    }
  });
});
