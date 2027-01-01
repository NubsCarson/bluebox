import {
  CLOUD_ITEMS,
  CLOUD_LIMITS,
  CLOUD_METERS,
  CLOUD_REFUSALS,
  Links,
  MAC_PROOF,
  Plans,
  type AccountView,
  type AskView,
  type CloudCalls,
  type DeskView,
  type LinkView,
  type OfferView,
  type ProjectView,
  type RefusalCode,
  type VoiceCheckWhy,
  type VoiceView,
  type VoicesView,
  type WalletView,
} from "@bluebox/core";

type Writable<T> = { -readonly [K in keyof T]: T[K] };
type Answer<K extends keyof CloudCalls> = CloudCalls[K]["gives"] | { readonly refused: RefusalCode; readonly why?: string };
type Handlers = {
  readonly [K in keyof CloudCalls]: (asks: CloudCalls[K]["asks"], params: Readonly<Record<string, string>>) => Answer<K>;
};

export const RIGHT_CODE = "ABCD-2345";
export const SUPPORT = "help@example.com";
export const OWNER = "owner@example.com";
export const NEW_KEY = "shown-once-9f27";
const SOUND_RATE = 24_000;
const NOW = 1_798_000_000;
const DAY = 86_400;

function refuse(refused: RefusalCode, why?: string): Refused {
  return why === undefined ? { refused } : { refused, why };
}

const NEW_WALLET: WalletView = {
  left: 0,
  held: 0,
  usedToday: 0,
  dayLimit: 25_000_000,
  dayLimitToday: 10_000_000,
  stopped: false,
  frozen: false,
  disputed: false,
  plan: { item: null, paidUntil: 0, ending: false, open: false },
  lines: [],
};

type Refused = { readonly refused: RefusalCode; readonly why?: string; readonly check?: VoiceCheckWhy };

function refusal({ refused, why, check }: Refused): Response {
  const { status, message } = CLOUD_REFUSALS[refused];
  return Response.json({ error: refused, message: why ?? message, ...(check === undefined ? {} : { why: check }) }, { status });
}

function hum(seconds: number): Uint8Array<ArrayBuffer> {
  const samples = new Int16Array(Math.round(seconds * SOUND_RATE));
  for (let index = 0; index < samples.length; index += 1) {
    const at = index / SOUND_RATE;
    const word = Math.sin(Math.PI * ((at * 2.5) % 1)) ** 2;
    const pitch = 140 + 30 * Math.sin(at * 3);
    samples[index] = Math.round(5_000 * word * (Math.sin(2 * Math.PI * pitch * at) + 0.4 * Math.sin(4 * Math.PI * pitch * at)));
  }
  return new Uint8Array(samples.buffer);
}

function wav(sound: Uint8Array<ArrayBuffer>): Blob {
  const head = new DataView(new ArrayBuffer(44));
  const write = (at: number, words: string) => {
    for (const [index, letter] of Array.from(words).entries()) head.setUint8(at + index, letter.charCodeAt(0));
  };
  write(0, "RIFF");
  head.setUint32(4, 36 + sound.length, true);
  write(8, "WAVEfmt ");
  head.setUint32(16, 16, true);
  head.setUint16(20, 1, true);
  head.setUint16(22, 1, true);
  head.setUint32(24, SOUND_RATE, true);
  head.setUint32(28, SOUND_RATE * 2, true);
  head.setUint16(32, 2, true);
  head.setUint16(34, 16, true);
  write(36, "data");
  head.setUint32(40, sound.length, true);
  return new Blob([head.buffer, sound], { type: "audio/wav" });
}

export function testRecording(seconds: number): File {
  return new File([wav(hum(seconds))], "me.wav", { type: "audio/wav" });
}

export class StandIn {
  readonly seen: string[] = [];
  signedIn: AccountView | null = null;
  signupsOpen = true;
  wallet: WalletView = NEW_WALLET;
  desk: Writable<DeskView> = {
    stopped: false,
    signupsOpen: true,
    linksOpen: true,
    speakingOpen: true,
    listeningOpen: false,
    dayTotal: 1_230_000,
    dayLimit: 200_000_000,
    accounts: 1,
    paidIn: 0,
    takenOut: 0,
    used: 0,
    held: [],
    testPayments: false,
    supportEmail: SUPPORT,
    attention: [],
    health: {
      awake: true,
      lookedAt: NOW,
      backupAt: NOW,
      parts: [
        { name: "Voice", worked: 1_204, failed: 3 },
        { name: "Ears", worked: 610, failed: 0 },
        { name: "Brain", worked: 598, failed: 0 },
        { name: "Buying", worked: 0, failed: 0 },
      ],
      missing: [],
    },
  };
  ask: AskView = {
    id: "ask_1",
    agentName: "Travel helper",
    returnsTo: "https://agent.example/done",
    linkId: "lnk_1",
    linkName: "Desk Mac",
    permissions: ["VoiceRead", "VoiceSpeak", "CallPrepare"],
  };
  voices: readonly VoiceView[] = [];
  copies: { readonly name: string; readonly sentenceId: string; readonly agree: string; readonly file: ArrayBuffer }[] = [];
  spoken: { readonly text: string; readonly voiceId: string }[] = [];
  nextCopy: Refused | null = null;
  nextSound: Refused | "breaks" | null = null;
  sentenceRefused: Refused | null = null;
  #sentences = new Set<string>();
  #count = 0;
  #email = "";
  #paid = new Map<string, Plans.Item>();
  #arrived = new Set<string>();

  constructor(readonly origin: string) {}

  #id(kind: string): string {
    this.#count += 1;
    return `${kind}_${String(this.#count)}`;
  }

  offer(): OfferView {
    const { linksOpen, speakingOpen, listeningOpen, stopped, dayLimit, supportEmail } = this.desk;
    return {
      signupsOpen: this.signupsOpen,
      stopped,
      dayLimit,
      supportEmail,
      items: CLOUD_ITEMS.map((item) => ({
        item,
        priceCents: Plans.priceCents(item),
        creditMicros: Plans.creditMicros(item),
        links: Plans.linksIncluded(item),
        monthly: Plans.isMonthly(item),
        offered: Plans.isOffered(item, true, linksOpen, speakingOpen),
      })),
      prices: CLOUD_METERS.map((meter) => ({
        meter,
        unitPriceMicros: Plans.unitPriceMicros(meter),
        open: meter === "HeardSeconds" ? listeningOpen : speakingOpen,
      })),
    };
  }

  viewVoices(): VoicesView {
    const { plan, left } = this.wallet;
    const included = plan.open && plan.item !== null ? Plans.voicesIncluded(plan.item) : 0;
    const allowed = Math.max(1, included);
    const { speakingOpen, stopped } = this.desk;
    const works = speakingOpen && !stopped;
    return { voices: this.voices, allowed, mayAdd: works && this.voices.length < allowed, maySpeak: works && included > 0 && left > 0 };
  }

  addVoice(name = "My voice"): VoiceView {
    const voice = { id: `voi_${crypto.randomUUID()}`, name, createdAt: NOW };
    this.voices = [voice, ...this.voices];
    return voice;
  }

  async #copy(request: Request): Promise<Refused | Response> {
    const form = await request.formData();
    const file = form.get("file");
    const field = (name: string) => {
      const value = form.get(name);
      return typeof value === "string" ? value : "";
    };
    if (!(file instanceof Blob) || field("agree") !== "yes") return refuse("BAD_REQUEST");
    this.copies.push({ name: field("name"), sentenceId: field("sentenceId"), agree: field("agree"), file: await file.arrayBuffer() });
    const { nextCopy } = this;
    this.nextCopy = null;
    if (nextCopy !== null) return nextCopy;
    if (!this.#sentences.has(field("sentenceId"))) return refuse("NOT_FOUND", "This sentence cannot be used any more. Ask for a new one and record again.");
    if (!this.viewVoices().mayAdd) return refuse("NO_PLAN", "One voice fits before you have a plan. Remove it first, or pick a plan with more voices.");
    this.#sentences.delete(field("sentenceId"));
    this.addVoice(field("name"));
    return Response.json(this.viewVoices());
  }

  async #speak(request: Request): Promise<Refused | Response> {
    const asks = (await request.json()) as { readonly text: string; readonly voiceId: string };
    const { nextSound } = this;
    this.nextSound = null;
    if (nextSound !== null && nextSound !== "breaks") return nextSound;
    if (!this.viewVoices().maySpeak) return refuse(this.wallet.plan.open ? "NO_MONEY" : "NO_PLAN");
    if (!this.voices.some(({ id }) => id === asks.voiceId)) return refuse("NOT_FOUND");
    this.spoken.push(asks);
    const letters = Array.from(asks.text).length;
    const amount = Plans.chargeMicros("SpokenLetters", letters);
    if (nextSound === null) {
      const line = { at: NOW, kind: "finish" as const, meter: "SpokenLetters" as const, units: letters, amount, projectId: null };
      this.wallet = { ...this.wallet, left: this.wallet.left - amount, usedToday: this.wallet.usedToday + amount, lines: [line, ...this.wallet.lines] };
    }
    const sound = hum(Math.min(20, Math.max(0.8, letters / 16)));
    let at = 0;
    const body = new ReadableStream<Uint8Array>({
      pull: (to) => {
        if (at > 0 && nextSound === "breaks") to.error(new Error("broke off"));
        else if (at >= sound.length) to.close();
        else to.enqueue(sound.slice(at, (at += 9_601)));
      },
    });
    return new Response(body, { headers: { "content-type": "audio/pcm", "x-sample-rate": String(SOUND_RATE) } });
  }

  async #sound(request: Request, pathname: string): Promise<Refused | Response | undefined> {
    if (request.method !== "POST") return undefined;
    const [, preview] = /^\/api\/cloud\/voices\/([^/]+)\/preview$/.exec(pathname) ?? [];
    if (pathname !== "/api/cloud/voices" && pathname !== "/api/cloud/speak" && preview === undefined) return undefined;
    if (this.signedIn === null) return refuse("SIGN_IN");
    if (request.headers.get("x-bluebox") !== "1") return refuse("NOT_ALLOWED");
    if (pathname === "/api/cloud/voices") return await this.#copy(request);
    if (pathname === "/api/cloud/speak") return await this.#speak(request);
    return this.voices.some(({ id }) => id === preview) ? new Response(wav(hum(3)), { headers: { "content-type": "audio/wav" } }) : refuse("NOT_FOUND");
  }

  #person(): AccountView {
    if (this.signedIn === null) throw new Error("Nobody is signed in to the stand-in");
    return this.signedIn;
  }

  #change(change: (project: ProjectView) => ProjectView): AccountView {
    const person = this.#person();
    this.signedIn = { ...person, projects: person.projects.map(change) };
    return this.signedIn;
  }

  #changeLink(id: string, change: (link: LinkView) => LinkView): AccountView {
    return this.#change((project) => ({ ...project, links: project.links.map((link) => (link.id === id ? change(link) : link)) }));
  }

  enter(email: string): AccountView {
    this.signedIn = {
      id: "acc_1",
      email,
      owner: email === OWNER,
      mayAddKeys: true,
      passkeys: [],
      projects: [{ id: "prj_1", name: "My first project", keys: [], links: [] }],
    };
    return this.signedIn;
  }

  connectComputer(): void {
    this.#change((project) => ({
      ...project,
      links: project.links.map((link) => ({
        ...link,
        claimed: true,
        codeWaiting: false,
        status: "LinkOnline",
        requestsThisMonth: 1_204,
        minutesThisMonth: 37,
      })),
    }));
  }

  pay(session: string): void {
    const item = this.#paid.get(session);
    if (item === undefined || this.#arrived.has(session)) return;
    this.#arrived.add(session);
    const credit = Plans.creditMicros(item);
    this.wallet = {
      ...this.wallet,
      left: this.wallet.left + credit,
      plan: Plans.isMonthly(item) ? { item, paidUntil: NOW + 30 * DAY, ending: false, open: true } : this.wallet.plan,
      lines: [
        ...(credit > 0
          ? [{ at: NOW, kind: "payment" as const, meter: null, units: 0, amount: credit, projectId: null }]
          : []),
        ...this.wallet.lines,
      ],
    };
  }

  readonly #handlers: Handlers = {
    "GET /api/cloud/offer": () => this.offer(),
    "POST /api/cloud/codes": ({ email }) => {
      this.#email = email;
      return { codeId: "code_1" };
    },
    "POST /api/cloud/sessions": ({ code }) =>
      code.toUpperCase().replace(/\s/g, "") === RIGHT_CODE ? this.enter(this.#email) : refuse("NOT_ALLOWED"),
    "POST /api/cloud/passkeys/challenge": () => ({ challenge: "c3RhbmQtaW4tY2hhbGxlbmdl", rpId: new URL(this.origin).hostname }),
    "POST /api/cloud/passkeys/sign-in": ({ id }) => {
      const known = this.#passkeyOwner;
      return known?.passkeys.some((passkey) => passkey.id === id) ? (this.signedIn = known) : refuse("NOT_ALLOWED");
    },
    "POST /api/cloud/links/claim": () => refuse("NOT_FOUND"),
    "POST /api/cloud/keys/claim": () => refuse("NOT_ALLOWED"),
    "POST /api/cloud/keys/code": ({ proof }) => (this.#person().mayAddKeys && MAC_PROOF.test(proof) ? { code: "BLUE2-MAC22", expiresAt: NOW + CLOUD_LIMITS.connectCodeSeconds } : refuse("SIGN_IN_AGAIN")),
    "GET /api/cloud/account": () => this.#person(),
    "DELETE /api/cloud/account": () => {
      this.signedIn = null;
      this.voices = [];
      this.wallet = NEW_WALLET;
      return null;
    },
    "DELETE /api/cloud/sessions": () => {
      this.signedIn = null;
      return null;
    },
    "DELETE /api/cloud/sessions/all": () => {
      this.signedIn = null;
      return null;
    },
    "POST /api/cloud/passkeys": ({ id, name }) => {
      const person = this.#person();
      this.signedIn = { ...person, passkeys: [...person.passkeys, { id, name, createdAt: NOW }] };
      this.#passkeyOwner = this.signedIn;
      return this.signedIn;
    },
    "DELETE /api/cloud/passkeys/:id": (_, { id }) => {
      const person = this.#person();
      this.signedIn = { ...person, passkeys: person.passkeys.filter((passkey) => passkey.id !== id) };
      this.#passkeyOwner = this.signedIn;
      return this.signedIn;
    },
    "POST /api/cloud/projects": ({ name }) => {
      const person = this.#person();
      this.signedIn = { ...person, projects: [...person.projects, { id: this.#id("prj"), name, keys: [], links: [] }] };
      return this.signedIn;
    },
    "POST /api/cloud/projects/:id/keys": ({ name }, { id }) => ({
      key: NEW_KEY,
      account: this.#change((project) =>
        project.id === id
          ? { ...project, keys: [...project.keys, { id: this.#id("key"), name, lastFour: NEW_KEY.slice(-4), createdAt: NOW, usedAt: null }] }
          : project,
      ),
    }),
    "DELETE /api/cloud/keys/:id": (_, { id }) =>
      this.#change((project) => ({ ...project, keys: project.keys.filter((apiKey) => apiKey.id !== id) })),
    "POST /api/cloud/projects/:id/links": ({ name }, { id }) => {
      if (!this.wallet.plan.open) return refuse("NO_PLAN");
      if (this.#person().projects.some(({ links }) => links.length > 0)) {
        return refuse("NO_PLAN", "Your plan has one link, and you are using it. Remove it to make a new one.");
      }
      const linkId = this.#id("lnk");
      return {
        code: "BLUE-2600",
        account: this.#change((project) =>
          project.id === id
            ? {
                ...project,
                links: [
                  ...project.links,
                  {
                    id: linkId,
                    name,
                    address: `${this.origin}/mcp/${linkId}`,
                    status: "LinkOffline",
                    claimed: false,
                    codeWaiting: true,
                    allowed: (["VoiceRead", "VoiceSpeak", "VoiceTranscribe", "CallRehearse"] as const).filter((each) => Links.startsAllowed(each)),
                    agents: [],
                    requestsThisMonth: 0,
                    minutesThisMonth: 0,
                  },
                ],
              }
            : project,
        ),
      };
    },
    "POST /api/cloud/links/:id/code": (_, { id = "" }) => ({
      code: "BLUE-1971",
      account: this.#changeLink(id, (link) => ({ ...link, codeWaiting: true })),
    }),
    "DELETE /api/cloud/links/:id": (_, { id }) =>
      this.#change((project) => ({ ...project, links: project.links.filter((link) => link.id !== id) })),
    "DELETE /api/cloud/links/:id/agents/:agent": (_, { id = "", agent }) =>
      this.#changeLink(id, (link) => ({ ...link, agents: link.agents.filter((each) => each.id !== agent) })),
    "GET /api/cloud/asks/:id": (_, { id }) => (id === this.ask.id ? this.ask : refuse("NOT_FOUND")),
    "POST /api/cloud/asks/:id": ({ allow }) => {
      if (allow) {
        this.#change((project) => ({
          ...project,
          links: project.links.map((link) => ({
            ...link,
            agents: [...link.agents, { id: this.#id("agt"), name: this.ask.agentName, approvedAt: NOW, usedAt: null }],
          })),
        }));
      }
      return { returnTo: `${this.ask.returnsTo}?${allow ? "code=1" : "error=access_denied"}` };
    },
    "GET /api/cloud/voices": () => this.viewVoices(),
    "POST /api/cloud/voices/sentence": () => {
      if (this.sentenceRefused !== null) return this.sentenceRefused;
      const sentenceId = this.#id("sen");
      this.#sentences.add(sentenceId);
      return {
        sentenceId,
        sentence: "My name is my own, this is my voice, and I agree that Bluebox makes a copy of it. My words are apple, river, seven.",
      };
    },
    "DELETE /api/cloud/voices/:id": (_, { id }) => {
      if (!this.voices.some((voice) => voice.id === id)) return refuse("NOT_FOUND");
      this.voices = this.voices.filter((voice) => voice.id !== id);
      return this.viewVoices();
    },
    "GET /api/cloud/wallet": () => this.wallet,
    "POST /api/cloud/wallet/stopped": ({ stopped }) => (this.wallet = { ...this.wallet, stopped }),
    "POST /api/cloud/wallet/day-limit": ({ micros }) =>
      micros > 25_000_000 ? refuse("BAD_REQUEST") : (this.wallet = { ...this.wallet, dayLimit: micros, dayLimitToday: Math.min(micros, 10_000_000) }),
    "POST /api/cloud/checkout": ({ item }) => {
      if (!this.offer().items.some((entry) => entry.item === item && entry.offered)) return refuse("NOT_OPEN");
      const session = this.#id("cs");
      this.#paid.set(session, item);
      return { url: `${this.origin}/stand-in/stripe?session=${session}` };
    },
    "POST /api/cloud/checkout/arrived": ({ session }) => {
      if (!this.#paid.has(session)) return refuse("NOT_FOUND");
      this.pay(session);
      return this.wallet;
    },
    "POST /api/cloud/portal": () => ({ url: `${this.origin}/stand-in/stripe?portal=1` }),
    "GET /api/cloud/desk": () => this.desk,
    "POST /api/cloud/desk/switch": ({ name, on }) => {
      this.desk = { ...this.desk, [name]: on };
      return this.desk;
    },
    "POST /api/cloud/desk/day-limit": ({ micros }) => {
      this.desk = { ...this.desk, dayLimit: micros };
      return this.desk;
    },
    "POST /api/cloud/desk/done": ({ id }) => {
      const attention = this.desk.attention.filter((note) => note.id !== id || !note.doneByHand);
      if (attention.length === this.desk.attention.length) return refuse("NOT_FOUND");
      this.desk = { ...this.desk, attention };
      return this.desk;
    },
    "POST /api/cloud/desk/freeze": ({ email, frozen }) => {
      if (email !== this.signedIn?.email) return refuse("NOT_FOUND", "No account has this email.");
      this.wallet = { ...this.wallet, frozen };
      this.desk = { ...this.desk, held: frozen ? [{ email }] : [] };
      return this.desk;
    },
  };
  #passkeyOwner: AccountView | null = null;

  #allowed(name: string, headers: Headers): RefusalCode | undefined {
    const open = ["offer", "codes", "sessions", "passkeys/challenge", "passkeys/sign-in", "links/claim", "keys/claim"];
    if (open.some((path) => name === `GET /api/cloud/${path}` || name === `POST /api/cloud/${path}`)) return undefined;
    if (this.signedIn === null) return "SIGN_IN";
    if (!name.startsWith("GET ") && headers.get("x-bluebox") !== "1") return "NOT_ALLOWED";
    return name.includes("/desk") && !this.signedIn.owner ? "NOT_FOUND" : undefined;
  }

  async answer(request: Request): Promise<Response | undefined> {
    const { pathname } = new URL(request.url);
    if (!pathname.startsWith("/api/cloud/")) return undefined;
    this.seen.push(`${request.method} ${pathname}`);
    const sound = await this.#sound(request, pathname);
    if (sound !== undefined) return sound instanceof Response ? sound : refusal(sound);
    for (const [name, handler] of Object.entries(this.#handlers)) {
      const [method, pattern = ""] = name.split(" ");
      const wanted = pattern.split("/");
      const given = pathname.split("/");
      if (method !== request.method || wanted.length !== given.length) continue;
      if (!wanted.every((part, index) => part.startsWith(":") || part === given[index])) continue;
      const params = Object.fromEntries(
        wanted.flatMap((part, index) => (part.startsWith(":") ? [[part.slice(1), decodeURIComponent(given[index] ?? "")]] : [])),
      ) as Readonly<Record<string, string>>;
      const refused = this.#allowed(name, request.headers);
      const text = await request.text();
      const reply =
        refused === undefined
          ? (handler as (asks: unknown, params: unknown) => unknown)(text === "" ? null : JSON.parse(text), params)
          : { refused };
      if (typeof reply === "object" && reply !== null && "refused" in reply) {
        return refusal(reply as Refused);
      }
      return Response.json(reply);
    }
    return Response.json({ error: "NOT_FOUND", message: CLOUD_REFUSALS.NOT_FOUND.message }, { status: 404 });
  }
}
