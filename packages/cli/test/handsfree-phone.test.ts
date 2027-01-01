// spec/call/index.md, "Story: Prepare calls idempotently and enforce an exclusive CoreAudio route lease"
import fs from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { adbFile } from "../src/adb-phone.ts";
import {
  bridgeCommand,
  bridgeFile,
  forgetPhone,
  listPhones,
  parseBridgeEvent,
  readPhone,
  savePhone,
  type SavedPhone,
} from "../src/handsfree-phone.ts";
import { barePythonCommand } from "@bluebox/voice";
import { withTmpDir } from "./harness.ts";

const PIXEL: SavedPhone = { address: "AA:BB:CC:DD:EE:FF", name: "Pixel 9", control: "bluetooth" };

async function withBridge<T>(file: string | undefined, run: () => Promise<T>): Promise<T> {
  const before = process.env.BLUEBOX_HANDSFREE_BRIDGE;
  if (file === undefined) delete process.env.BLUEBOX_HANDSFREE_BRIDGE;
  else process.env.BLUEBOX_HANDSFREE_BRIDGE = file;
  try {
    return await run();
  } finally {
    if (before === undefined) delete process.env.BLUEBOX_HANDSFREE_BRIDGE;
    else process.env.BLUEBOX_HANDSFREE_BRIDGE = before;
  }
}

function fakeBridge(dir: string, name: string, body: string): string {
  const file = path.join(dir, name);
  fs.writeFileSync(file, body);
  return file;
}

describe('the paired phone of a hands-free call (spec/call/index.md, "Story: Prepare calls idempotently and enforce an exclusive CoreAudio route lease")', () => {
  test("a saved phone is read back from a private file, and forgetting it removes the file", async () => {
    await withTmpDir((dir) => {
      expect(readPhone(dir)).toBeUndefined();
      expect(savePhone(dir, PIXEL)).toBe("");
      expect(readPhone(dir)).toEqual(PIXEL);
      if (process.platform !== "win32") {
        expect(fs.statSync(path.join(dir, "phone.json")).mode & 0o777).toBe(0o600);
      }

      const android: SavedPhone = { ...PIXEL, control: "adb", adbSerial: "39281FDJH0012X", audioDevice: "Pixel 9 Hands-Free" };
      expect(savePhone(dir, android)).toBe("");
      expect(readPhone(dir)).toEqual(android);

      forgetPhone(dir);
      expect(readPhone(dir)).toBeUndefined();
      expect(fs.existsSync(path.join(dir, "phone.json"))).toBe(false);
      forgetPhone(dir);
      return Promise.resolve();
    });
  });

  test("a phone that could not be passed to the bridge is refused and the saved one stays", async () => {
    await withTmpDir((dir) => {
      expect(savePhone(dir, PIXEL)).toBe("");
      for (const wrong of [
        { ...PIXEL, address: "" },
        { ...PIXEL, address: "--control" },
        { ...PIXEL, address: "AA:BB\nCC" },
        { ...PIXEL, name: "x".repeat(201) },
        { ...PIXEL, control: "wifi" },
        { ...PIXEL, control: "adb", adbSerial: "-s other" },
        { ...PIXEL, audioDevice: "" },
      ]) {
        expect(savePhone(dir, wrong as SavedPhone)).toContain("Nothing was saved.");
        expect(readPhone(dir)).toEqual(PIXEL);
      }
      return Promise.resolve();
    });
  });

  test("a malformed phone file counts as no phone", async () => {
    await withTmpDir((dir) => {
      const file = path.join(dir, "phone.json");
      for (const text of [
        "not json",
        "[]",
        JSON.stringify({ name: "Pixel 9", control: "bluetooth" }),
        JSON.stringify({ ...PIXEL, address: 7 }),
        JSON.stringify({ ...PIXEL, control: "carrier" }),
        JSON.stringify({ ...PIXEL, address: "--phone" }),
        JSON.stringify({ ...PIXEL, adbSerial: 12 }),
      ]) {
        fs.writeFileSync(file, text);
        expect(readPhone(dir)).toBeUndefined();
      }
      fs.writeFileSync(file, JSON.stringify({ ...PIXEL, extra: "ignored" }));
      expect(readPhone(dir)).toEqual(PIXEL);
      return Promise.resolve();
    });
  });

  test("the bridge is run by what its file name says, and a file that is not there is no bridge", async () => {
    await withTmpDir(async (dir) => {
      const script = fakeBridge(dir, "bridge.mjs", "");
      const python = fakeBridge(dir, "bridge.py", "");
      const binary = fakeBridge(dir, "bluebox-handsfree", "");
      const programOf = (file: string) => withBridge(file, () => Promise.resolve(bridgeCommand(dir)));
      expect(await programOf(script)).toEqual({ command: process.execPath, args: [script] });
      expect(await programOf(python)).toEqual({ command: "python3", args: [python] });
      expect(await programOf(binary)).toEqual({ command: binary, args: [] });
      expect(await programOf(path.join(dir, "gone.mjs"))).toBeUndefined();
    });
  });

  test("the helper is also found in the shared Bluebox folder when another data folder is used, and adb is found where the Android tools usually are", async () => {
    await withTmpDir(async (dir) => {
      const [data, home] = [path.join(dir, "data"), path.join(dir, "home")];
      for (const folder of [data, home]) fs.mkdirSync(path.join(folder, "bin"), { recursive: true });
      await withBridge(undefined, () => {
        for (const [platform, name] of [["darwin", "bluebox-handsfree"], ["win32", "bluebox-handsfree.exe"]] as const) {
          const [own, shared] = [path.join(data, "bin", name), path.join(home, "bin", name)];
          expect(bridgeFile(data, platform, home)).toBe(own);
          fs.writeFileSync(shared, "");
          expect(bridgeFile(data, platform, home)).toBe(shared);
          fs.writeFileSync(own, "");
          expect(bridgeFile(data, platform, home)).toBe(own);
        }
        expect(bridgeFile(data, "freebsd", home)).toBeUndefined();
        return Promise.resolve();
      });
      const only = (...files: readonly string[]) => (file: string) => files.includes(file);
      expect(adbFile("darwin", { BLUEBOX_ADB: " /my/adb ", PATH: "/usr/bin" }, "/Users/ada", only("/usr/bin/adb"))).toBe("/my/adb");
      expect(adbFile("darwin", { PATH: "/usr/bin:/tools" }, "/Users/ada", only("/tools/adb", "/opt/homebrew/bin/adb"))).toBe("/tools/adb");
      expect(adbFile("darwin", { PATH: "/usr/bin" }, "/Users/ada", only("/opt/homebrew/bin/adb"))).toBe("/opt/homebrew/bin/adb");
      expect(adbFile("darwin", { PATH: "/usr/bin" }, "/Users/ada", only("/Users/ada/Library/Android/sdk/platform-tools/adb"))).toBe(
        "/Users/ada/Library/Android/sdk/platform-tools/adb",
      );
      expect(adbFile("linux", { PATH: "/usr/bin", ANDROID_HOME: "/sdk" }, "/home/ada", only("/sdk/platform-tools/adb", "/home/ada/Android/Sdk/platform-tools/adb"))).toBe(
        "/sdk/platform-tools/adb",
      );
      expect(adbFile("linux", { PATH: "/usr/bin" }, "/home/ada", only("/home/ada/Android/Sdk/platform-tools/adb"))).toBe("/home/ada/Android/Sdk/platform-tools/adb");
      const onWindows = "C:\\Users\\Ada\\AppData\\Local\\Android\\Sdk\\platform-tools\\adb.exe";
      expect(adbFile("win32", { PATH: "C:\\Windows", LOCALAPPDATA: "C:\\Users\\Ada\\AppData\\Local" }, "C:\\Users\\Ada", only(onWindows))).toBe(onWindows);
      expect(adbFile("linux", { PATH: "/usr/bin" }, "/home/ada", only())).toBe("adb");
    });
  });

  test("the phones that the bridge lists are returned as it gave them", async () => {
    await withTmpDir(async (dir) => {
      const listed = {
        adapter: "on",
        phones: [
          { address: "AA:BB:CC:DD:EE:FF", name: "Pixel 9", connected: true },
          { address: "11:22:33:44:55:66", name: "iPhone", connected: false },
        ],
        problems: ["Bluetooth is on, but the iPhone is out of reach."],
      };
      const bridge = fakeBridge(
        dir,
        "bridge.mjs",
        `if (process.argv[2] !== "list") process.exit(9);\nprocess.stderr.write("looking for phones\\n");\nprocess.stdout.write(${JSON.stringify(`${JSON.stringify(listed)}\n`)});\n`,
      );
      await withBridge(bridge, async () => expect(await listPhones(dir)).toEqual(listed));

      const off = fakeBridge(dir, "off.mjs", `process.stdout.write('{"adapter":"off","phones":[],"problems":[]}');\n`);
      await withBridge(off, async () => expect(await listPhones(dir)).toEqual({ adapter: "off", phones: [], problems: [] }));
    });
  });

  test("the sound devices a call could use are listed when the bridge names them, each one that can be saved, and a bridge that names none leaves the list out", async () => {
    await withTmpDir(async (dir) => {
      const phones = [{ address: "AA:BB:CC:DD:EE:FF", name: "Pixel 9", connected: true }];
      const answer = (sounds: unknown, blocks?: unknown) =>
        withBridge(
          fakeBridge(
            dir,
            "sounds.mjs",
            `process.stdout.write(${JSON.stringify(JSON.stringify({ adapter: "on", phones, problems: [], ...(sounds === undefined ? {} : { sounds }), ...(blocks === undefined ? {} : { blocks }) }))});\n`,
          ),
          () => listPhones(dir),
        );
      const adapter = { id: "AppleUSBAudioEngine:C-Media:USB Audio:1", name: "USB Audio Device", input: true, output: true };
      const speaker = { id: "BuiltInSpeakerDevice", name: "", input: false, output: true };
      expect(await answer([adapter, speaker])).toEqual({ adapter: "on", phones, problems: [], sounds: [adapter, { ...speaker, name: speaker.id }] });
      expect(await answer([])).toEqual({ adapter: "on", phones, problems: [], sounds: [] });
      expect("sounds" in (await answer(undefined))).toBe(false);
      expect("sounds" in (await answer("none"))).toBe(false);
      const unusable = [
        { ...adapter, id: "" },
        { ...adapter, id: "--control" },
        { ...adapter, id: "a\nb" },
        { ...adapter, id: " padded " },
        { ...adapter, id: "x".repeat(201) },
        { ...adapter, name: 7 },
        { ...adapter, input: "yes" },
        { id: "no-directions", name: "x" },
        "USB Audio Device",
      ];
      expect((await answer([...unusable, adapter])).sounds).toEqual([adapter]);
      const block = { message: "Placing calls over Bluetooth needs Developer Mode.", control: "bluetooth" };
      expect("blocks" in (await answer(undefined))).toBe(false);
      expect((await answer(undefined, [block, { message: "", control: "adb" }, { message: "x" }, "no"])).blocks).toEqual([block]);
      for (const { id } of (await answer([adapter, speaker])).sounds ?? []) {
        expect(savePhone(dir, { ...PIXEL, audioDevice: id })).toBe("");
        expect(readPhone(dir)?.audioDevice).toBe(id);
      }
    });
  });

  test("no bridge, a bridge that fails and a bridge that prints garbage each give no phones and say why", async () => {
    await withTmpDir(async (dir) => {
      const missing = await withBridge(path.join(dir, "gone.mjs"), () => listPhones(dir));
      expect(missing).toEqual({ adapter: "missing", phones: [], problems: [expect.stringContaining("is not installed on this computer") as string] });

      for (const garbage of [
        "hello",
        "",
        '{"adapter":"maybe","phones":[],"problems":[]}',
        '{"adapter":"on","phones":[{"address":"","name":"x","connected":true}],"problems":[]}',
        '{"adapter":"on","phones":[{"address":"AA","name":"x","connected":"yes"}],"problems":[]}',
        '{"adapter":"on","phones":[],"problems":[3]}',
        '{"adapter":"on","phones":{}}',
      ]) {
        const bridge = fakeBridge(dir, "garbage.mjs", `process.stdout.write(${JSON.stringify(garbage)});\n`);
        const answer = await withBridge(bridge, () => listPhones(dir));
        expect(answer).toEqual({ adapter: "missing", phones: [], problems: [expect.stringContaining("does not understand") as string] });
      }

      const failing = fakeBridge(
        dir,
        "failing.mjs",
        `process.stdout.write('{"adapter":"on","phones":[],"problems":[]}');\nprocess.exit(3);\n`,
      );
      const failed = await withBridge(failing, () => listPhones(dir));
      expect(failed).toEqual({ adapter: "missing", phones: [], problems: [expect.stringContaining("could not list the phones") as string] });

      const needsPython = fakeBridge(dir, "needs-python.py", "print('{}')\n");
      const searched = process.env.PATH;
      process.env.PATH = dir;
      try {
        expect(await withBridge(needsPython, () => listPhones(dir))).toEqual({
          adapter: "missing",
          phones: [],
          problems: [`Calls through a paired phone need ${barePythonCommand()}, which is not installed on this computer. Install it, then press Refresh.`],
        });
      } finally {
        process.env.PATH = searched;
      }
    });
  });

  test("a bridge that never answers is given up on before the Setup page stops waiting at ten seconds", async () => {
    await withTmpDir(async (dir) => {
      const hanging = fakeBridge(dir, "hanging.mjs", "setInterval(() => undefined, 1000);\n");
      const askedAt = performance.now();
      const answer = await withBridge(hanging, () => listPhones(dir));
      expect(performance.now() - askedAt).toBeLessThan(9000);
      expect(answer).toEqual({ adapter: "missing", phones: [], problems: [expect.stringContaining("it gave no answer in 6 seconds") as string] });
    });
  }, 20_000);

  test("a line from the bridge is an event only when it has the agreed shape", () => {
    const phone = { address: "AA:BB:CC:DD:EE:FF", name: "Pixel 9" };
    for (const event of [
      { event: "ready", phone, canDial: true, rate: 16000 },
      { event: "ready", phone, canDial: false, rate: 8000 },
      { event: "call", state: "dialing", number: "+14155550101" },
      { event: "call", state: "ended" },
      { event: "audio", open: true },
      { event: "pcm", data: "AAAA" },
      { event: "error", message: "The phone is out of reach.", fatal: true },
    ]) {
      expect(parseBridgeEvent(`${JSON.stringify(event)}\n`)).toEqual(event);
    }
    for (const line of [
      "",
      "looking for phones",
      "[]",
      '{"event":"ready","phone":{"address":"AA","name":"x"},"canDial":true,"rate":44100}',
      '{"event":"ready","canDial":true,"rate":8000}',
      '{"event":"call","state":"held"}',
      '{"event":"call","state":"active","number":5}',
      '{"event":"audio","open":"yes"}',
      '{"event":"pcm"}',
      '{"event":"error","message":"x"}',
      '{"event":"other"}',
    ]) {
      expect(parseBridgeEvent(line)).toBeUndefined();
    }
  });
});
