// @vitest-environment happy-dom
// spec/core/session.md, "Story: Tell Bluebox whom to call, say yes, and get the answer"
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createTestConsole, withBlueboxStore } from "@bluebox/cli";
import type { ConsoleSnapshot } from "@bluebox/core";
import { Effect } from "effect";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { App } from "../src/App.tsx";

const STORY = 'spec/core/session.md, "Story: Tell Bluebox whom to call, say yes, and get the answer"';
const MODEL = "http://model.test/v1";
const DENTIST = "+14155550102";
const TASK = "Move the cleaning for Sam Lee to next Friday afternoon.";

function modelAnswer(body: string): unknown {
  const asked = JSON.parse(body) as { readonly messages: readonly Record<string, unknown>[]; readonly tools?: unknown };
  const last = asked.messages.at(-1) ?? {};
  const says = (content: string) => ({ choices: [{ message: { content } }] });
  if (asked.tools === undefined) return says("They moved your cleaning to Friday at 3:30 pm.");
  if (last.role === "tool") return says("I will call Dr. Patel's office about your cleaning. Shall I call?");
  return {
    choices: [
      {
        message: {
          content: "",
          tool_calls: [
            { id: "propose", type: "function", function: { name: "propose_call", arguments: JSON.stringify({ name: "Dr. Patel's office", number: DENTIST, task: TASK }) } },
          ],
        },
      },
    ],
  };
}

function setInputValue(input: HTMLInputElement, value: string): void {
  Reflect.set(HTMLInputElement.prototype, "value", value, input);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

describe(`Call sessions in the Control Panel (${STORY})`, () => {
  let unmount = () => {};

  beforeAll(async () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: false });
    await Promise.all([import("../src/ConsolePage.tsx"), import("../src/components/SessionPanel.tsx")]);
  });

  afterEach(() => {
    unmount();
    vi.restoreAllMocks();
  });

  async function withPanel(
    fn: (page: {
      readonly container: HTMLElement;
      readonly placed: string[];
      readonly snapshot: () => Promise<ConsoleSnapshot>;
      readonly sees: (text: string) => Promise<void>;
      readonly press: (label: string, quint?: string) => Promise<void>;
      readonly type: (label: string, value: string) => Promise<void>;
    }) => Promise<void>,
  ): Promise<void> {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bluebox-session-ui-"));
    const placed: string[] = [];
    try {
      await withBlueboxStore(dir, async (store) => {
        const server = await createTestConsole(store, () => Promise.resolve({ approved: true, detail: "test person" }), {
          searchContacts: () => Promise.resolve({ contacts: [] }),
          placeCall: async (callId) => {
            placed.push(callId);
            await Effect.runPromise(store.recordCallTurn({ callId, speaker: "TurnCaller", text: "Friday at 3:30 works." }));
            return { ok: true, detail: "" };
          },
        });
        vi.spyOn(globalThis, "fetch").mockImplementation((input, init = {}) => {
          const target = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
          const body = typeof init.body === "string" ? init.body : "";
          if (target === `${MODEL}/chat/completions`) return Promise.resolve(Response.json(modelAnswer(body)));
          if (target.startsWith("/api/console/")) return server(target, { method: init.method ?? "GET", body });
          return Promise.reject(new Error("offline"));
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
        const button = (label: string, quint?: string) =>
          Array.from(container.querySelectorAll("button")).find(
            (each) => each.textContent.trim() === label && (quint === undefined || (each.dataset.quint === quint && each.dataset.story === STORY)),
          );
        const sees = (text: string) => vi.waitFor(() => expect(container.textContent).toContain(text), { timeout: 8000 });
        const press = async (label: string, quint?: string) => {
          const found = await vi.waitFor(
            () => {
              const each = button(label, quint);
              if (each === undefined || each.disabled) throw new Error(`No pressable button: ${label}`);
              return each;
            },
            { timeout: 8000 },
          );
          found.click();
        };
        const type = async (label: string, value: string) => {
          const field = await vi.waitFor(() => {
            const found = container.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`);
            if (found === null || found.disabled) throw new Error(`No field: ${label}`);
            return found;
          });
          setInputValue(field, value);
        };
        await sees("Sign in");
        await type("Model address", MODEL);
        await type("Model key", "test-key");
        await press("Use this model");
        await sees("Bluebox thinks with your own model at");
        await press("New call");
        await sees("Say whom to call and what you want");
        await type("What do you want", "Call Dr. Patel's office and move my cleaning to next Friday afternoon");
        await press("Send");
        await sees("Shall I call?");
        await fn({
          container,
          placed,
          snapshot: async () => (await (await server("/api/console/snapshot")).json()) as ConsoleSnapshot,
          sees,
          press,
          type,
        });
        unmount();
      });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  }

  // spec/core/session.md, "Nothing is called until the person says yes to exactly the number and task shown"
  test("the page shows the number and the task, and Call places that call and shows what was said", async () => {
    await withPanel(async ({ container, placed, snapshot, sees, press }) => {
      const proposal = container.querySelector('section[aria-label="Proposed call"]');
      expect(proposal?.textContent).toContain("Dr. Patel's office");
      expect(proposal?.textContent).toContain("(415) 555-0102");
      expect(proposal?.textContent).toContain(TASK);
      expect(placed).toEqual([]);

      await press("Call", "confirm");
      await sees("They moved your cleaning to Friday at 3:30 pm.");

      expect(placed).toHaveLength(1);
      expect(container.querySelector('output[aria-label="Session status"]')?.textContent).toBe("Done");
      expect(container.querySelector('ol[aria-label="What was said"]')?.textContent).toContain("Friday at 3:30 works.");
      expect(container.querySelector('section[aria-label="Proposed call"]')).toBeNull();
      const kept = (await snapshot()).sessions.at(-1)?.session;
      expect(kept).toMatchObject({ status: "SessionDone", called: { destination: DENTIST, task: TASK }, callId: placed[0] });
    });
  }, 30_000);

  // spec/core/session.md, "Nothing is called until the person says yes to exactly the number and task shown"
  test("Not this takes the proposal back and nobody is called", async () => {
    await withPanel(async ({ container, placed, snapshot, press }) => {
      await press("Not this", "withdraw");
      await vi.waitFor(() => expect(container.querySelector('section[aria-label="Proposed call"]')).toBeNull(), { timeout: 8000 });

      expect(container.querySelector('output[aria-label="Session status"]')?.textContent).toBe("Talking");
      expect(placed).toEqual([]);
      expect((await snapshot()).sessions.at(-1)?.session).toMatchObject({ status: "SessionTalking", proposed: { destination: "", task: "" }, callId: "" });
    });
  }, 30_000);
});
