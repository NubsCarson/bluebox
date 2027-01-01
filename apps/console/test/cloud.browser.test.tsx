// spec/core/plans.md, "Story: See what hosting costs"; spec/cloud/access.md, "Story: Open an account and keep my keys to myself"; spec/cloud/money.md, "Story: Pay first, then use"; spec/core/link.md, "Story: Reach my own Bluebox from an online agent"; spec/cloud/desk.md, "Story: Stop everything with one switch"; spec/console/index.md, "Story: Choose between running Bluebox myself and paying for hosting"; spec/console/index.md, "Story: Make my own voice in the browser"; spec/console/index.md, "Story: Type words and hear them in my voice"; spec/cloud/voices.md, "Story: Speak with my own copied voice"
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type {} from "@vitest/browser-playwright";
import { cdp, page } from "vitest/browser";
import { CLOUD_LIMITS, type OwnLinkView } from "@bluebox/core";
import "../src/main.css";
import { App } from "../src/App.tsx";
import { forgetRecording } from "../src/voice/recorder.ts";
import { LIVE_SNAPSHOT } from "./live-snapshot.ts";
import { useLetters } from "./looks.ts";
import { NEW_KEY, OWNER, RIGHT_CODE, SUPPORT, StandIn, testRecording } from "./stand-in.ts";

const SIZES = [
  { width: 375, height: 812, scheme: "light" },
  { width: 375, height: 812, scheme: "dark" },
  { width: 1280, height: 900, scheme: "light" },
  { width: 1280, height: 900, scheme: "dark" },
] as const;

let standIn: StandIn;
let root: Root | undefined;
let container: HTMLElement | undefined;
let left: string[] = [];
let lose: (request: Request) => boolean | Promise<boolean> = () => false;
let onNavigate: (event: NavigateEvent) => void = () => undefined;

function close(): void {
  root?.unmount();
  container?.remove();
  root = undefined;
  container = undefined;
}

function open(path: string): void {
  close();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  root.render(<App initialPath={path} />);
}

const button = (name: string) => page.getByRole("button", { name, exact: true });
const link = (name: string) => page.getByRole("link", { name, exact: true });
const words = (text: string) => page.getByText(text, { exact: false });

function mix(color: string, behind: readonly number[]): readonly number[] {
  const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  if (canvas === null) throw new Error("No canvas");
  canvas.putImageData(new ImageData(new Uint8ClampedArray([...behind, 255]), 1, 1), 0, 0);
  canvas.fillStyle = color;
  canvas.fillRect(0, 0, 1, 1);
  return Array.from(canvas.getImageData(0, 0, 1, 1).data).slice(0, 3);
}

function luminance(rgb: readonly number[]): number {
  const [r = 0, g = 0, b = 0] = rgb.map((part) => {
    const share = part / 255;
    return share <= 0.040_45 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function hardToRead(): readonly string[] {
  const found: string[] = [];
  for (const element of container?.querySelectorAll("*") ?? []) {
    const text = Array.from(element.childNodes)
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.textContent?.trim() ?? "")
      .join("");
    if (text === "" || element.closest("svg, .sr-only, :disabled") !== null || !element.checkVisibility()) continue;
    const parents: Element[] = [];
    for (let at: Element | null = element; at !== null; at = at.parentElement) parents.unshift(at);
    const behind = parents.reduce<readonly number[]>((under, at) => mix(getComputedStyle(at).backgroundColor, under), [255, 255, 255]);
    const [darker = 0, lighter = 0] = [luminance(mix(getComputedStyle(element).color, behind)), luminance(behind)].sort((a, b) => a - b);
    if ((lighter + 0.05) / (darker + 0.05) < 4.5) found.push(text);
  }
  return found;
}

async function looksRight(): Promise<void> {
  await expect.element(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(document.documentElement.clientWidth);
  expect(hardToRead()).toEqual([]);
}

async function signIn(email: string): Promise<void> {
  await page.getByLabelText("Your email").fill(email);
  await button("Send code").click();
  await page.getByLabelText("Code from the email").fill(RIGHT_CODE);
  await button("Sign in").click();
}

const realFetch = globalThis.fetch;

async function saved(file: HTMLAnchorElement): Promise<Blob> {
  return await (await realFetch(file.href)).blob();
}

async function chooseRecording(seconds: number): Promise<void> {
  await page.getByText("I want to record with another app").click();
  await page.getByLabelText(/^Read the same text out loud/).upload(testRecording(seconds));
}

async function copyMyVoice(): Promise<void> {
  await chooseRecording(9);
  await page.getByRole("button", { name: /^Play my recording/ }).click();
  await page.getByLabelText(/^This is my own voice, I am 18 or older/).click();
  await button("Make my voice").click();
}

function customer(item: "Starter" | "Creator"): void {
  standIn.enter("ann@example.com");
  const plan = { item, paidUntil: 1_800_000_000, ending: false, open: true } as const;
  standIn.wallet = { ...standIn.wallet, left: item === "Starter" ? 9_000_000 : 19_000_000, plan };
}

beforeEach(() => {
  standIn = new StandIn(window.location.origin);
  left = [];
  lose = () => false;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const request = new Request(input instanceof Request ? input : new URL(input, window.location.origin), init);
    if (await lose(request)) throw new TypeError("The connection was lost");
    return (await standIn.answer(request)) ?? new Response("<!doctype html>", { status: 200 });
  });
  onNavigate = (event) => {
    event.preventDefault();
    const to = new URL(event.destination.url);
    left.push(to.href);
    if (to.origin === window.location.origin && !to.pathname.startsWith("/stand-in/")) open(`${to.pathname}${to.search}`);
  };
  navigation.addEventListener("navigate", onNavigate);
});

afterEach(async () => {
  navigation.removeEventListener("navigate", onNavigate);
  close();
  forgetRecording();
  vi.restoreAllMocks();
  await cdp().send("Emulation.setEmulatedMedia", { features: [] });
});

describe.each(SIZES)("On a screen of $width pixels in $scheme colors", ({ width, height, scheme }) => {
  beforeEach(async () => {
    await page.viewport(width, height);
    await cdp().send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: scheme }] });
    expect(matchMedia("(prefers-color-scheme: dark)").matches).toBe(scheme === "dark");
  });

  test("a new person hears their own voice, then pays once, types and saves the sound", async () => {
    open("/");
    await expect.element(words("From $9 a month. You hear your voice before you pay.")).toBeVisible();
    await looksRight();
    await page.getByRole("link", { name: "Pricing" }).last().click();
    for (const price of ["$9", "$19", "$39", "About 90 minutes of speech each month", "About 190 minutes", "About 390 minutes"]) {
      await expect.element(page.getByText(price, { exact: false }).first()).toBeVisible();
    }
    await page.getByText("Are there limits?").click();
    await expect.element(words("The highest limit is $25 a day, and $10 a day until seven days after your first payment.")).toBeVisible();
    await expect.element(words("All customers together can use $200 a day.")).toBeVisible();
    expect(page.getByRole("button", { name: /^Pay / }).elements()).toHaveLength(0);
    await looksRight();

    await link("Make my voice first").first().click();
    await expect.element(words("Where should we save your voice?")).toBeVisible();
    await looksRight();
    await page.getByLabelText("Your email").fill("ann@example.com");
    await button("Send code").click();
    await expect.element(words("a code is on its way")).toBeVisible();
    await page.getByLabelText("Code from the email").fill("AAAA-AAAA");
    await button("Sign in").click();
    await expect.element(page.getByRole("alert")).toHaveTextContent("That code did not work. Look at it again, or ask for a new one.");
    await looksRight();
    await button("Send a new code").click();
    await vi.waitFor(() => expect(standIn.seen.filter((seen) => seen === "POST /api/cloud/codes")).toHaveLength(2));
    await page.getByLabelText("Code from the email").fill(" abcd-2345 ");
    await button("Sign in").click();

    await expect.element(words("My words are apple, river, seven.")).toBeVisible();
    await expect.element(button("Start recording")).toBeVisible();
    await looksRight();
    await chooseRecording(9);
    await expect.element(words("Does this sound like you?")).toBeVisible();
    await expect.element(button("Make my voice")).toBeDisabled();
    await looksRight();
    await page.getByRole("button", { name: /^Play my recording/ }).click();
    await expect.element(words("Then tick the box above.")).toBeVisible();
    await expect.element(button("Make my voice")).toBeDisabled();
    expect(standIn.copies).toHaveLength(0);
    await page.getByLabelText(/^This is my own voice, I am 18 or older/).click();
    await button("Make my voice").click();

    await expect.element(words("Here you are.")).toBeVisible();
    expect(standIn.copies.map(({ name, agree }) => [name, agree])).toEqual([["My voice", "yes"]]);
    expect(link("Sounds like me. Go on").elements()).toHaveLength(0);
    await looksRight();
    await button("Hear yourself").click();
    await link("Sounds like me. Go on").click();

    await expect.element(words("Keep your voice")).toBeVisible();
    await looksRight();
    await button("Pay $9 and start").click();
    await vi.waitFor(() => expect(left.at(-1)).toContain("/stand-in/stripe?session=cs_"));
    open(`/billing${new URL(left.at(-1) ?? "").search}`);
    await expect.element(words("You're in.")).toBeVisible();
    await expect.element(words("Then it renews.")).toBeVisible();
    await expect.element(words("To change plans, cancel the one you have")).toBeVisible();
    await looksRight();

    await link("Type something").click();
    await expect.element(words("About 90 minutes left")).toBeVisible();
    await expect.element(button("Speak it")).toBeDisabled();
    await looksRight();
    await page.getByLabelText("Your words").fill("Happy birthday, Grandma!");
    await button("Speak it").click();
    const save = link("Save the sound file");
    await expect.element(save).toHaveAttribute("download", "bluebox-happy-birthday-grandma.wav");
    expect(standIn.spoken).toEqual([{ text: "Happy birthday, Grandma!", voiceId: standIn.voices[0]?.id }]);
    await looksRight();
    const file = await (await saved(save.element() as HTMLAnchorElement)).arrayBuffer();
    expect(new TextDecoder("latin1").decode(file.slice(0, 200))).toMatch(/^RIFF.{4}WAVEfmt .*LIST.*AI-made speech.*data/s);

    open("/voice");
    await button("Delete My voice").click();
    await expect.element(words("we can't bring it back")).toBeVisible();
    await looksRight();
    await button("Yes, delete it").click();
    await expect.element(words("My words are apple, river, seven.")).toBeVisible();
    expect(standIn.voices).toEqual([]);
  });

  test("a customer adds money, makes a link and a key, approves an agent, takes both away and stops", async () => {
    standIn.enter("ann@example.com");
    open("/billing?item=Link");
    await button("Pay for Link at Stripe").click();
    await vi.waitFor(() => expect(left).toHaveLength(1));
    standIn.pay("cs_1");
    open("/billing?item=TopUp10");
    await button("Pay for Top-up $10 at Stripe").click();
    await vi.waitFor(() => expect(left).toHaveLength(2));
    open("/billing?session=cs_2");
    await expect.element(words("Left to spend: $10")).toBeVisible();
    open("/billing?session=cs_2");
    await expect.element(words("Left to spend: $10")).toBeVisible();

    open("/account");
    await expect.element(words("Money added")).toBeVisible();
    await looksRight();
    await link("Keys and links").click();
    await page.getByLabelText("Name of the computer").fill("Desk Mac");
    await button("Make a link").click();
    const command = words(`~/.local/bin/bluebox connect BLUE-2600 --cloud ${window.location.origin}`);
    await expect.element(command).toBeVisible();
    await expect.element(words("Waiting for your computer")).toBeVisible();
    await expect.element(words("docker compose exec bluebox bluebox")).toBeVisible();
    await looksRight();

    standIn.connectComputer();
    await expect.element(page.getByText("Connected", { exact: true }), { timeout: 10_000 }).toBeVisible();
    await expect.element(page.getByText(/\/mcp\/lnk_/)).toBeVisible();
    expect(command.elements()).toHaveLength(0);
    await page.getByLabelText("Name of the computer").fill("Laptop");
    await button("Make a link").click();
    await expect.element(words("Your plan has one link, and you are using it.")).toBeVisible();
    open("/approve/ask_1");
    await expect.element(words("Let Travel helper use Desk Mac?")).toBeVisible();
    await expect.element(words("agent.example")).toBeVisible();
    await expect.element(words("Prepare calls, without dialing them, and see how those calls end, but only if you also allowed that")).toBeVisible();
    const rights = page.getByRole("region", { name: "Allow an agent" }).getByRole("list");
    for (const never of ["Call people for you, without asking you again", "Copy a voice", "Read your contacts"]) {
      await expect.element(rights.nth(1).getByText(never, { exact: true })).toBeVisible();
      expect(rights.nth(0).getByText(never).elements()).toHaveLength(0);
    }
    await looksRight();
    await button("Allow").click();
    await vi.waitFor(() => expect(left.at(-1)).toBe("https://agent.example/done?code=1"));

    open("/keys");
    await expect.element(page.getByText("Connected", { exact: true })).toBeVisible();
    await button("Remove the agent Travel helper").click();
    await looksRight();
    await button("Keep it").click();
    await button("Remove the agent Travel helper").click();
    await button("Yes, remove it").click();
    await expect.element(words("No agent is approved yet.")).toBeVisible();

    await expect.element(button("Move the link Desk Mac to another computer")).toBeVisible();

    await expect.element(words("/v1/audio/speech")).not.toBeVisible();
    await page.getByLabelText("Name of the key").fill("Laptop");
    await button("Make a key").click();
    await expect.element(page.getByText(NEW_KEY, { exact: true })).toBeVisible();
    await expect.element(words(`curl ${window.location.origin}/v1/audio/speech -H "Authorization: Bearer YOUR_KEY"`)).toBeVisible();
    await expect.element(words("Without voice your newest voice speaks.")).toBeVisible();
    await expect.element(words("Up to 2,000 letters in one request. A sound file you send can have up to 10 MB.")).toBeVisible();
    await expect.element(words("we cannot show it again")).toBeVisible();
    await looksRight();
    open("/keys");
    await expect.element(words("ends in 9f27, never used")).toBeVisible();
    expect(page.getByText(NEW_KEY, { exact: true }).elements()).toHaveLength(0);
    await button("Remove the key Laptop").click();
    await button("Yes, remove it").click();
    await vi.waitFor(() => expect(page.getByText("Laptop", { exact: true }).elements()).toHaveLength(0));
    await button("Remove the link Desk Mac").click();
    await button("Yes, remove it").click();
    await vi.waitFor(() => expect(page.getByText("Desk Mac", { exact: true }).elements()).toHaveLength(0));

    open("/billing");
    await button("Stop all work").click();
    await expect.element(words("You stopped all work.")).toBeVisible();
    await looksRight();
    expect(standIn.wallet.stopped).toBe(true);
    await button("Allow work again").click();
    await expect.element(button("Stop all work")).toBeVisible();
    expect(standIn.wallet.stopped).toBe(false);
  });

  test("the owner stops everything, closes what is for sale, clears a note and holds one account", async () => {
    standIn.enter(OWNER);
    standIn.desk.attention = [
      { id: "pi_1:unclear", at: 1_798_300_000, what: "Payment pi_1 added nothing. Look at it in Stripe.", doneByHand: true },
      { id: "pi_2:OpenDispute", at: 1_798_300_000, what: "Payment pi_2 is disputed. Answer it in Stripe.", doneByHand: false },
    ];
    open("/account");
    await link("Owner page").click();
    await button("Stop everything").click();
    await expect.element(words("Everything is stopped.")).toBeVisible();
    await looksRight();
    await button("Let work go on").click();
    await expect.element(button("Stop everything")).toBeVisible();

    expect(page.getByRole("button", { name: /pi_2/ }).elements()).toHaveLength(0);
    await button("I took care of it: Payment pi_1 added nothing. Look at it in Stripe.").click();
    await vi.waitFor(() => expect(page.getByText(/pi_1/).elements()).toHaveLength(0));
    await expect.element(words("Payment pi_2 is disputed.")).toBeVisible();

    await button("Close links").click();
    await expect.element(button("Open links")).toBeVisible();
    await button("Close speaking").click();
    await expect.element(button("Open speaking")).toBeVisible();

    await page.getByLabelText("New daily limit for everybody, in dollars").fill("12.50");
    await button("Set the limit").click();
    await expect.element(words("$1.23 of $12.50")).toBeVisible();

    await expect.element(words("No account is on hold.")).toBeVisible();
    await page.getByLabelText("Email of the account").fill("nobody@example.com");
    await button("Put on hold").click();
    await expect.element(words("No account has this email.")).toBeVisible();
    await page.getByLabelText("Email of the account").fill(OWNER);
    await button("Put on hold").click();
    await expect.element(words(`${OWNER} is on hold now.`)).toBeVisible();
    expect(standIn.wallet.frozen).toBe(true);
    expect(page.getByRole("list", { name: "On hold" }).getByRole("listitem").elements()).toHaveLength(1);
    await looksRight();
    await button(`Take ${OWNER} off hold`).click();
    await expect.element(words(`${OWNER} is not on hold now.`)).toBeVisible();
    await expect.element(words("No account is on hold.")).toBeVisible();
    expect(standIn.wallet.frozen).toBe(false);

    open("/plans");
    await expect.element(words("Nothing is for sale right now.")).toBeVisible();
    expect(page.getByRole("link", { name: /^Get / }).elements()).toHaveLength(0);
    expect(page.getByRole("button", { name: /^Pay / }).elements()).toHaveLength(0);
    open("/billing");
    await expect.element(words("Nothing is for sale right now.")).toBeVisible();
    expect(page.getByRole("button", { name: /at Stripe$/ }).elements()).toHaveLength(0);
  });

  test.each(["/", "/plans", "/developers", "/run", "/terms", "/privacy", "/console", "/sign-in"])("%s can be read", async (path) => {
    open(path);
    await looksRight();
  });
});

describe("When something goes wrong", () => {
  beforeEach(() => page.viewport(1280, 900));

  test("a lost answer says so, never repeats the order by itself and leaves the button ready", async () => {
    standIn.enter("ann@example.com");
    open("/billing?item=Link");
    let orders = 0;
    lose = (request) => {
      if (!request.url.endsWith("/api/cloud/checkout")) return false;
      orders += 1;
      return true;
    };
    await button("Pay for Link at Stripe").click();
    await expect.element(words("we do not know if it worked")).toBeVisible();
    await expect.element(button("Pay for Link at Stripe")).toBeEnabled();
    expect(orders).toBe(1);
    expect(left).toEqual([]);
  });

  test("a second press while the first is under way sends nothing", async () => {
    standIn.enter("ann@example.com");
    const { promise: answered, resolve: answer } = Promise.withResolvers<boolean>();
    lose = (request) => (request.url.endsWith("/api/cloud/checkout") ? answered : false);
    open("/billing?item=Link");
    const pay = button("Pay for Link at Stripe");
    await expect.element(pay).toBeVisible();
    const element = pay.element() as HTMLButtonElement;
    element.click();
    await expect.element(pay).toBeDisabled();
    element.click();
    answer(false);
    await vi.waitFor(() => expect(left).toHaveLength(1));
    expect(standIn.seen.filter((seen) => seen === "POST /api/cloud/checkout")).toHaveLength(1);
  });

  test("an unknown payment is not called paid, and can be checked again", async () => {
    standIn.enter("ann@example.com");
    open("/billing?session=cs_someone_elses");
    await expect.element(words("We could not check this payment yet.")).toBeVisible();
    await button("Check again").click();
    await vi.waitFor(() =>
      expect(standIn.seen.filter((seen) => seen === "POST /api/cloud/checkout/arrived")).toHaveLength(2),
    );
    expect(standIn.wallet.left).toBe(0);
  });

  test("a disputed, held or overdrawn account says why nothing runs", async () => {
    standIn.enter("ann@example.com");
    const plan = { item: "Link", paidUntil: 0, ending: false, open: false } as const;
    standIn.wallet = { ...standIn.wallet, left: -5_000_000, frozen: true, disputed: true, plan };
    open("/billing");
    await expect.element(words("This plan is closed. Its payment was given back or is disputed.")).toBeVisible();
    await expect.element(words("A payment is disputed at your bank.")).toBeVisible();
    await expect.element(words("Left to spend: -$5")).toBeVisible();
    await expect.element(words("More was used than is paid for")).toBeVisible();
    await expect.element(words("You can buy again when this account is no longer on hold.")).toBeVisible();
    expect(page.getByRole("button", { name: /at Stripe$/ }).elements()).toHaveLength(0);
    standIn.wallet = { ...standIn.wallet, left: 0, disputed: false };
    open("/account");
    await expect.element(words("This account is on hold.")).toBeVisible();
    await expect.element(link(SUPPORT)).toHaveAttribute("href", `mailto:${SUPPORT}`);
  });

  test("a stop by the owner is said on the account and billing pages, and gone when work goes on", async () => {
    standIn.enter("ann@example.com");
    for (const address of ["/account", "/billing"]) {
      standIn.desk.stopped = true;
      open(address);
      await expect.element(words("Work is stopped for everybody right now.")).toBeVisible();
      standIn.desk.stopped = false;
      open(address);
      await expect.element(words("You have no plan.")).toBeVisible();
      expect(words("Work is stopped for everybody").elements()).toHaveLength(0);
    }
  });

  test("long amounts of money stay apart on a narrow phone", async () => {
    standIn.enter("ann@example.com");
    standIn.wallet = { ...standIn.wallet, left: 24_939_370, usedToday: 60_630 };
    for (const width of [320, 360, 390, 1280]) {
      await page.viewport(width, 844);
      open("/account");
      const [left, used] = [page.getByText("$24.93937", { exact: true }), page.getByText("$0.06063", { exact: true })];
      await expect.element(left).toBeVisible();
      const drawn = (element: Element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        return range.getBoundingClientRect();
      };
      const [a, b] = [drawn(left.element()), drawn(used.element())];
      expect(a.right < b.left || a.bottom <= b.top, `${String(width)}: ${String(a.right)} and ${String(b.left)}`).toBe(true);
    }
  });

  test("an old sign-in is told to sign in again before it makes a key or adds a passkey", async () => {
    standIn.signedIn = { ...standIn.enter("ann@example.com"), mayAddKeys: false };
    open("/account");
    await expect.element(words("A new passkey needs a sign-in from the last hour.")).toBeVisible();
    open("/keys");
    await expect.element(words("A new key needs a sign-in from the last hour.")).toBeVisible();
    expect(page.getByLabelText("Name of the key").elements()).toHaveLength(0);
    await link("Sign in again").click();
    await signIn("ann@example.com");
    await expect.element(page.getByLabelText("Name of the key")).toBeVisible();
    open("/account");
    await button("Sign out on every device").click();
    await vi.waitFor(() => expect(left.at(-1)).toBe(`${window.location.origin}/`));
    expect(standIn.signedIn).toBeNull();
    expect(standIn.seen).toContain("DELETE /api/cloud/sessions/all");
  });

  test("moving a link asks first, and shows the new command only until it is used", async () => {
    standIn.enter("ann@example.com");
    open("/billing?item=Link");
    await button("Pay for Link at Stripe").click();
    await vi.waitFor(() => expect(left).toHaveLength(1));
    standIn.pay("cs_1");
    open("/keys");
    await page.getByLabelText("Name of the computer").fill("Desk Mac");
    await button("Make a link").click();
    await expect.element(words("BLUE-2600")).toBeVisible();
    standIn.connectComputer();
    open("/keys");
    await button("Move the link Desk Mac to another computer").click();
    await expect.element(words("The computer connected now stops as soon as the new one connects.")).toBeVisible();
    expect(standIn.seen).not.toContain("POST /api/cloud/links/lnk_2/code");
    await button("Yes, show the command").click();
    await expect.element(words("BLUE-1971")).toBeVisible();
    standIn.connectComputer();
    await vi.waitFor(() => expect(words("BLUE-1971").elements()).toHaveLength(0), { timeout: 10_000 });
  });

  test("the owner sees that payments are tests and that no support address is set", async () => {
    standIn.enter(OWNER);
    standIn.desk = { ...standIn.desk, testPayments: true, supportEmail: null };
    open("/desk");
    await expect.element(words("Payments are tests. Only you can buy")).toBeVisible();
    await expect.element(words("Customers see no address to write to.")).toBeVisible();
    standIn.desk = { ...standIn.desk, testPayments: false, supportEmail: SUPPORT };
    open("/desk");
    await expect.element(button("Stop everything")).toBeVisible();
    expect(words("Payments are tests.").elements()).toHaveLength(0);
    expect(words("Customers see no address").elements()).toHaveLength(0);
  });

  test("each finished charge is shown once in words and exact dollars, and money set aside is not called a charge", async () => {
    const line = { at: 1_798_000_000, meter: null, units: 0, amount: 0, projectId: null } as const;
    standIn.enter("ann@example.com");
    standIn.wallet = {
      ...standIn.wallet,
      left: 4_962_980,
      held: 60_000,
      lines: [
        { ...line, kind: "hold", meter: "SpokenLetters", units: 2_000, amount: 60_000 },
        { ...line, kind: "setting" },
        { ...line, kind: "release" },
        { ...line, kind: "finish", meter: "SpokenLetters", units: 1_234, amount: 123_400 },
        { ...line, kind: "payment", amount: -5_000_000 },
        { ...line, kind: "payment", amount: 10_000_000 },
      ],
    };
    open("/account");
    await expect.element(words("$0.06 is set aside for work that is running now.")).toBeVisible();
    const charges = page.getByRole("region", { name: "Payments" }).getByRole("listitem").elements();
    expect(charges.map((item) => [item.firstChild?.firstChild?.textContent, item.lastChild?.textContent])).toEqual([
      ["A job did not finish. Nothing was charged", "$0.00"],
      ["Speaking, 1,234 letters", "-$0.1234"],
      ["Money taken back out", "-$5.00"],
      ["Money added", "$10.00"],
    ]);
  });

  test("a limit is read in exact cents, and one that is too high is refused", async () => {
    standIn.enter("ann@example.com");
    open("/billing");
    const limit = page.getByLabelText("New limit in dollars");
    await limit.fill("7.505");
    await button("Set the limit").click();
    await expect.element(words("Write an amount in dollars")).toBeVisible();
    await limit.fill("26");
    await button("Set the limit").click();
    await expect.element(words("Something in this request is missing or wrong.")).toBeVisible();
    await limit.fill("4.35");
    await button("Set the limit").click();
    await expect.element(words("Your limit is $4.35 a day.")).toBeVisible();
    expect(standIn.wallet.dayLimit).toBe(4_350_000);
  });

  test("a link in a sign-in address cannot send a person to another site", async () => {
    for (const next of ["https://evil.example/account", "//evil.example/account", "/\\evil.example", "javascript:alert(1)", "/console"]) {
      standIn.signedIn = null;
      open(`/sign-in?next=${encodeURIComponent(next)}`);
      await signIn("ann@example.com");
      await vi.waitFor(() => expect(left.at(-1)).toBe(`${window.location.origin}/create`));
    }
  });

  test("an agent that wants to come back to a script is not followed", async () => {
    standIn.enter("ann@example.com");
    standIn.ask = { ...standIn.ask, returnsTo: "javascript:document.title='taken'" };
    open("/approve/ask_1");
    await button("Do not allow").click();
    await expect.element(words("We could not open the next page.")).toBeVisible();
    expect(left).toEqual([]);
    expect(document.title).not.toBe("taken");
  });

  test("a stranger does not see the owner page, and an unknown question shows nothing", async () => {
    standIn.enter("ann@example.com");
    open("/desk");
    await expect.element(words("There is nothing here.")).toBeVisible();
    open("/approve/ask_9");
    await expect.element(words("There is nothing here.")).toBeVisible();
  });
});

describe("Making and using a voice", () => {
  beforeEach(() => page.viewport(390, 844));

  test("the microphone is on only while it records, and a sign-in that ran out keeps the recording", async () => {
    const context = new AudioContext();
    const tone = context.createOscillator();
    const target = context.createMediaStreamDestination();
    tone.connect(target);
    tone.start();
    const [track] = target.stream.getAudioTracks();
    const ask = vi.spyOn(navigator.mediaDevices, "getUserMedia").mockResolvedValue(target.stream);
    standIn.enter("ann@example.com");
    open("/voice");
    await expect.element(button("Start recording")).toBeVisible();
    expect(ask).not.toHaveBeenCalled();
    await button("Start recording").click();
    await expect.element(page.getByText("0:09", { exact: true }), { timeout: 15_000 }).toBeVisible();
    expect(track?.readyState).toBe("live");
    await looksRight();
    await button("Stop").click();
    await expect.element(words("Does this sound like you?")).toBeVisible();
    expect(track?.readyState).toBe("ended");
    await expect.element(page.getByRole("button", { name: /^Play my recording \(0:(?:09|1\d)\)$/ })).toBeVisible();
    await context.close();

    await page.getByRole("button", { name: /^Play my recording/ }).click();
    await page.getByLabelText(/^This is my own voice, I am 18 or older/).click();
    standIn.signedIn = null;
    await button("Make my voice").click();
    await expect.element(words("Your recording is still here. You don't need to read it again.")).toBeVisible();
    await signIn("ann@example.com");
    await expect.element(words("Does this sound like you?")).toBeVisible();
    await page.getByRole("button", { name: /^Play my recording/ }).click();
    await page.getByLabelText(/^This is my own voice, I am 18 or older/).click();
    await button("Make my voice").click();
    await expect.element(words("Here you are.")).toBeVisible();
    expect(ask).toHaveBeenCalledTimes(1);
    const [copy] = standIn.copies;
    const wav = new DataView(copy?.file ?? new ArrayBuffer(44));
    expect([wav.getUint16(20, true), wav.getUint16(22, true), wav.getUint32(24, true), wav.getUint16(34, true)]).toEqual([1, 1, CLOUD_LIMITS.speechSampleRate, 16]);
    expect(wav.byteLength).toBeGreaterThan(CLOUD_LIMITS.voiceClipLeastSeconds * CLOUD_LIMITS.speechSampleRate * 2);
  });

  test("a microphone that starts late is waited for, and the clock counts only what was recorded", async () => {
    const context = new AudioContext();
    await context.suspend();
    const tone = context.createOscillator();
    const target = context.createMediaStreamDestination();
    tone.connect(target);
    tone.start();
    vi.spyOn(navigator.mediaDevices, "getUserMedia").mockResolvedValue(target.stream);
    standIn.enter("ann@example.com");
    open("/voice");
    await button("Start recording").click();
    await expect.element(words("One moment. Your microphone is starting.")).toBeVisible();
    const since = performance.now();
    await vi.waitFor(() => expect(performance.now() - since).toBeGreaterThan(2_500), { timeout: 5_000 });
    expect(words("Start reading.").elements()).toHaveLength(0);
    await expect.element(page.getByText("0:00", { exact: true })).toBeVisible();
    await looksRight();
    await context.resume();
    await expect.element(words("We are listening. Start reading.")).toBeVisible();
    await expect.element(page.getByText("0:01", { exact: true })).toBeVisible();
    await button("Start over").click();
    await context.close();
  });

  test.each([
    { letters: "wide", size: "100%", widths: [320, 360, 375, 412], high: 66 },
    { letters: "usual", size: "130%", widths: [375, 412], high: 85 },
  ] as const)("the first row stays one row with $letters letters at $size", async ({ letters, size, widths, high }) => {
    const back = await useLetters(letters);
    document.documentElement.style.fontSize = size;
    const found: string[] = [];
    try {
      for (const email of ["", "ann@example.com", OWNER]) {
        standIn = new StandIn(window.location.origin);
        if (email !== "") standIn.enter(email);
        open("/plans");
        await expect.element(page.getByRole("link", { name: email === "" ? "Sign in" : "Account", exact: true })).toBeVisible();
        for (const width of widths) {
          await page.viewport(width, 812);
          const header = document.querySelector("header");
          const cut = Array.from(header?.querySelectorAll("nav a") ?? []).filter((each) => each.checkVisibility() && each.getBoundingClientRect().right > width);
          if (header === null || header.offsetHeight > high || cut.length > 0) found.push(`${email} at ${String(width)}: ${String(header?.offsetHeight)}`);
        }
      }
      expect(found).toEqual([]);
    } finally {
      document.documentElement.style.fontSize = "";
      back();
    }
  });

  test.each([
    ["NotAllowedError", "Your browser is blocking the microphone."],
    ["NotFoundError", "We can't find a microphone."],
    ["NotReadableError", "Another app is using your microphone."],
  ])("a microphone that gives %s says what to do next", async (name, says) => {
    vi.spyOn(navigator.mediaDevices, "getUserMedia").mockRejectedValue(new DOMException("no", name));
    standIn.enter("ann@example.com");
    open("/voice");
    await button("Start recording").click();
    await expect.element(words(says)).toBeVisible();
    await expect.element(button("Try again")).toBeEnabled();
    await looksRight();
  });

  test("a recording that is too short or not a sound never leaves the browser", async () => {
    standIn.enter("ann@example.com");
    open("/voice");
    await chooseRecording(4);
    await expect.element(words("That was too short.")).toBeVisible();
    await button("Record again").click();
    await page.getByText("I want to record with another app").click();
    await page.getByLabelText(/^Read the same text out loud/).upload(new File(["not a sound"], "me.wav", { type: "audio/wav" }));
    await expect.element(words("We can't open this recording.")).toBeVisible();
    expect(standIn.copies).toHaveLength(0);
  });

  test("a sentence that was not heard is read again, and an old sentence is replaced by a new one", async () => {
    standIn.enter("ann@example.com");
    standIn.nextCopy = { refused: "VOICE_CHECK" };
    open("/voice");
    await copyMyVoice();
    await expect.element(words("We could not hear the sentence. Read it again, a little slower.")).toBeVisible();
    await looksRight();
    await button("Record again").click();
    standIn.nextCopy = { refused: "VOICE_CHECK", check: "quiet" };
    await copyMyVoice();
    await expect.element(words("We could hardly hear you.")).toBeVisible();
    await button("Record again").click();
    standIn.nextCopy = { refused: "NOT_FOUND", why: "This sentence cannot be used any more. Ask for a new one and record again." };
    const sentences = () => standIn.seen.filter((seen) => seen === "POST /api/cloud/voices/sentence").length;
    await copyMyVoice();
    await expect.element(words("This sentence cannot be used any more.")).toBeVisible();
    expect(sentences()).toBe(1);
    await button("Record again").click();
    await vi.waitFor(() => expect(sentences()).toBe(2));
    await copyMyVoice();
    await expect.element(words("Here you are.")).toBeVisible();
    expect(new Set(standIn.copies.map(({ sentenceId }) => sentenceId)).size).toBe(2);
  });

  test("recording again before paying replaces the one voice, and only after the new recording is agreed to", async () => {
    standIn.enter("ann@example.com");
    const before = standIn.addVoice();
    open("/voice");
    await button("Not quite, record again").click();
    await chooseRecording(9);
    await page.getByRole("button", { name: /^Play my recording/ }).click();
    await expect.element(words("The new voice takes the place of My voice.")).toBeVisible();
    expect(standIn.voices).toEqual([before]);
    await page.getByLabelText(/^This is my own voice, I am 18 or older/).click();
    await button("Make my voice").click();
    await expect.element(words("Here you are.")).toBeVisible();
    expect(standIn.voices).toHaveLength(1);
    expect(standIn.voices[0]?.id).not.toBe(before.id);
  });

  test("a plan with more voices lets a person add one with a name and choose it when typing", async () => {
    customer("Creator");
    standIn.addVoice();
    open("/voice");
    await button("Add another voice").click();
    await chooseRecording(9);
    await page.getByRole("button", { name: /^Play my recording/ }).click();
    await page.getByLabelText("Name of this voice").fill("Radio voice");
    await page.getByLabelText(/^This is my own voice, I am 18 or older/).click();
    await button("Make my voice").click();
    await expect.element(page.getByRole("heading", { name: "Radio voice" })).toBeVisible();
    const old = standIn.voices.find(({ name }) => name === "My voice");
    open("/create");
    await page.getByLabelText("Voice", { exact: true }).selectOptions("My voice");
    await page.getByLabelText("Your words").fill("Hello");
    await button("Speak it").click();
    await expect.element(link("Save the sound file")).toBeVisible();
    expect(standIn.spoken).toEqual([{ text: "Hello", voiceId: old?.id }]);
  });

  test("a text that is too long is not sent, and a sound that fails says what was charged", async () => {
    customer("Starter");
    standIn.addVoice();
    open("/create");
    const box = page.getByLabelText("Your words");
    await box.fill("a".repeat(2_001));
    await expect.element(words("That's a bit long. Keep it under 2,000 letters. You have 2,001.")).toBeVisible();
    await expect.element(button("Speak it")).toBeDisabled();
    await box.fill("Hello there");
    standIn.nextSound = { refused: "PROVIDER_FAILED" };
    await button("Speak it").click();
    await expect.element(words("That didn't work. Nothing was charged. Try again.")).toBeVisible();
    standIn.nextSound = "breaks";
    await button("Speak it").click();
    await expect.element(words("The sound broke off. If that was our fault, nothing was charged.")).toBeVisible();
    expect(link("Save the sound file").elements()).toHaveLength(0);
    await expect.element(words("About 90 minutes left")).toBeVisible();
    await button("Speak it").click();
    await expect.element(link("Save the sound file")).toBeVisible();
    expect(standIn.wallet.left).toBe(9_000_000 - 1_100);
  });

  test("without a voice, a plan or minutes the typing page shows the one next step", async () => {
    standIn.enter("ann@example.com");
    open("/create");
    await expect.element(words("First, make your voice")).toBeVisible();
    await looksRight();
    standIn.addVoice();
    open("/create");
    await expect.element(link("See the plans")).toHaveAttribute("href", "/plans");
    customer("Starter");
    standIn.wallet = { ...standIn.wallet, left: 0 };
    open("/create");
    await expect.element(words("You've used all your minutes")).toBeVisible();
    await expect.element(link("Get more now")).toHaveAttribute("href", "/plans#more");
    await looksRight();
    open("/plans");
    await button("Add $10").click();
    await vi.waitFor(() => expect(left.at(-1)).toContain("/stand-in/stripe?session="));
    expect(page.getByRole("button", { name: /^Pay / }).elements()).toHaveLength(0);
  });

  test("copying that is closed says so, and offers no recording", async () => {
    standIn.enter("ann@example.com");
    standIn.sentenceRefused = { refused: "NOT_OPEN" };
    open("/voice");
    await expect.element(words("This is not open yet.")).toBeVisible();
    expect(button("Start recording").elements()).toHaveLength(0);
  });
});

describe("Passkeys", () => {
  test("a device adds one, signs in with it and takes it away", async () => {
    await page.viewport(1280, 900);
    await cdp().send("WebAuthn.enable");
    const { authenticatorId } = await cdp().send("WebAuthn.addVirtualAuthenticator", {
      options: {
        protocol: "ctap2",
        transport: "internal",
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    });
    try {
      standIn.enter("ann@example.com");
      open("/account");
      await page.getByLabelText("Name of this device").fill("This laptop");
      await button("Switch it on").click();
      await expect.element(button("Remove the passkey This laptop")).toBeVisible();
      await button("Sign out").click();
      await vi.waitFor(() => expect(left.at(-1)).toBe(`${window.location.origin}/`));
      expect(standIn.signedIn).toBeNull();

      open("/sign-in");
      await button("Use my face or fingerprint").click();
      await vi.waitFor(() => expect(left.at(-1)).toBe(`${window.location.origin}/create`));
      open("/account");
      await expect.element(words("Signed in as ann@example.com")).toBeVisible();
      await button("Remove the passkey This laptop").click();
      await button("Yes, remove it").click();
      await vi.waitFor(() => expect(standIn.signedIn?.passkeys).toEqual([]));
    } finally {
      await cdp().send("WebAuthn.removeVirtualAuthenticator", { authenticatorId });
      await cdp().send("WebAuthn.disable");
    }
  });
});

describe("On a person's own computer", () => {
  // spec/core/link.md, "Story: Reach my own Bluebox from an online agent"
  test("the console shows the link on every tab, and switches it off after one question", async () => {
    await page.viewport(390, 844);
    let link: OwnLinkView | null = {
      address: "https://cloud.example.com/mcp/lnk_1",
      connected: true,
      allowed: ["VoiceRead", "VoiceSpeak", "PolicyRead"],
    };
    const sent: string[] = [];
    vi.mocked(fetch).mockImplementation((input, init) => {
      const path = new URL(input instanceof Request ? input.url : input, window.location.origin).pathname;
      if (path === "/api/console/action") {
        sent.push(typeof init?.body === "string" ? init.body : "");
        link = null;
      }
      return Promise.resolve(Response.json({ ...LIVE_SNAPSHOT, link }));
    });
    open("/console");
    const status = page.getByRole("region", { name: "Link to online agents" });
    const says = (text: string) => expect.element(status.getByText(text, { exact: false })).toBeVisible();
    await says("Online agents can reach this computer through a link");
    await says("https://cloud.example.com/mcp/lnk_1");
    await says("Allowed: see your list of voices; speak with your voices; read your safety settings and the numbers in them.");
    await looksRight();
    await button("Agent Pairing").click();
    await expect.element(status).toBeVisible();
    await button("Switch the link off").click();
    expect(sent).toEqual([]);
    await button("Yes, switch it off").click();
    await says("Link to online agents: off");
    expect(sent).toEqual(['{"action":"switchOffLink"}']);

    link = { address: "https://cloud.example.com/mcp/lnk_1", connected: false, allowed: ["VoiceRead"] };
    open("/console");
    await says("set up, but not connected right now");
  });

  test("a running Bluebox is never asked what is for sale, and nothing is sold", async () => {
    const asked: string[] = [];
    let link: OwnLinkView | null = null;
    vi.mocked(fetch).mockImplementation((input) => {
      asked.push(new URL(input instanceof Request ? input.url : input, window.location.origin).pathname);
      return Promise.resolve(Response.json({ service: "bluebox", link }));
    });
    vi.stubEnv("VITE_BLUEBOX_HOSTED_URL", "https://cloud.example.com");
    open("/plans");
    await expect.element(words("It sells nothing, and it calls us only when you link it or give it your key for calls.")).toBeVisible();
    link = { address: "https://cloud.example.com/mcp/lnk_1", connected: true, allowed: ["VoiceRead"] };
    open("/plans");
    await expect.element(words("It is linked to the hosted service, because you set that up.")).toBeVisible();
    expect(page.getByRole("link", { name: /^Get |hosted service/ }).elements()).toHaveLength(0);
    for (const address of ["/account", "/voice", "/create", "/keys"]) {
      open(address);
      await expect.element(words("There are no accounts here")).toBeVisible();
    }
    expect(new Set(asked)).toEqual(new Set(["/health", "/api/console/snapshot"]));
    vi.unstubAllEnvs();
  });
});
