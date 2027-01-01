import {
  CLOUD_CALL_OPENING,
  CLOUD_ITEMS,
  CLOUD_LIMITS,
  CLOUD_METERS,
  CLOUD_OWN_VOICE,
  CLOUD_REFUSALS,
  CLOUD_VOICES,
  CLOUD_VOICE_CONSENT,
  CLOUD_VOICE_SCRIPT,
  Links,
  Plans,
  base64Encode,
  type AccountView,
  type AskView,
  type CallsView,
  type CloudCalls,
  type DemoAnswerView,
  type DemoView,
  type DeskView,
  type LinkView,
  type OfferView,
  type ProjectView,
  type RefusalCode,
  type WalletView,
} from "@bluebox/core";

type Writable<T> = { -readonly [K in keyof T]: T[K] };
type Answer<K extends keyof CloudCalls> = CloudCalls[K]["gives"] | { readonly refused: RefusalCode; readonly why?: string };
type Handlers = {
  readonly [K in keyof CloudCalls]: (asks: CloudCalls[K]["asks"], params: Readonly<Record<string, string>>) => Answer<K>;
};

export const RIGHT_CODE = "ABCD-2345";
export const ROBOT_SITE_KEY = "1x00000000000000000000AA";
const CLOUDFLARE_TEST_ANSWER = "XXXX.DUMMY.TOKEN.XXXX";
export const SUPPORT = "help@example.com";
export const OWNER = "owner@example.com";
export const NEW_KEY = "shown-once-9f27";
const NOW = 1_798_000_000;
const DAY = 86_400;

function refuse(refused: RefusalCode, why?: string): { readonly refused: RefusalCode; readonly why?: string } {
  return why === undefined ? { refused } : { refused, why };
}

const TRIAL_TURN_SECONDS = 40;
const QUIET_SAMPLES = 1_600;

function quietSound(): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(44 + QUIET_SAMPLES * 2);
  const view = new DataView(bytes.buffer);
  bytes.set(new TextEncoder().encode("RIFF"), 0);
  view.setUint32(4, bytes.byteLength - 8, true);
  bytes.set(new TextEncoder().encode("WAVEfmt "), 8);
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 8_000, true);
  view.setUint32(28, 16_000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  bytes.set(new TextEncoder().encode("data"), 36);
  view.setUint32(40, QUIET_SAMPLES * 2, true);
  return bytes;
}

export const QUIET_SOUND = quietSound();

export class StandIn {
  readonly seen: string[] = [];
  signedIn: AccountView | null = null;
  signupsOpen = true;
  robotAnswers: string[] = [];
  wallet: WalletView = {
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
  desk: Writable<DeskView> = {
    stopped: false,
    signupsOpen: true,
    linksOpen: true,
    speakingOpen: true,
    listeningOpen: false,
    callsOpen: true,
    thinkingOpen: false,
    dayTotal: 1_230_000,
    dayLimit: 50_000_000,
    accounts: 1,
    paidIn: 0,
    takenOut: 0,
    used: 0,
    held: [],
    testPayments: false,
    robotCheckReady: true,
    missing: [],
    supportEmail: SUPPORT,
    attention: [],
  };
  calls: CallsView = { open: true, freeSeconds: 900, paidSeconds: 0, voiceCopy: null, voices: [...CLOUD_VOICES], calls: [] };
  ask: AskView = {
    id: "ask_1",
    agentName: "Travel helper",
    returnsTo: "https://agent.example/done",
    linkId: "lnk_1",
    linkName: "Desk Mac",
    permissions: ["VoiceRead", "VoiceSpeak", "CallPrepare"],
  };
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
    const { linksOpen, speakingOpen, listeningOpen, thinkingOpen, stopped, dayLimit, supportEmail } = this.desk;
    return {
      signupsOpen: this.signupsOpen,
      robotCheck: this.desk.robotCheckReady ? ROBOT_SITE_KEY : null,
      stopped,
      dayLimit,
      supportEmail,
      items: CLOUD_ITEMS.map((item) => ({
        item,
        priceCents: Plans.priceCents(item),
        creditMicros: Plans.creditMicros(item),
        links: Plans.linksIncluded(item),
        monthly: Plans.isMonthly(item),
        offered: Plans.isOffered(item, true, linksOpen, speakingOpen || listeningOpen || thinkingOpen),
      })),
      prices: CLOUD_METERS.map((meter) => ({
        meter,
        unitPriceMicros: Plans.unitPriceMicros(meter),
        open: meter === "SpokenLetters" ? speakingOpen : meter === "HeardSeconds" ? listeningOpen : this.desk.callsOpen,
      })),
    };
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
      projects: [{ id: "prj_1", name: "My first project", keys: [], keyCodeEndsAt: null, links: [] }],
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

  #codes = 0;
  #keyCodes = 0;
  #keyCode: { readonly code: string; readonly projectId: string; readonly name: string } | undefined;

  readonly #handlers: Handlers = {
    "GET /api/cloud/offer": () => this.offer(),
    "POST /api/cloud/codes": ({ email, robotCheck }) => {
      if (this.desk.robotCheckReady && (robotCheck === "" || this.robotAnswers.includes(robotCheck))) return refuse("ROBOT_CHECK");
      if (robotCheck !== CLOUDFLARE_TEST_ANSWER) this.robotAnswers.push(robotCheck);
      this.#email = email;
      this.#codes += 1;
      return { codeId: `code_${String(this.#codes)}` };
    },
    "POST /api/cloud/sessions": ({ code }) =>
      code.toUpperCase().replace(/\s/g, "") === RIGHT_CODE ? this.enter(this.#email) : refuse("NOT_ALLOWED"),
    "POST /api/cloud/passkeys/challenge": () => ({ challenge: "c3RhbmQtaW4tY2hhbGxlbmdl", rpId: new URL(this.origin).hostname }),
    "POST /api/cloud/passkeys/sign-in": ({ id }) => {
      const known = this.#passkeyOwner;
      return known?.passkeys.some((passkey) => passkey.id === id) ? (this.signedIn = known) : refuse("NOT_ALLOWED");
    },
    "POST /api/cloud/links/claim": () => refuse("NOT_FOUND"),
    "POST /api/cloud/keys/claim": ({ code }) => {
      const waiting = this.#keyCode;
      if (this.signedIn === null || waiting?.code !== code) return refuse("NOT_ALLOWED");
      this.#keyCode = undefined;
      this.#change((project) =>
        project.id === waiting.projectId
          ? {
              ...project,
              keyCodeEndsAt: null,
              keys: [...project.keys, { id: this.#id("key"), name: waiting.name, lastFour: NEW_KEY.slice(-4), createdAt: NOW, usedAt: null }],
            }
          : project,
      );
      return { key: NEW_KEY };
    },
    "GET /api/cloud/account": () => this.#person(),
    "DELETE /api/cloud/account": () => {
      this.signedIn = null;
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
      this.signedIn = { ...person, projects: [...person.projects, { id: this.#id("prj"), name, keys: [], keyCodeEndsAt: null, links: [] }] };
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
    "POST /api/cloud/keys/code": ({ projectId = "", name = "" }) => {
      if (!this.#person().mayAddKeys) return refuse("SIGN_IN_AGAIN");
      this.#keyCodes += 1;
      const code = `PROGR-AM23${String(this.#keyCodes)}`;
      this.#keyCode = { code, projectId, name };
      const expiresAt = NOW + CLOUD_LIMITS.connectCodeSeconds + this.#keyCodes;
      return {
        code,
        expiresAt,
        account: this.#change((project) => ({ ...project, keyCodeEndsAt: project.id === projectId ? expiresAt : null })),
      };
    },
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
    "GET /api/cloud/calls": () => this.calls,
    "POST /api/cloud/calls": ({ to, task, voice }) => {
      const number = `+1${to.replace(/\D/g, "").replace(/^1/, "")}`;
      if (!this.calls.open) return refuse("NOT_OPEN");
      if (!/^\+1[2-9]\d{9}$/.test(number)) return refuse("NUMBER_REFUSED");
      if (this.calls.calls.some(({ status }) => status === "ringing")) return refuse("CALL_RUNNING");
      if (this.calls.freeSeconds < 60) return refuse("NO_CALL_TIME");
      const call = { id: this.#id("call"), number, task, voice, status: "ringing", seconds: 0, freeSeconds: 0, charged: 0, result: "", createdAt: NOW, recorded: false, turns: [] } as const;
      this.calls = { ...this.calls, calls: [call, ...this.calls.calls] };
      return this.calls;
    },
    "POST /api/cloud/calls/:id/end": (_, { id }) => this.endCall(id, 0, "You ended the call."),
    "DELETE /api/cloud/voice": () => {
      this.calls = { ...this.calls, voiceCopy: null, voices: [...CLOUD_VOICES] };
      return this.calls;
    },
    "GET /api/cloud/desk": () => this.desk,
    "POST /api/cloud/desk/switch": ({ name, on }) => {
      const parts = this.desk.missing.find((door) => door.name === name)?.parts ?? [];
      if (on && !Plans.worksNow(on, parts.length)) return refuse("NOT_OPEN", `This cannot work yet. Missing: ${parts.join(", ")}.`);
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

  endCall(id: string, seconds: number, result: string): CallsView {
    this.calls = {
      ...this.calls,
      freeSeconds: this.calls.freeSeconds - seconds,
      calls: this.calls.calls.map((call) =>
        call.id === id
          ? {
              ...call,
              status: "done",
              seconds,
              freeSeconds: seconds,
              result,
              recorded: seconds > 0,
              turns: seconds === 0 ? [] : [{ who: "bluebox", words: `${CLOUD_CALL_OPENING} Do you have it in stock?` }, { who: "them", words: "Yes, we have it." }],
            }
          : call,
      ),
    };
    return this.calls;
  }

  micHears = CLOUD_VOICE_SCRIPT;
  copySays = "This is a stand-in. The real service answers in a copy of your voice.";
  demoSecondsLeft = 0;

  #demo(pathname: string): Response {
    const refuse = (code: "NO_CONSENT" | "DEMO_OVER") => Response.json({ error: code, message: CLOUD_REFUSALS[code].message }, { status: CLOUD_REFUSALS[code].status });
    if (pathname === "/api/cloud/demo") {
      if (!Plans.mayStartDemo(this.micHears.includes(CLOUD_VOICE_CONSENT), 0, 0)) return refuse("NO_CONSENT");
      this.demoSecondsLeft = Plans.demoSeconds;
      const made: DemoView = { id: "demo_1", secondsLeft: this.demoSecondsLeft };
      return Response.json(made);
    }
    if (this.demoSecondsLeft <= 0) return refuse("DEMO_OVER");
    this.demoSecondsLeft -= TRIAL_TURN_SECONDS;
    const answer: DemoAnswerView = { heard: this.micHears, said: this.copySays, sound: base64Encode(QUIET_SOUND), secondsLeft: this.demoSecondsLeft };
    return Response.json(answer);
  }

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
    if (request.method === "POST" && pathname.startsWith("/api/cloud/demo")) {
      return request.headers.get("x-bluebox") === "1" ? this.#demo(pathname) : Response.json({ error: "NOT_ALLOWED", message: CLOUD_REFUSALS.NOT_ALLOWED.message }, { status: 403 });
    }
    const heard = /^\/api\/cloud\/calls\/([^/]+)\/recording$/.exec(pathname)?.[1];
    if (request.method === "GET" && heard !== undefined) {
      const mine = this.signedIn !== null && this.calls.calls.some(({ id, recorded }) => id === heard && recorded);
      return mine ? new Response(QUIET_SOUND, { headers: { "content-type": "audio/wav" } }) : Response.json({ error: "NOT_FOUND", message: CLOUD_REFUSALS.NOT_FOUND.message }, { status: 404 });
    }
    if (request.method === "POST" && pathname === "/api/cloud/voice") {
      const clip = (await request.formData()).get("file");
      const said = clip instanceof File ? await clip.text() : "";
      if (!said.includes(CLOUD_VOICE_CONSENT)) {
        return Response.json({ error: "NO_CONSENT", message: CLOUD_REFUSALS.NO_CONSENT.message }, { status: 400 });
      }
      this.calls = { ...this.calls, voiceCopy: { createdAt: NOW }, voices: [CLOUD_OWN_VOICE, ...CLOUD_VOICES] };
      return Response.json(this.calls);
    }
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
        const { refused: code, why } = reply as { readonly refused: RefusalCode; readonly why?: string };
        const { status, message } = CLOUD_REFUSALS[code];
        return Response.json({ error: code, message: why ?? message }, { status });
      }
      return Response.json(reply);
    }
    return Response.json({ error: "NOT_FOUND", message: CLOUD_REFUSALS.NOT_FOUND.message }, { status: 404 });
  }
}
