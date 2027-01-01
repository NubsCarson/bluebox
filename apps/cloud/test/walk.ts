import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { chromium, type Browser, type Locator, type Page } from "playwright";
import { openOutside } from "./outside.ts";
import { OUTSIDE, OWNER, SERVICE, openTown, type Town } from "./town.ts";

const { values: options } = parseArgs({ options: { pictures: { type: "string" } } });
const pictures = options.pictures === undefined ? undefined : path.resolve(options.pictures);
const VIEWS = [
  { width: 1280, height: 900, scheme: "light" },
  { width: 1280, height: 900, scheme: "dark" },
  { width: 390, height: 844, scheme: "light" },
  { width: 390, height: 844, scheme: "dark" },
] as const;

const PAGE_SIZE = `(({ scrollWidth, clientWidth, scrollHeight }) =>
  ({ tooWide: scrollWidth - clientWidth, tall: scrollHeight }))(document.documentElement)`;

interface Size {
  readonly tooWide: number;
  readonly tall: number;
}

function say(text: string): void {
  process.stdout.write(`${text}\n`);
}

class Someone {
  readonly page: Page;
  readonly outside: Page;
  readonly #name: string;
  readonly #troubles: string[];

  constructor(name: string, page: Page, outside: Page, troubles: string[]) {
    this.#name = name;
    this.page = page;
    this.outside = outside;
    this.#troubles = troubles;
    page.on("pageerror", (error) => troubles.push(`${name}: ${error.message}`));
    page.on("console", (message) => {
      if (message.type() === "error" && !message.text().startsWith("Failed to load resource")) troubles.push(`${name}: ${message.text()}`);
    });
  }

  async open(address: string): Promise<void> {
    await this.page.goto(`${SERVICE}${address}`);
  }

  button(name: string): Locator {
    return this.page.getByRole("button", { name, exact: true });
  }

  async press(...names: readonly string[]): Promise<void> {
    for (const name of names) await this.button(name).click();
  }

  async follow(name: string): Promise<void> {
    await this.page.getByRole("link", { name, exact: true }).click();
  }

  async seesPrices(): Promise<void> {
    await this.page.waitForURL(`${SERVICE}/#pricing`);
    const prices = this.page.getByRole("region", { name: "Pricing", exact: true });
    await prices.getByText("Every price").click();
    await prices.getByText("for 1,000 letters").waitFor();
  }

  async sees(...texts: readonly string[]): Promise<void> {
    for (const text of texts) await this.page.getByText(text).first().waitFor();
  }

  async write(label: string, text: string): Promise<void> {
    await this.page.getByLabel(label, { exact: true }).fill(text);
  }

  async shoot(screen: string): Promise<void> {
    if (pictures === undefined) return;
    await this.page.getByText(/^Loading/).first().waitFor({ state: "detached" });
    for (const { width, height, scheme } of VIEWS) {
      await this.page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
      await this.page.setViewportSize({ width, height });
      const { tooWide, tall } = await this.page.evaluate<Size>(PAGE_SIZE);
      if (tooWide > 0) this.#troubles.push(`${this.#name}: ${screen} is ${String(tooWide)} pixels too wide at ${String(width)}`);
      await this.page.setViewportSize({ width, height: Math.max(height, tall) });
      const file = path.join(pictures, `bluebox-${screen}-${String(width)}-${scheme}.png`);
      await this.page.screenshot({ path: file, animations: "disabled" });
    }
    await this.page.emulateMedia({ colorScheme: "light" });
    await this.page.setViewportSize({ width: 1280, height: 900 });
  }

  async passRobotCheck(): Promise<void> {
    await this.page.locator('[name="cf-turnstile-response"][value]:not([value=""])').waitFor({ state: "attached" });
  }

  async signIn(email: string): Promise<void> {
    await this.passRobotCheck();
    await this.write("Your email", email);
    await this.press("Send code");
    await this.page.getByLabel("Code from the email").waitFor();
    await this.outside.goto(OUTSIDE);
    const letter = await this.outside.getByRole("region", { name: "Letters" }).locator("pre").first().textContent();
    await this.write("Code from the email", /[A-Z2-9]{4}-[A-Z2-9]{4}/.exec(letter ?? "")?.[0] ?? "");
    await this.press("Sign in");
  }

  async buy(item: string): Promise<void> {
    await this.press(`Pay for ${item} at Stripe`);
    await this.press("Pay with a pretend card");
    await this.sees("Thank you.");
  }
}

async function someone(browser: Browser, name: string, troubles: string[]): Promise<Someone> {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: "light" });
  context.setDefaultTimeout(30_000);
  return new Someone(name, await context.newPage(), await context.newPage(), troubles);
}

async function walk(town: Town, browser: Browser, troubles: string[]): Promise<void> {
  const owner = await someone(browser, "owner", troubles);
  const ann = await someone(browser, "ann", troubles);

  for (const [screen, address] of Object.entries({
    start: "/",
    run: "/run",
    terms: "/terms",
    privacy: "/privacy",
    console: "/console",
    "prices-closed": "/prices",
  })) {
    await ann.open(address);
    await ann.page.getByRole("heading").first().waitFor();
    if (screen === "prices-closed") await ann.seesPrices();
    await ann.shoot(screen);
  }
  await ann.open("/sign-in");
  await ann.sees("New accounts are closed for now.");
  await ann.shoot("sign-in-closed");
  await ann.write("Your email", "ann@example.com");
  await ann.passRobotCheck();
  await ann.press("Send code");
  await ann.page.getByLabel("Code from the email").waitFor();
  assert.equal(town.mail.letters.length, 0);
  say("closed: the prices are shown, and a stranger gets no code");

  await owner.open("/desk");
  await owner.follow("Sign in");
  await owner.signIn(OWNER);
  await owner.sees("Owner page");
  await owner.open("/billing");
  await owner.sees("Nothing is for sale right now.");
  await owner.open("/desk");
  await owner.sees("Owner page");
  await owner.shoot("desk-closed");
  await owner.sees("TWILIO_ACCOUNT_SID");
  await owner.press("Open calls");
  await owner.sees("This cannot work yet. Missing: TWILIO_ACCOUNT_SID");
  await owner.button("Open thinking").waitFor();
  for (const door of ["sign-ups", "links", "speaking", "thinking"]) {
    await owner.press(`Open ${door}`);
    await owner.button(`Close ${door}`).waitFor();
  }
  await owner.open("/desk");
  await owner.button("Close thinking").waitFor();
  await owner.shoot("desk-open");
  say("owner: signed in with an emailed code, found nothing for sale, and opened sign-ups, links, speaking and thinking");

  await ann.open("/prices");
  await ann.seesPrices();
  await ann.shoot("prices");
  await ann.follow("Try For Free");
  await ann.page.getByLabel("Your email").waitFor();
  await ann.shoot("sign-in");
  await ann.signIn("ann@example.com");
  await ann.follow("Billing");
  await ann.sees("You have no plan.");
  await ann.shoot("billing-link");
  await ann.buy("Link");
  await ann.sees("Then it renews.");
  await ann.open("/billing?item=TopUp10");
  await ann.buy("Top-up $10");
  await ann.sees("Left to spend: $10");
  await ann.shoot("billing-paid");
  say("ann: signed up, bought a Link and a $10 top-up; every Stripe message came twice at once and counted once");

  await ann.open("/account");
  await ann.write("Name of the project", "Reception");
  await ann.press("Make a project");
  const project = ann.page.getByRole("region", { name: "Project Reception" }).or(ann.page.getByLabel("Project Reception")).first();
  await project.getByLabel("Name of the key").fill("Laptop");
  await project.getByRole("button", { name: "Make a key", exact: true }).click();
  const key = (await ann.page.getByText(/^bbx_key_/).textContent()) ?? "";
  await project.getByLabel("Name of the computer").fill("Desk Mac");
  await project.getByRole("button", { name: "Make a link", exact: true }).click();
  const command = (await ann.page.getByText(/bluebox connect \S+ --cloud/).textContent()) ?? "";
  await ann.shoot("account-new");
  say("ann: made a project, a key and a link");

  const { outside } = ann;
  await outside.goto(OUTSIDE);
  await outside.getByLabel("Command").fill(command);
  await outside.getByRole("button", { name: "Run it" }).click();
  await outside.getByText("This Bluebox is linked.").waitFor();
  await ann.page.getByText("Connected", { exact: true }).waitFor();
  assert.equal(await ann.page.getByText(command).count(), 0);
  const address = (await ann.page.getByText(/\/mcp\/lnk_/).textContent()) ?? "";

  await ann.page.goto(OUTSIDE);
  await ann.write("Address", address);
  await ann.press("Let it knock");
  await ann.sees("Let Travel helper use Desk Mac?");
  await ann.shoot("approve");
  await ann.press("Allow");
  await ann.sees("Tools: ", "Speaking: worked", "Dialing: refused with 403");
  assert.doesNotMatch((await ann.page.getByText("Tools: ").textContent()) ?? "", /call_dial|voice_clone|contacts/);
  say("link: a pretend computer connected, ann let one agent in, it spoke, and dialing was refused");

  const speak = async (text: string) => {
    await outside.goto(OUTSIDE);
    await outside.getByLabel("Key").fill(key);
    await outside.getByLabel("Text").fill(text);
    await outside.getByRole("button", { name: "Speak it" }).click();
    return (await outside.locator("p").first().textContent()) ?? "";
  };
  assert.match(await speak("a".repeat(1_000)), /bytes of sound came back/);
  await ann.open("/account");
  await ann.sees("Speaking, 1,000 letters", "$9.97");
  await ann.shoot("account");
  await ann.open("/billing");
  await ann.write("New limit in dollars", "0.05");
  await ann.press("Set the limit");
  await ann.sees("Your limit is $0.05 a day.");
  assert.match(await speak("b".repeat(700)), /Refused with 429: Your limit for today is reached/);
  assert.match(await speak("c".repeat(600)), /bytes of sound came back/);
  await ann.open("/billing");
  await ann.sees("Left to spend: $9.952", "$0.048 is used");
  await ann.shoot("billing-limit");
  say("speech: 1,000 letters cost $0.03, the balance went down, and the daily limit refused the next job before it ran");

  const topUp = town.stripe.all("payment_intent").find((payment) => payment.amount === 1_000)?.id ?? "";
  await outside.goto(OUTSIDE);
  await outside.getByRole("button", { name: `Refund ${topUp}`, exact: true }).click();
  await ann.open("/billing");
  await ann.sees("Left to spend: -$0.048", "More was used than is paid for");
  await ann.shoot("billing-refunded");
  assert.match(await speak("d"), /Refused with 402: There is not enough money left/);
  say("refund: the $10 went back out, the 4.8 cents already used stay owed, and the next job was refused");

  const link = town.stripe.all("payment_intent").find((payment) => payment.amount === 500)?.id ?? "";
  await outside.goto(OUTSIDE);
  await outside.getByRole("button", { name: `Dispute ${link}`, exact: true }).click();
  await outside.getByRole("button", { name: "Let it work again" }).click();
  await outside.getByText("refused with 403: This account is on hold.").first().waitFor();
  await ann.open("/billing");
  await ann.sees("A payment is disputed at your bank.", "Its payment was given back or is disputed.");
  await ann.shoot("billing-disputed");
  await owner.open("/desk");
  await owner.sees("is disputed. The account is on hold until you lift it.");
  await owner.sees("ann@example.com");
  await owner.press("Stop everything");
  await owner.sees("Everything is stopped.");
  await owner.shoot("desk-stopped");
  await ann.open("/account");
  await ann.sees("Work is stopped for everybody right now.");
  await owner.press("Let work go on");
  await owner.button("Stop everything").waitFor();
  say("dispute: the link stopped at once, the owner was told, and one switch stopped and resumed all work");

  await ann.open("/account");
  await ann.shoot("account-on-hold");
  await ann.press("Delete account and everything in it");
  await ann.shoot("account-delete");
  await ann.press("Yes, delete it");
  await ann.page.waitForURL(`${SERVICE}/`);
  await ann.open("/account");
  await ann.sees("Sign in first");
  assert.match(await speak("e"), /Refused with 401/);
  await outside.goto(OUTSIDE);
  await outside.getByRole("button", { name: "Let it work again" }).click();
  await outside.getByText("refused with 404").first().waitFor();
  assert.ok(town.stripe.all("subscription").every((plan) => plan.status === "canceled"));
  await owner.open("/desk");
  await owner.sees("Accounts");
  await owner.shoot("desk");
  say("deleted: ann is signed out, her key and link are dead, and her plan is cancelled at Stripe");

  await ann.open("/sign-in?next=/billing");
  await ann.signIn("ann@example.com");
  await ann.sees("This account is on hold.", "help@example.com", "You can buy again when this account is no longer on hold.");
  await owner.open("/desk");
  await owner.sees("Somebody deleted an account that was on hold or owed money");
  await owner.press("Take ann@example.com off hold");
  await owner.sees("ann@example.com is not on hold now.");
  await ann.open("/billing");
  await ann.button("Pay for Link at Stripe").waitFor();
  say("back: the same email starts on hold until the owner lifts it");

  await ann.open("/billing?item=TopUp10");
  await ann.buy("Top-up $10");
  await ann.open("/account");
  await ann.write("Name of the program", "Bluebox on my Mac");
  await ann.press("Make a sign-in code");
  const waiting = ann.page.getByText(/^[A-Z2-9]{5}-[A-Z2-9]{5}$/);
  const code = (await waiting.textContent()) ?? "";
  await ann.sees("It works once, for 10 minutes, until");
  await ann.shoot("account-program-code");
  await outside.goto(town.ownPage());
  await outside.getByLabel("Sign-in code").fill(code);
  await outside.getByLabel("Sign-in code").press("Enter");
  await outside.getByText("Signed in. Bluebox thinks with the hosted model").waitFor();
  await ann.sees("Bluebox on my Mac");
  await waiting.waitFor({ state: "detached" });
  const ask = async (answer: string) => {
    await outside.getByLabel("What do you want").fill("Ask the dentist when they open.");
    await outside.getByRole("button", { name: "Send" }).click();
    await outside.getByText(answer).waitFor();
  };
  await outside.getByRole("button", { name: "New call" }).click();
  await ask("I could not work that out.");
  await ann.open("/account");
  await ann.sees("Thinking, 1,280 tokens read and written");
  assert.equal(await ann.page.getByText("Listening,").count(), 0);
  await ann.shoot("account-thinking");
  await ann.press("Remove the key Bluebox on my Mac", "Yes, remove it");
  await ann.button("Remove the key Bluebox on my Mac").waitFor({ state: "detached" });
  await ask("This key does not work.");
  say("program: ann's own Bluebox signed in with a code, thought with the hosted model, was charged for thinking, and was refused when its key was removed");
  await owner.open("/desk");
  await owner.press("Close thinking");
  await owner.button("Open thinking").waitFor();
  say("owner: closed thinking again");
}

if (pictures !== undefined) fs.mkdirSync(pictures, { recursive: true });
const troubles: string[] = [];
const browser = await chromium.launch();
try {
  const town = await openTown();
  const outside = await openOutside(town);
  try {
    await walk(town, browser, troubles);
  } catch (cause) {
    troubles.push(cause instanceof Error ? cause.message : String(cause));
    for (const [index, page] of browser.contexts().flatMap((context) => context.pages()).entries()) {
      troubles.push(`page ${String(index)} ${page.url()}: ${(await page.locator("body").innerText()).slice(0, 1_500)}`);
    }
  } finally {
    await outside.close();
    await town.close();
  }
} finally {
  await browser.close();
}
if (troubles.length > 0) {
  process.stderr.write(`${troubles.join("\n\n")}\n`);
  process.exitCode = 1;
} else {
  say("The whole path works.");
}
