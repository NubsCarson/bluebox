import { AGENT_LINE, AGENT_NEEDS, AGENT_SAYS, IS_OPEN } from "./today.ts";

export type Kind = "room" | "phone" | "paper";

export const FIRST_CALL = ["First call free, then $9.99 a month."] as const;
const FIRST = FIRST_CALL.join(" ");
const FOR_AN_AGENT = IS_OPEN ? [AGENT_SAYS, AGENT_LINE, AGENT_NEEDS] : [];
export const NO_CARD = "";

export interface PageInfo {
  readonly path: string;
  readonly kind: Kind;
  readonly key: string;
  readonly title: string;
  readonly about: string;
  readonly words?: readonly [string, ...string[]];
}

const PAPERS: PageInfo = { path: "/blog", kind: "paper", key: "5", title: "Things to read on hold. Bluebox", about: "Honest advice about phone calls nobody wants to make." };
export const PAGES: readonly PageInfo[] = [
  { path: "/", kind: "room", key: "9", title: "Bluebox: AI that makes your phone calls for you", about: `Tell Bluebox what you need. It calls, talks in your voice, and tells you what they said. ${FIRST} ${IS_OPEN ? "" : "Not open yet."}`.trim() },
  { path: "/call", kind: "room", key: "1", title: "Hear a call: an AI phones the gym, the plumber and Kyle", about: "Slide to call and listen. Three example calls by our AI: the gym, the plumber, and Kyle. All made up, nobody was called." },
  { path: "/dave", kind: "room", key: "3", title: "Dave made his own phone calls. A short, sad film", about: "Dave wanted to cancel the gym. He has been on hold since 1997. The story of a man, a phone and a lot of pan flute. Don't be Dave." },
  PAPERS,
  {
    path: "/prices", kind: "phone", key: "2", title: "Bluebox prices: what one phone call costs",
    about: `${FIRST} A call minute is about 7 cents, ten minutes are about 70. ${IS_OPEN ? "One plan for Mac + iPhone or Cloud Phone." : "Bluebox is not open yet."}`,
    words: [FIRST, "On Mac + iPhone: your first call is free (at most 3 minutes, hold music counts, ready voice, no card). After that a plan pays.", "A call costs about 7 cents a minute, and it comes out of the $9.99. That is about 140 minutes of calls.", "There is one plan, and everything is in it: all ready voices, and one copy of your own. Used it up? You can add $10, $25 or $100. What you do not use never expires.", `${IS_OPEN ? "Without a Mac, Cloud Phone works from any device or agent (US only, 1 call at a time, $9.99/mo plan + dedicated US number, no free cloud call)." : "Nothing is for sale yet."}`],
  },
  {
    path: "/how", kind: "phone", key: "6", title: "How Bluebox works: who, what, go",
    about: "Write who to call. Write what you want. Press Go. Your iPhone calls from your own number, and you read the answer. There is no fourth step.",
    words: ["Who. What. Go.", "Who? The number to call.", "What? A mission, in one sentence.", "Go. That is the only yes it needs. It calls from your own number and says for whom it calls. If they ask, it says it's an AI. You read along, you can hang up, and you get the answer.", ...FOR_AN_AGENT],
  },
  {
    path: "/truth", kind: "phone", key: "*", title: "The truth about Bluebox: what it is and what it can't do",
    about: "It is an AI. If they ask, it says it's an AI. Calls over your Mac + iPhone or Cloud Phone from any device (US only, 1 call at a time).",
    words: ["The truth. All of it.", "It is an AI. If they ask, it says it's an AI.", "With an iPhone and a Mac with an Apple chip, it calls from your own number (first call free). Without a Mac, Cloud Phone works from any device or agent via app.blueboxphone.com/phone or Remote MCP ($9.99/mo plan + dedicated US number, US only, 1 call at a time, no free cloud call).", "It speaks in one of five ready voices, or in a copy of your own.", "Waiting on hold, pressing a key in a phone menu and leaving a message on a voicemail worked in real calls to our own test line. We have not tried them anywhere else yet.", "It can pick up for you when you switch that on. We have only tried that with our own test line.", "Only want to know if a shop is open? Gemini does that for free.", IS_OPEN ? "It is open. It starts in the US." : "It is not open yet. It starts in the US."],
  },
  {
    path: "/kyle", kind: "phone", key: "4", title: "Talk to Kyle. Or to his manager. Bluebox", about: "You asked the gym for the manager. The manager is Kyle, too. Next time, send us.",
    words: ["Talk to Kyle.", "Kyle works at the gym. You want to cancel, so you ask for the manager. The manager is Kyle.", "Next time, send us."],
  },
  {
    path: "/help", kind: "phone", key: "0", title: "A human. Bluebox", about: `There is one. They are asleep. ${IS_OPEN ? "Is something broken? Leave a note." : "Nothing is open yet, so nothing is broken yet."}`,
    words: ["A human? There is one.", `They are asleep. ${IS_OPEN ? "Is something broken? Leave a note." : "Nothing is open yet, so nothing is broken yet."}`, "Tell us on GitHub: github.com/NubsCarson/bluebox/issues. Everybody can read it."],
  },
  {
    path: "/get", kind: "phone", key: "#", title: "Get Bluebox: what it costs",
    about: `${IS_OPEN ? "Call with your Mac + iPhone, or from any device with Cloud Phone and Remote MCP." : "Not open yet. Leave your email and we will write once."} ${FIRST}`,
    words: ["Get Bluebox.", "With an iPhone and a Mac with an Apple chip: calls from your own number, first call free.", "Without a Mac (Cloud Phone): call from any device at https://app.blueboxphone.com/phone, via Remote MCP (https://app.blueboxphone.com/mcp for Claude, https://app.blueboxphone.com/mcp/openai for ChatGPT), or bluebox call live --cloud. US only, 1 call at a time, $9.99/mo plan + dedicated US number (no free cloud call).", ...FOR_AN_AGENT, FIRST],
  },
];
const LOST: PageInfo = { path: "", kind: "phone", key: "", title: "Wrong number. Bluebox", about: "The page you have dialed is not in service.", words: ["Wrong number.", "The page you have dialed is not in service. Please hang up and try again."] };

export const pageOf = (path: string): PageInfo => {
  const known = PAGES.find((page) => page.path === path);
  if (known) return known;
  return /^\/(blog|for)\//.test(path) ? { ...PAPERS, path } : { ...LOST, path };
};
export const pageOfKey = (key: string) => PAGES.find((page) => page.key === key);

export interface Key {
  readonly key: string;
  readonly name: string;
}
export const KEYS: readonly Key[] = [
  { key: "1", name: "Hear a call" },
  { key: "2", name: "Prices" },
  { key: "3", name: "Hold music" },
  { key: "4", name: "Talk to Kyle" },
  { key: "5", name: "Things to read" },
  { key: "6", name: "How it works" },
  { key: "7", name: "Complaints" },
  { key: "8", name: "Wait time" },
  { key: "9", name: "Start over" },
  { key: "*", name: "The truth" },
  { key: "0", name: "A human" },
  { key: "#", name: IS_OPEN ? "Get Bluebox" : "Get in line" },
];

const OF_THE_APP = new Set(["account", "approve", "billing", "calls", "console", "create", "desk", "developers", "keys", "line", "mac", "plans", "privacy", "run", "set-up", "sign-in", "terms", "voice"]);
export const isOfTheApp = (path: string) => OF_THE_APP.has(path.split("/")[1] ?? "");

export const roomOf = (page: PageInfo) => (page.kind === "paper" ? "/blog" : page.path);
