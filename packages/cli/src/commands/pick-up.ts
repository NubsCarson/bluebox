// spec/call/pickup.md, "Story: Let Bluebox pick up when I cannot"
import type { PickUpWish } from "../pick-up/wish.ts";
import { defineCommand, type CommandResult } from "../runner.ts";

const SUBCOMMANDS = ["status", "on", "off", "take", "messages", "watch"] as const;

function partsOf(given: string | undefined, between: RegExp): readonly string[] | undefined {
  return given
    ?.split(between)
    .map((part) => part.trim())
    .filter((part) => part !== "");
}

export const pickUpCommand = defineCommand({
  name: "pick-up",
  summary: "Let Bluebox pick up calls to your own iPhone while you cannot, and take messages (off until you switch it on)",
  usage: 'bluebox pick-up <status|on|off|take|messages> [--until 5pm] [--rings 3] [--contacts ring|take] [--ring-through "Mom, Sam"] [--strangers take|ring] [--tell "I\'m back at 3"]',
  flags: {
    until: { kind: "string", description: 'When it ends by itself: 5pm, 17:30, "2 hours", midnight (this is used without --until) or "i say stop"' },
    rings: { kind: "string", description: "After how many rings Bluebox picks up, 1 to 5 (3 at the start)" },
    contacts: { kind: "string", description: "ring: everybody in your Contacts rings through (so it is at the start). take: Bluebox picks up for them, too" },
    "ring-through": { kind: "string", description: 'Only these people in your Contacts ring through, such as "Mom, Sam". Bluebox picks up for the others' },
    strangers: { kind: "string", description: "take: Bluebox picks up when the number is not in your Contacts (so it is at the start). ring: it just rings" },
    tell: { kind: "string", description: 'What callers may be told, such as "I\'m back at 3; The party starts at 7". Use "" to take it all back' },
    for: { kind: "string", description: "Your name, which callers hear first. Bluebox remembers it" },
    voice: { kind: "string", description: "The voice that answers, by name. Without it a ready voice answers, never your own one" },
    here: { kind: "boolean", description: "Keep it in this window and show every word, instead of in the background" },
    "data-dir": { kind: "string", short: "d", description: "Bluebox data directory" },
  },
  run: async ({ flags, positionals }, ctx) => {
    const [given = "status"] = positionals;
    const sub = SUBCOMMANDS.find((one) => one === given);
    if (sub === undefined) return { ok: false, exitCode: 2, message: `Unknown pick-up subcommand "${given}". Expected status, on, off, take or messages.` };
    const [{ resolveDataDir, withBlueboxStore }, { wishInWords }, { keepPickingUp, whyThisMacCannotPickUp }, { ringsToday }, { goOnWaiting, howItStands, listTaken, switchOff, switchOn, takeOver, talkedToday, waitInTheBackground }] = await Promise.all([
      import("../context.ts"),
      import("../pick-up/wish.ts"),
      import("../pick-up/desk.ts"),
      import("../pick-up/rings.ts"),
      import("../pick-up/switch.ts"),
    ]);
    const dataDir = resolveDataDir(flags["data-dir"], ctx.cwd);

    const inWords = async (wish: PickUpWish) => wishInWords(wish, Date.now(), await withBlueboxStore(dataDir, talkedToday), ringsToday(dataDir, Date.now()).length);

    const watch = () =>
      withBlueboxStore(dataDir, async (store): Promise<CommandResult> => {
        const end = await keepPickingUp({ store, ctx });
        if (end === "another-desk") return { ok: false, exitCode: 1, message: "Bluebox is waiting for calls already." };
        if (end !== "switched-off") return { ok: false, exitCode: 1, message: (await whyThisMacCannotPickUp(dataDir)) ?? "Bluebox cannot see who calls on this Mac." };
        return { ok: true, data: howItStands(dataDir), lines: ["Bluebox does not pick up any more."] };
      });

    if (sub === "watch") return watch();
    if (sub === "off") {
      const wish = switchOff(dataDir);
      return { ok: true, data: howItStands(dataDir), lines: [...(await inWords(wish)), "A talk that is running is finished first."] };
    }
    if (sub === "take") {
      const running = await withBlueboxStore(dataDir, takeOver);
      if (running === undefined) return { ok: false, exitCode: 1, message: "Bluebox is not talking with anybody right now." };
      return { ok: true, data: { callId: running.callId }, lines: [`The call with ${running.from} is yours now. Talk into your Mac.`] };
    }
    if (sub === "messages") {
      const messages = await withBlueboxStore(dataDir, listTaken);
      const when = new Intl.DateTimeFormat("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" });
      return {
        ok: true,
        data: { messages },
        lines: messages.length === 0 ? ["Nobody was picked up for yet."] : messages.map(({ at, line, isUrgent, isRunning, from }) => `${when.format(at)}  ${isUrgent ? "URGENT. " : ""}${isRunning ? `${from} is on the line now.` : line === "" ? from : line}`),
      };
    }
    if (sub === "status") {
      const gone = await goOnWaiting(dataDir);
      if (gone !== undefined) return { ok: false, exitCode: 1, message: gone.message };
      return { ok: true, data: howItStands(dataDir), lines: await inWords(howItStands(dataDir)) };
    }

    const switched = await switchOn(dataDir, {
      until: flags.until,
      rings: flags.rings === undefined ? undefined : Number(flags.rings),
      contacts: flags.contacts,
      ringThrough: partsOf(flags["ring-through"], /[,;|\n]/),
      strangers: flags.strangers,
      mayTell: partsOf(flags.tell, /[;|\n]/),
      name: flags.for,
      voice: flags.voice,
    });
    if (!switched.ok) return { ok: false, exitCode: switched.error === "wrong_use" ? 2 : 1, message: switched.message };
    const words = [...(await inWords(switched.wish)), "To stop: pnpm bluebox pick-up off. To take over a call: pnpm bluebox pick-up take."];
    if (flags.here) {
      (ctx.json ? ctx.io.writeErr : ctx.io.writeOut)(`${words.join("\n")}\n`);
      return watch();
    }
    const problem = await waitInTheBackground(dataDir);
    return problem === undefined ? { ok: true, data: howItStands(dataDir), lines: words } : { ok: false, exitCode: 1, message: problem.message };
  },
});
