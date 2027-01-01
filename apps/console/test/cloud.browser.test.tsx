// spec/core/plans.md, "Story: See what hosting costs"; spec/core/plans.md, "Story: Call as myself with fifteen minutes free"; spec/core/plans.md, "Story: Talk to a copy of my own voice before I sign up"; spec/cloud/access.md, "Story: Open an account and keep my keys to myself"; spec/cloud/money.md, "Story: Pay first, then use"; spec/cloud/money.md, "Story: Move from Link to Pro"; spec/core/link.md, "Story: Reach my own Bluebox from an online agent"; spec/cloud/desk.md, "Story: Stop everything with one switch"; spec/console/index.md, "Story: Choose between running Bluebox myself and paying for hosting"
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type {} from "@vitest/browser-playwright";
import { CLOUD_VOICE_SCRIPT, type OwnLinkView } from "@bluebox/core";
import { cdp, page } from "vitest/browser";
import "../src/main.css";
import { App } from "../src/App.tsx";
import { LIVE_SNAPSHOT } from "./live-snapshot.ts";
import { NEW_KEY, OWNER, RIGHT_CODE, ROBOT_SITE_KEY, SUPPORT, StandIn } from "./stand-in.ts";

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

const cloudflare = { answers: true, shown: 0, siteKeys: new Set<string>(), removed: 0 };

const turnstile = {
  render(box: HTMLElement, options: { readonly sitekey: string; readonly callback: (answer: string) => void }): string {
    cloudflare.shown += 1;
    cloudflare.siteKeys.add(options.sitekey);
    box.textContent = "Cloudflare's check";
    if (cloudflare.answers) options.callback(`answer-${String(cloudflare.shown)}`);
    return `widget-${String(cloudflare.shown)}`;
  },
  remove(): void {
    cloudflare.removed += 1;
  },
};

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
const bindingOf = (found: { readonly element: () => Element }) => {
  const bound = found.element().closest("[data-quint]");
  return [bound?.getAttribute("data-story"), bound?.getAttribute("data-quint")];
};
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

beforeEach(() => {
  standIn = new StandIn(window.location.origin);
  left = [];
  lose = () => false;
  Object.assign(cloudflare, { answers: true, shown: 0, siteKeys: new Set<string>(), removed: 0 });
  Object.assign(window, { turnstile });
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
  vi.restoreAllMocks();
  await cdp().send("Emulation.setEmulatedMedia", { features: [] });
});

describe.each(SIZES)("On a screen of $width pixels in $scheme colors", ({ width, height, scheme }) => {
  beforeEach(async () => {
    await page.viewport(width, height);
    await cdp().send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: scheme }] });
    expect(matchMedia("(prefers-color-scheme: dark)").matches).toBe(scheme === "dark");
  });

  test("a new person sees the price, signs up, pays once and sees the plan", async () => {
    open("/");
    await expect.element(words("Your first 15 minutes of calls")).toBeVisible();
    await expect.element(words("A minute, after that")).toBeVisible();
    await expect.element(link("Try For Free")).toBeVisible();
    await words("Every price").click();
    await expect.element(words("The highest limit is $25 a day, and $10 a day until seven days after your first payment.")).toBeVisible();
    await expect.element(words("You pay first and spend after. At zero, work stops. You never get a bill for more.")).toBeVisible();
    expect(page.getByRole("link", { name: /Blog|Prices/ }).elements().filter((found) => found.closest("header") !== null)).toHaveLength(0);
    await looksRight();

    open("/billing?item=Link");
    await expect.element(link("Sign in")).toBeVisible();
    await looksRight();
    await link("Sign in").click();

    await page.getByLabelText("Your email").fill("ann@example.com");
    await looksRight();
    await button("Send code").click();
    await expect.element(words("a code is on its way")).toBeVisible();
    await page.getByLabelText("Code from the email").fill("AAAA-AAAA");
    await button("Sign in").click();
    await expect.element(page.getByRole("alert")).toHaveTextContent("That code did not work. Look at it again, or ask for a new one.");
    await expect.element(page.getByLabelText("Code from the email")).toHaveValue("AAAA-AAAA");
    await expect.element(page.getByLabelText("Code from the email")).toHaveAttribute("aria-invalid", "true");
    await looksRight();
    await button("Send a new code").click();
    await vi.waitFor(() => expect(standIn.seen.filter((seen) => seen === "POST /api/cloud/codes")).toHaveLength(2));
    await expect.element(page.getByLabelText("Code from the email")).toHaveValue("");
    await page.getByLabelText("Code from the email").fill(" abcd-2345 ");
    await button("Sign in").click();

    await expect.element(button("Pay for Link at Stripe")).toBeVisible();
    expect(page.getByRole("button", { name: /at Stripe$/ }).elements()).toHaveLength(1);
    await looksRight();
    await button("Pay for Link at Stripe").click();
    await vi.waitFor(() => expect(left.at(-1)).toContain("/stand-in/stripe?session=cs_"));

    open("/billing?session=cs_1");
    await expect.element(words("Thank you.")).toBeVisible();
    await expect.element(words("Then it renews.")).toBeVisible();
    expect(words("To change plans, cancel the one you have").elements()).toHaveLength(0);

    // spec/cloud/money.md, "Story: Move from Link to Pro / Only Link moves to Pro while its month runs"
    await expect.element(words("the part of its month that you did not use goes back to your card")).toBeVisible();
    await looksRight();
    const move = button("Move to Pro at Stripe");
    const bound = move.element().closest("[data-story]");
    expect([bound?.getAttribute("data-story"), bound?.getAttribute("data-quint")]).toEqual(['spec/cloud/money.md, "Story: Move from Link to Pro"', "mayOrderPlan"]);
    await move.click();
    await vi.waitFor(() => expect(left.at(-1)).toContain("/stand-in/stripe?session=cs_2"));
    open("/billing?session=cs_2");
    await expect.element(words("Pro, $20 a month")).toBeVisible();
    await expect.element(words("Left to spend: $20")).toBeVisible();
    await expect.element(words("To change plans, cancel the one you have")).toBeVisible();
    expect(page.getByRole("button", { name: /^Move to/ }).elements()).toHaveLength(0);
    await looksRight();
  });

  // spec/cloud/access.md, "Story: Open an account and keep my keys to myself / Nobody new gets in without a robot check, and without a key for the check sign-ups stay closed"
  test("a code is sent only after the robot check, and each new code needs a new check", async () => {
    cloudflare.answers = false;
    open("/sign-in");
    const check = page.getByRole("group", { name: "Check that you are a person" });
    await expect.element(check).toBeVisible();
    expect([check.element().getAttribute("data-story"), check.element().getAttribute("data-quint")]).toEqual([
      'spec/cloud/access.md, "Story: Open an account and keep my keys to myself"',
      "maySendCode",
    ]);
    await page.getByLabelText("Your email").fill("ann@example.com");
    cloudflare.answers = true;
    await button("Send code").click();
    await expect.element(page.getByRole("alert")).toHaveTextContent("The check that you are a person did not pass. Do it once more, then try again. A passkey works without it.");
    expect(page.getByLabelText("Code from the email").elements()).toHaveLength(0);
    await expect.element(page.getByLabelText("Your email")).toHaveValue("ann@example.com");
    await looksRight();
    await vi.waitFor(() => expect([cloudflare.shown, cloudflare.removed]).toEqual([2, 1]));

    await button("Send code").click();
    await expect.element(words("a code is on its way")).toBeVisible();
    await vi.waitFor(() => expect(cloudflare.shown).toBe(3));
    await button("Send a new code").click();
    await vi.waitFor(() => expect(standIn.robotAnswers).toEqual(["answer-2", "answer-3"]));
    expect([...cloudflare.siteKeys]).toEqual([ROBOT_SITE_KEY]);

    standIn.desk.robotCheckReady = false;
    standIn.signupsOpen = false;
    standIn.enter(OWNER);
    open("/desk");
    await expect.element(words("Sign-ups stay closed until the robot check is set up.")).toBeVisible();
    await looksRight();
    open("/sign-in");
    await expect.element(words("New accounts are closed for now.")).toBeVisible();
    expect(check.elements()).toHaveLength(0);
  });

  // spec/core/plans.md, "Story: Call as myself with fifteen minutes free"
  test("a person makes a free call, reads the report, and copies their voice only with a recorded yes", async () => {
    const story = 'spec/core/plans.md, "Story: Call as myself with fifteen minutes free"';
    const choose = (said: string) => {
      const input = page.getByLabelText("Your recording").element() as HTMLInputElement;
      const files = new DataTransfer();
      files.items.add(new File([said], "me.webm", { type: "audio/webm" }));
      input.files = files.files;
    };
    const ask = async (number: string) => {
      await page.getByLabelText("Number to call").fill(number);
      await page.getByLabelText("What should Bluebox do?").fill("Ask whether they have it in stock.");
      await button("Call").click();
    };
    open("/sign-in?next=/calls");
    await signIn("ann@example.com");
    await expect.element(page.getByRole("heading", { level: 1 })).toHaveTextContent("Dashboard");
    await expect.element(page.getByRole("region", { name: "Your account" }).getByText("ann@example.com")).toBeVisible();
    await expect.element(link("Billing")).toHaveAttribute("href", "/billing");
    await expect.element(words("15 minutes free")).toBeVisible();
    expect(container?.querySelector('form[data-quint="mayStartCall"]')?.getAttribute("data-story")).toBe(story);
    expect(container?.querySelector('form[data-quint="mayCopyVoice"]')?.getAttribute("data-story")).toBe(story);
    await looksRight();

    await ask("911");
    await expect.element(page.getByRole("alert")).toHaveTextContent("Bluebox calls ordinary phone numbers in the United States and Canada only.");
    expect(standIn.calls.calls).toHaveLength(0);
    await expect.element(page.getByLabelText("Number to call")).toHaveValue("911");
    await expect.element(page.getByLabelText("What should Bluebox do?")).toHaveValue("Ask whether they have it in stock.");
    await ask("(415) 555-0134");
    await expect.element(words("+14155550134")).toBeVisible();
    await expect.element(words("Ringing")).toBeVisible();
    await expect.element(page.getByLabelText("Number to call")).toHaveValue("");
    expect(standIn.calls.calls[0]).toMatchObject({ number: "+14155550134", task: "Ask whether they have it in stock.", voice: "asteria" });
    await ask("(415) 555-0135");
    await expect.element(page.getByRole("alert")).toHaveTextContent("A call is already running. Wait for it to end, or hang up.");
    expect(standIn.calls.calls).toHaveLength(1);

    standIn.endCall(standIn.calls.calls[0]?.id ?? "", 120, "Yes. It is in stock until 6 pm.");
    await button("Look again").click();
    await expect.element(words("Yes. It is in stock until 6 pm.")).toBeVisible();
    await expect.element(words("13 minutes free")).toBeVisible();
    await expect.element(words("120 seconds, free.")).toBeVisible();
    await words("What was said").click();
    await expect.element(words("Hello, this is an AI assistant calling for a customer. This call is recorded.")).toBeVisible();
    const recording = page.getByLabelText("Recording of the call to +14155550134").element() as HTMLAudioElement;
    expect([recording.getAttribute("src"), recording.getAttribute("data-story"), recording.getAttribute("data-quint")]).toEqual([
      `/api/cloud/calls/${standIn.calls.calls[0]?.id ?? ""}/recording`,
      story,
      "mayHearCall",
    ]);
    expect((await fetch(recording.src)).headers.get("content-type")).toBe("audio/wav");
    open("/console");
    await expect.element(page.getByRole("heading", { level: 1 })).toHaveTextContent("Dashboard");
    await expect.element(words("Yes. It is in stock until 6 pm.")).toBeVisible();

    choose("Hello, this is me.");
    await button("Copy my voice").click();
    await expect.element(page.getByRole("alert")).toHaveTextContent('Begin with "I agree that Bluebox may copy my voice." and read only the words on the page, then send it again.');
    expect(standIn.calls.voiceCopy).toBeNull();
    choose(CLOUD_VOICE_SCRIPT);
    await button("Copy my voice").click();
    await expect.element(words("Your voice was copied on")).toBeVisible();
    await expect.element(page.getByLabelText("Voice", { exact: true })).toHaveValue("mine");
    await looksRight();
    await button("Delete the copy of your voice").click();
    await button("Delete it").click();
    await expect.element(words("Record yourself reading this aloud")).toBeVisible();
    expect(standIn.calls.voiceCopy).toBeNull();
  });

  // spec/core/plans.md, "Story: Talk to a copy of my own voice before I sign up"
  test("a visitor copies their voice, talks with the copy, and is asked to sign up when the time is over", async () => {
    const story = 'spec/core/plans.md, "Story: Talk to a copy of my own voice before I sign up"';
    const sound = new AudioContext();
    const tone = sound.createOscillator();
    tone.start();
    const microphone = vi.spyOn(navigator.mediaDevices, "getUserMedia").mockImplementation(() => {
      const line = sound.createMediaStreamDestination();
      tone.connect(line);
      return Promise.resolve(line.stream);
    });
    const trial = page.getByRole("region", { name: "Try your own voice" });
    const sent = () => standIn.seen.filter((asked) => asked.startsWith("POST /api/cloud/demo"));
    const say = async (heard: string, answer: string) => {
      standIn.micHears = heard;
      standIn.copySays = answer;
      await button("Talk").click();
      await button("Send").click();
      await expect.element(trial.getByText(answer, { exact: false })).toBeVisible();
    };

    open("/clone-your-voice");
    await expect.element(trial.getByText("I agree that Bluebox may copy my voice.", { exact: false })).toBeVisible();
    expect(container?.querySelector('button[data-quint="mayStartDemo"]')?.getAttribute("data-story")).toBe(story);
    await looksRight();
    microphone.mockRejectedValueOnce(new DOMException("No", "NotAllowedError"));
    await button("Record").click();
    await expect.element(page.getByRole("alert")).toHaveTextContent("Bluebox cannot hear you. Allow the microphone, then press again.");
    expect(sent()).toEqual([]);

    standIn.micHears = "Hello, this is me.";
    await button("Record").click();
    await button("Stop and copy my voice").click();
    await expect.element(page.getByRole("alert")).toHaveTextContent('Begin with "I agree that Bluebox may copy my voice." and read only the words on the page, then send it again.');
    expect(standIn.demoSecondsLeft).toBe(0);
    standIn.micHears = CLOUD_VOICE_SCRIPT;
    await button("Record").click();
    await button("Stop and copy my voice").click();
    await expect.element(trial.getByText("Now talk to yourself", { exact: false })).toBeVisible();
    expect(container?.querySelector('button[data-quint="mayAnswerInDemo"]')?.getAttribute("data-story")).toBe(story);
    expect(standIn.demoSecondsLeft).toBe(120);

    await say("Do I really sound like this?", "You do. This is a copy of your voice.");
    await expect.element(trial.getByText("Do I really sound like this?", { exact: false })).toBeVisible();
    await expect.element(trial.getByText("About 80 seconds left.", { exact: false })).toBeVisible();
    expect(page.getByLabelText("Your copy speaking").element().getAttribute("src")).toMatch(/^data:audio\/wav;base64,UklGR/);
    await looksRight();
    await say("Tell me a secret.", "I have none.");
    await say("Goodbye then.", "See you on the phone.");
    await expect.element(trial.getByText("That was your voice", { exact: false })).toBeVisible();
    await expect.element(trial.getByText("The trial copy of your voice is deleted.", { exact: false })).toBeVisible();
    await expect.element(trial.getByRole("link", { name: "Try For Free" })).toHaveAttribute("href", "/sign-in?next=/calls");
    expect(container?.querySelector('button[data-quint="mayAnswerInDemo"]')).toBeNull();
    expect(sent()).toHaveLength(5);
    await looksRight();
    tone.stop();
    await sound.close();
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
    for (const never of ["Dial a call", "Copy a voice", "Read your contacts"]) {
      await expect.element(page.getByText(never, { exact: true })).toBeVisible();
    }
    await looksRight();
    await button("Allow").click();
    await vi.waitFor(() => expect(left.at(-1)).toBe("https://agent.example/done?code=1"));

    open("/account");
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
    await expect.element(words("Voices: asteria, luna, stella,")).toBeVisible();
    await expect.element(words("Up to 2,000 letters in one request. Sound is WAV only, and a file can have up to 10 MB.")).toBeVisible();
    await expect.element(words("we cannot show it again")).toBeVisible();
    await looksRight();
    open("/account");
    await expect.element(words("ends in 9f27, never used")).toBeVisible();
    expect(page.getByText(NEW_KEY, { exact: true }).elements()).toHaveLength(0);
    await button("Remove the key Laptop").click();
    await button("Yes, remove it").click();
    await vi.waitFor(() => expect(page.getByText("Laptop", { exact: true }).elements()).toHaveLength(0));
    await button("Remove the link Desk Mac").click();
    await button("Yes, remove it").click();
    await vi.waitFor(() => expect(page.getByText("Desk Mac", { exact: true }).elements()).toHaveLength(0));

    await button("Stop all work").click();
    await expect.element(words("You stopped all work.")).toBeVisible();
    await looksRight();
    expect(standIn.wallet.stopped).toBe(true);
    await button("Allow work again").click();
    await expect.element(button("Stop all work")).toBeVisible();
    expect(standIn.wallet.stopped).toBe(false);
  });

  // spec/cloud/access.md, "Story: Open an account and keep my keys to myself / A key belongs to one account for ever and never works again once it is removed"
  test("a person makes a code for a program, sees it once until it is used, and takes the program's key away", async () => {
    const story = 'spec/cloud/access.md, "Story: Open an account and keep my keys to myself"';
    const claim = (code: string) => fetch("/api/cloud/keys/claim", { method: "POST", body: JSON.stringify({ code }) });
    const keys = page.getByRole("region", { name: "Keys in My first project" }).first();
    standIn.enter("ann@example.com");
    open("/account");
    const make = button("Make a sign-in code");
    await expect.element(make).toBeVisible();
    expect(bindingOf(make)).toEqual([story, "mayDoAccountWork"]);
    expect(page.getByText(/^PROGR-/).elements()).toHaveLength(0);
    await page.getByLabelText("Name of the program").fill("Bluebox on my Mac");
    await make.click();
    const first = page.getByText("PROGR-AM231", { exact: true });
    await expect.element(first).toBeVisible();
    expect(bindingOf(first)).toEqual([story, "pageShowsCode"]);
    await expect.element(words("It works once, for 10 minutes, until Dec")).toBeVisible();
    await expect.element(button("Copy the sign-in code")).toBeVisible();
    await expect.element(page.getByLabelText("Name of the program")).toHaveValue("");
    await looksRight();

    await page.getByLabelText("Name of the program").fill("Bluebox on my Mac");
    await make.click();
    const second = page.getByText("PROGR-AM232", { exact: true });
    await expect.element(second).toBeVisible();
    expect(first.elements()).toHaveLength(0);
    expect((await claim("PROGR-AM231")).status).toBe(403);
    expect(standIn.signedIn?.projects[0]?.keys).toEqual([]);

    expect((await claim("PROGR-AM232")).status).toBe(200);
    await expect.element(keys.getByText("Bluebox on my Mac", { exact: true }), { timeout: 10_000 }).toBeVisible();
    await expect.element(words("ends in 9f27, never used")).toBeVisible();
    expect(second.elements()).toHaveLength(0);
    expect((await claim("PROGR-AM232")).status).toBe(403);
    await looksRight();
    const remove = button("Remove the key Bluebox on my Mac");
    expect(bindingOf(remove)).toEqual([story, "removeKey"]);
    await remove.click();
    await button("Yes, remove it").click();
    await vi.waitFor(() => expect(standIn.signedIn?.projects[0]?.keys).toEqual([]));
    await vi.waitFor(() => expect(remove.elements()).toHaveLength(0));
  });

  // spec/cloud/desk.md, "Story: Stop everything with one switch / Everything starts closed, and stopping refuses all new work without touching the other switches"
  test("the owner opens and closes hosted thinking, but not while a part is missing", async () => {
    const story = 'spec/cloud/desk.md, "Story: Stop everything with one switch"';
    const models = "the speech models (publish again with --speech)";
    standIn.enter(OWNER);
    standIn.desk.missing = [{ name: "thinkingOpen", parts: [models] }];
    open("/desk");
    const row = page.getByRole("region", { name: "Switches" }).getByRole("listitem").filter({ hasText: "Thinking" });
    await expect.element(row).toMatchTextContent(/^Thinking: closed/);
    await expect.element(row.getByText("for $0.40 a million tokens read and $3 a million written", { exact: false })).toBeVisible();
    await expect.element(row.getByText(`Missing: ${models}`, { exact: false })).toBeVisible();
    const openIt = button("Open thinking");
    expect(bindingOf(openIt)).toEqual([story, "openService"]);
    await openIt.click();
    await expect.element(page.getByRole("alert").filter({ hasText: "This cannot work yet." })).toHaveTextContent(`This cannot work yet. Missing: ${models}.`);
    expect(standIn.desk.thinkingOpen).toBe(false);
    await expect.element(row).toMatchTextContent(/^Thinking: closed/);
    await looksRight();

    standIn.desk.missing = [];
    open("/desk");
    await openIt.click();
    const closeIt = button("Close thinking");
    await expect.element(closeIt).toBeVisible();
    await expect.element(row).toMatchTextContent(/^Thinking: openThe/);
    expect(bindingOf(closeIt)).toEqual([story, "closeService"]);
    expect(standIn.desk).toMatchObject({ thinkingOpen: true, speakingOpen: true, listeningOpen: false, callsOpen: true });
    await looksRight();

    await button("Stop everything").click();
    await expect.element(words("Everything is stopped.")).toBeVisible();
    await expect.element(closeIt).toBeVisible();
    expect(standIn.desk).toMatchObject({ stopped: true, thinkingOpen: true });
    await button("Let work go on").click();
    await expect.element(button("Stop everything")).toBeVisible();
    await closeIt.click();
    await expect.element(openIt).toBeVisible();
    expect(standIn.desk).toMatchObject({ thinkingOpen: false, speakingOpen: true, callsOpen: true });
    open("/desk");
    await expect.element(row).toMatchTextContent(/^Thinking: closed/);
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

    open("/billing");
    await expect.element(words("Nothing is for sale right now.")).toBeVisible();
    expect(page.getByRole("button", { name: /at Stripe$/ }).elements()).toHaveLength(0);
  });

  test.each(["/", "/run", "/terms", "/privacy", "/console"])("%s can be read", async (path) => {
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
      await expect.element(words(address === "/account" ? "Left to spend" : "You have no plan.")).toBeVisible();
      expect(words("Work is stopped for everybody").elements()).toHaveLength(0);
    }
  });

  test("long amounts of money stay apart on a narrow phone", async () => {
    standIn.enter("ann@example.com");
    standIn.wallet = { ...standIn.wallet, left: 24_939_370, usedToday: 60_630 };
    for (const width of [320, 360, 390, 1280]) {
      await page.viewport(width, 844);
      open("/account");
      const [left, used] = [page.getByText("$24.93937", { exact: true }), page.getByText("$0.06063 of $10", { exact: true })];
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
    await expect.element(words("A new key needs a sign-in from the last hour.")).toBeVisible();
    await expect.element(words("A new passkey needs a sign-in from the last hour.")).toBeVisible();
    await expect.element(words("A new link needs a sign-in from the last hour.")).toBeVisible();
    await expect.element(words("Deleting the account needs a sign-in from the last hour.")).toBeVisible();
    await expect.element(words("A sign-in code for a program needs a sign-in from the last hour.")).toBeVisible();
    for (const label of ["Name of the key", "Name of the computer", "Name of the program"]) expect(page.getByLabelText(label).elements()).toHaveLength(0);
    expect(button("Delete account").elements()).toHaveLength(0);
    await link("Sign in again").first().click();
    await signIn("ann@example.com");
    await expect.element(page.getByLabelText("Name of the key")).toBeVisible();
    await button("Sign out on every device").click();
    await vi.waitFor(() => expect(left.at(-1)).toBe(`${window.location.origin}/`));
    expect(standIn.signedIn).toBeNull();
    expect(standIn.seen).toContain("DELETE /api/cloud/sessions/all");
  });

  // spec/cloud/access.md, "Story: Open an account and keep my keys to myself / A key belongs to one account for ever and never works again once it is removed"
  test("a sign-in that grew old on an open page makes no code, and signing out everywhere ends the code that waits", async () => {
    standIn.enter("ann@example.com");
    open("/account");
    await page.getByLabelText("Name of the program").fill("Bluebox on my Mac");
    standIn.signedIn = { ...standIn.enter("ann@example.com"), mayAddKeys: false };
    await button("Make a sign-in code").click();
    await expect.element(page.getByRole("alert")).toHaveTextContent("Sign in again first. This needs a sign-in from the last hour.");
    expect(page.getByText(/^PROGR-/).elements()).toHaveLength(0);
    await expect.element(page.getByLabelText("Name of the program")).toHaveValue("Bluebox on my Mac");

    standIn.enter("ann@example.com");
    await button("Make a sign-in code").click();
    await expect.element(page.getByText("PROGR-AM231", { exact: true })).toBeVisible();
    standIn.signedIn = null;
    await expect.element(words("Sign in first"), { timeout: 10_000 }).toBeVisible();
    expect(page.getByText(/^PROGR-/).elements()).toHaveLength(0);
    expect((await fetch("/api/cloud/keys/claim", { method: "POST", body: JSON.stringify({ code: "PROGR-AM231" }) })).status).toBe(403);
  });

  // spec/cloud/access.md, "Story: Open an account and keep my keys to myself / One code for a program waits at a time, and the page shows no other"
  test("a code goes from the page when another page makes a newer one, and a used code never comes back", async () => {
    const elsewhere = async (projectId: string) => {
      const response = await fetch("/api/cloud/keys/code", { method: "POST", headers: { "x-bluebox": "1" }, body: JSON.stringify({ projectId, name: "Other" }) });
      return ((await response.json()) as { readonly code: string }).code;
    };
    const claim = async (code: string) => (await fetch("/api/cloud/keys/claim", { method: "POST", body: JSON.stringify({ code }) })).status;
    const shown = () => page.getByText(/^PROGR-/).elements().map((found) => found.textContent);
    const person = standIn.enter("ann@example.com");
    standIn.signedIn = { ...person, projects: [...person.projects, { id: "prj_2", name: "Second", keys: [], keyCodeEndsAt: null, links: [] }] };
    open("/account");
    const make = async (name: string) => {
      const programs = page.getByRole("region", { name: `Programs in ${name}` });
      await programs.getByLabelText("Name of the program").fill("Mac");
      await programs.getByRole("button", { name: "Make a sign-in code" }).click();
    };
    await make("My first project");
    await vi.waitFor(() => expect(shown()).toEqual(["PROGR-AM231"]));
    await make("Second");
    await vi.waitFor(() => expect(shown()).toEqual(["PROGR-AM232"]));
    expect(await claim("PROGR-AM231")).toBe(403);

    const newer = await elsewhere("prj_2");
    await vi.waitFor(() => expect(shown()).toEqual([]), { timeout: 10_000 });
    expect(await claim("PROGR-AM232")).toBe(403);
    expect(await claim(newer)).toBe(200);
    await expect.element(page.getByText("Other", { exact: true }), { timeout: 10_000 }).toBeVisible();

    await make("My first project");
    await vi.waitFor(() => expect(shown()).toEqual(["PROGR-AM234"]));
    expect(await claim("PROGR-AM234")).toBe(200);
    await elsewhere("prj_1");
    await expect.element(page.getByText("Mac", { exact: true }), { timeout: 10_000 }).toBeVisible();
    expect(shown()).toEqual([]);
  });

  test("an old sign-in can refuse an agent, and signs in again to allow it and comes back to the question", async () => {
    standIn.signedIn = { ...standIn.enter("ann@example.com"), mayAddKeys: false };
    open("/approve/ask_1");
    await expect.element(words("Allowing an agent needs a sign-in from the last hour.")).toBeVisible();
    await expect.element(button("Do not allow")).toBeVisible();
    expect(page.getByRole("button", { name: "Allow", exact: true }).elements()).toHaveLength(0);
    await expect.element(link("Sign in again")).toHaveAttribute("href", "/sign-in?next=/approve/ask_1");
    standIn.enter("ann@example.com");
    open("/approve/ask_1");
    await expect.element(page.getByRole("button", { name: "Allow", exact: true })).toBeVisible();
  });

  test("moving a link asks first, and shows the new command only until it is used", async () => {
    standIn.enter("ann@example.com");
    open("/billing?item=Link");
    await button("Pay for Link at Stripe").click();
    await vi.waitFor(() => expect(left).toHaveLength(1));
    standIn.pay("cs_1");
    open("/account");
    await page.getByLabelText("Name of the computer").fill("Desk Mac");
    await button("Make a link").click();
    await expect.element(words("BLUE-2600")).toBeVisible();
    standIn.connectComputer();
    open("/account");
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

  test("the owner reads what an open service is missing", async () => {
    standIn.enter(OWNER);
    standIn.desk = { ...standIn.desk, missing: [{ name: "callsOpen", parts: ["TWILIO_AUTH_TOKEN", "the speech models (publish again with --speech)"] }] };
    open("/desk");
    await expect.element(words("Calls: open, but it does not work")).toBeVisible();
    await expect.element(words("Missing: TWILIO_AUTH_TOKEN, the speech models (publish again with --speech)")).toBeVisible();
    expect(words("but it does not work").elements()).toHaveLength(1);
    await looksRight();
  });

  // spec/cloud/money.md, "Story: Pay first, then use / Each charge says what it was for and counts it in its own unit"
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
        { ...line, kind: "finish", meter: "SpokenLetters", units: 1_234, amount: 37_020 },
        { ...line, kind: "finish", meter: "HeardSeconds", units: 61, amount: 6_100 },
        { ...line, kind: "finish", meter: "CallSeconds", units: 180, amount: 270_000 },
        { ...line, kind: "finish", meter: "CallSeconds", units: 1, amount: 1_500 },
        { ...line, kind: "release", meter: "CallSeconds" },
        { ...line, kind: "finish", meter: "Tokens", units: 1_280, amount: 720 },
        { ...line, kind: "payment", amount: -5_000_000 },
        { ...line, kind: "payment", amount: 10_000_000 },
      ],
    };
    open("/account");
    await expect.element(words("$0.06 is set aside for work that is running now.")).toBeVisible();
    const charges = page.getByRole("region", { name: "Charges" }).getByRole("listitem").elements();
    expect(charges.map((item) => [item.firstChild?.firstChild?.textContent, item.lastChild?.textContent])).toEqual([
      ["A job did not finish. Nothing was charged", "$0.00"],
      ["Speaking, 1,234 letters", "-$0.03702"],
      ["Listening, 61 seconds", "-$0.0061"],
      ["Calling, 180 paid seconds", "-$0.27"],
      ["Calling, 1 paid second", "-$0.0015"],
      ["Calling, 0 paid seconds", "$0.00"],
      ["Thinking, 1,280 tokens read and written", "-$0.00072"],
      ["Money taken back out", "-$5.00"],
      ["Money added", "$10.00"],
    ]);
    expect(bindingOf(page.getByRole("region", { name: "Charges" }).getByRole("listitem").filter({ hasText: "Thinking" }))).toEqual(['spec/cloud/money.md, "Story: Pay first, then use"', "chargeName"]);
    await looksRight();
  });

  test("a limit is read in exact cents, and one that is too high is refused", async () => {
    standIn.enter("ann@example.com");
    open("/billing");
    const limit = page.getByLabelText("New limit in dollars");
    await limit.fill("7.505");
    await button("Set the limit").click();
    await expect.element(words("Write an amount in dollars")).toBeVisible();
    await expect.element(limit).toHaveValue("7.505");
    await expect.element(limit).toHaveAttribute("aria-invalid", "true");
    await limit.fill("26");
    await button("Set the limit").click();
    await expect.element(words("Something in this request is missing or wrong.")).toBeVisible();
    await limit.fill("4.35");
    await button("Set the limit").click();
    await expect.element(words("Your limit is $4.35 a day.")).toBeVisible();
    await expect.element(limit).toHaveValue("");
    await expect.element(limit).not.toHaveAttribute("aria-invalid");
    expect(standIn.wallet.dayLimit).toBe(4_350_000);
  });

  test("a link in a sign-in address cannot send a person to another site", async () => {
    for (const next of ["https://evil.example/account", "//evil.example/account", "/\\evil.example", "javascript:alert(1)", "/console"]) {
      standIn.signedIn = null;
      open(`/sign-in?next=${encodeURIComponent(next)}`);
      await signIn("ann@example.com");
      await vi.waitFor(() => expect(left.at(-1)).toBe(`${window.location.origin}/account`));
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
      await page.getByLabelText("Name of the passkey").fill("This laptop");
      await button("Add a passkey").click();
      await expect.element(button("Remove the passkey This laptop")).toBeVisible();
      await button("Sign out").click();
      await vi.waitFor(() => expect(left.at(-1)).toBe(`${window.location.origin}/`));
      expect(standIn.signedIn).toBeNull();

      open("/sign-in");
      await button("Sign in with a passkey").click();
      await vi.waitFor(() => expect(left.at(-1)).toBe(`${window.location.origin}/account`));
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
    open("/");
    await words("Every price").click();
    await expect.element(words("It sells nothing, and it never calls us unless you link it.")).toBeVisible();
    link = { address: "https://cloud.example.com/mcp/lnk_1", connected: true, allowed: ["VoiceRead"] };
    open("/");
    await expect.element(page.getByRole("link", { name: "Dashboard", exact: true })).toBeVisible();
    expect(page.getByRole("link", { name: /^Get |hosted service|Sign In/ }).elements()).toHaveLength(0);
    open("/account");
    await expect.element(words("There are no accounts here")).toBeVisible();
    expect(new Set(asked)).toEqual(new Set(["/health", "/api/console/snapshot"]));
    vi.unstubAllEnvs();
  });
});
