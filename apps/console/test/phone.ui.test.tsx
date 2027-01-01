// @vitest-environment happy-dom
// spec/call/index.md, "Story: Prepare calls idempotently and enforce an exclusive CoreAudio route lease"
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createTestConsole, withBlueboxStore } from "@bluebox/cli";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { App } from "../src/App.tsx";

const STORY = 'spec/call/index.md, "Story: Prepare calls idempotently and enforce an exclusive CoreAudio route lease"';
const PIXEL = { address: "AA:BB:CC:DD:EE:FF", name: "Pixel 9", connected: true };
const IPHONE = { address: "11:22:33:44:55:66", name: "iPhone", connected: false };

interface SetupAnswer {
  readonly route: { readonly mode: string | null; readonly missing: readonly string[] };
  readonly savedPhone: unknown;
  readonly items: readonly { readonly id: string; readonly status: string; readonly detail: string }[];
}

function withoutWindow(answer: SetupAnswer): readonly string[] {
  return answer.items.filter((item) => item.id === "phone-approval" && item.status === "action_needed").map((item) => item.detail);
}

describe(`Choosing the paired phone in the Control Panel (${STORY})`, () => {
  let unmount = () => {};

  beforeAll(async () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: false });
    await Promise.all([import("../src/ConsolePage.tsx"), import("../src/components/SetupPanel.tsx")]);
  });

  afterEach(() => {
    unmount();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  test("a person picks one of the listed phones, changes how it is controlled, and forgets it again", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bluebox-phone-ui-"));
    try {
      const bridge = path.join(dir, "bridge.mjs");
      fs.writeFileSync(
        bridge,
        `if (process.argv[2] !== "list") process.exit(9);\nprocess.stdout.write(${JSON.stringify(JSON.stringify({ adapter: "on", phones: [PIXEL, IPHONE], problems: [] }))});\n`,
      );
      const adb = path.join(dir, "adb");
      fs.writeFileSync(adb, "#!/bin/sh\nprintf 'List of devices attached\\nSER123\\tdevice\\n'\n", { mode: 0o755 });
      vi.stubEnv("BLUEBOX_HANDSFREE_BRIDGE", bridge);
      vi.stubEnv("BLUEBOX_ADB", adb);
      await withBlueboxStore(dir, async (store) => {
        const server = await createTestConsole(store, () => Promise.resolve({ approved: true, detail: "test person" }), {});
        const sent: string[] = [];
        vi.spyOn(globalThis, "fetch").mockImplementation((input, init = {}) => {
          const target = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
          const body = typeof init.body === "string" ? init.body : "";
          if (!target.startsWith("/api/console/")) return Promise.reject(new Error("offline"));
          if (target === "/api/console/action") sent.push(body);
          return server(target, { method: init.method ?? "GET", body });
        });
        window.location.hash = "#key=test";
        const container = document.createElement("div");
        document.body.appendChild(container);
        const root = createRoot(container);
        root.render(<App initialPath="/console" nodeOrigin="http://127.0.0.1:4290" />);
        unmount = () => {
          root.unmount();
          container.remove();
          unmount = () => {};
        };
        const named = <T extends HTMLElement>(kind: string, name: string, story: string | null = STORY) =>
          vi.waitFor(
            () => {
              const found = Array.from(container.querySelectorAll<T>(kind)).find(
                (each) => (each.getAttribute("aria-label") ?? each.textContent.trim()) === name,
              );
              if (found === undefined || found.hasAttribute("disabled")) throw new Error(`Nothing to use is named: ${name}`);
              if (story !== null && found.closest("[data-story]")?.getAttribute("data-story") !== story) throw new Error(`${name} is not bound to ${story}`);
              return found;
            },
            { timeout: 8000 },
          );
        const press = async (name: string, story: string | null = STORY) => (await named<HTMLButtonElement>("button", name, story)).click();
        const sees = (text: string) => vi.waitFor(() => expect(container.textContent).toContain(text), { timeout: 8000 });
        const kept = async () => (await (await server("/api/console/setup")).json()) as SetupAnswer;
        const row = (name: string) =>
          Array.from(container.querySelectorAll("form")).find((form) => form.getAttribute("aria-label") === `Call through ${name}` && form.dataset.story === STORY)
            ?.parentElement?.textContent ?? "";

        await sees("Calls for You");
        await press("Setup", null);
        await sees("Paired with this computer and connected.");
        expect(row("Pixel 9")).toContain("Pixel 9");
        expect(row("iPhone")).toContain("Paired with this computer and not connected right now.");
        expect(container.textContent).toContain("No paired phone is chosen.");
        expect(container.textContent).not.toContain("Forget this phone");
        expect((await named("section", "How calls go out")).textContent).not.toContain("go out through your paired phone");
        expect((await kept()).savedPhone).toBeNull();
        expect(sent).toEqual([]);

        await press("Use this phone: Pixel 9");
        await sees("Calls now go out through Pixel 9.");
        await vi.waitFor(async () => expect((await named("section", "How calls go out")).textContent).toContain("Calls from this computer go out through your paired phone."), { timeout: 8000 });
        await sees("Pixel 9 is chosen and connected.");
        expect(sent).toEqual([JSON.stringify({ action: "usePhone", payload: { address: PIXEL.address, name: PIXEL.name, control: "bluetooth" } })]);
        const chosen = await kept();
        expect(chosen).toMatchObject({ route: { mode: "HandsFree", missing: withoutWindow(chosen) }, savedPhone: { address: PIXEL.address, name: PIXEL.name, control: "bluetooth" } });
        expect(JSON.parse(fs.readFileSync(path.join(dir, "phone.json"), "utf8"))).toEqual({ address: PIXEL.address, name: PIXEL.name, control: "bluetooth" });

        const how = await named<HTMLSelectElement>("select", "How Bluebox dials and hangs up on Pixel 9");
        how.value = "adb";
        how.dispatchEvent(new Event("change", { bubbles: true }));
        const serial = await named<HTMLInputElement>("input", "Serial number that adb shows for Pixel 9");
        Reflect.set(HTMLInputElement.prototype, "value", "SER123", serial);
        serial.dispatchEvent(new Event("input", { bubbles: true }));
        const sound = await named<HTMLInputElement>("input", "Sound device for Pixel 9");
        Reflect.set(HTMLInputElement.prototype, "value", "Pixel 9 Hands-Free", sound);
        sound.dispatchEvent(new Event("input", { bubbles: true }));
        await press("Save these choices: Pixel 9");
        await sees("dials and hangs up through the Android tool adb");
        await sees("The phone is plugged in and lets this computer control it.");
        const cabled = { address: PIXEL.address, name: PIXEL.name, control: "adb", adbSerial: "SER123", audioDevice: "Pixel 9 Hands-Free" };
        const plugged = await kept();
        expect(plugged).toMatchObject({ route: { mode: "HandsFree", missing: withoutWindow(plugged) }, savedPhone: cabled });

        await press("Forget this phone");
        await sees("The paired phone is forgotten. Bluebox no longer calls through it.");
        await sees("No paired phone is chosen.");
        expect(sent.at(-1)).toBe(JSON.stringify({ action: "forgetPhone" }));
        expect((await kept()).savedPhone).toBeNull();
        expect(fs.existsSync(path.join(dir, "phone.json"))).toBe(false);
        expect(container.textContent).not.toContain("Forget this phone");
        unmount();
      });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  }, 30_000);
});
