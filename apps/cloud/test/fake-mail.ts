import { Effect } from "effect";
import { standIn, type StandIn } from "./stand-in.ts";

export interface Letter {
  readonly from: string;
  readonly to: string;
  readonly subject: string;
  readonly text: string;
}

export interface FakeMail extends StandIn {
  readonly letters: readonly Letter[];
  readonly refuse: (refusing: boolean) => void;
  readonly refuseAddress: (ending: string) => void;
  readonly codeFor: (email: string, seen?: number) => Promise<string>;
}

export async function startMail(port = 0): Promise<FakeMail> {
  const letters: Letter[] = [];
  const readUntil = new Map<string, number>();
  let refusing = false;
  let notTo = "nobody";
  const server = await standIn(({ body }) => {
    if (refusing) return { status: 500 };
    const letter = JSON.parse(body.toString("utf8")) as Letter;
    if (letter.to.endsWith(notTo)) return { status: 422 };
    letters.push(letter);
    return {};
  }, port);
  return {
    ...server,
    letters,
    refuse: (next) => {
      refusing = next;
    },
    refuseAddress: (ending) => {
      notTo = ending;
    },
    codeFor: async (email, seen = 0) => {
      for (let look = 0; look < 250; look += 1) {
        const theirs = letters.filter((each) => each.to === email);
        const codes = theirs.map(({ text }) => /Your code is ([A-Z2-9]{4}-[A-Z2-9]{4})\./.exec(text)?.[1]);
        const at = codes.findLastIndex((code) => code !== undefined);
        const code = codes[at];
        if (code !== undefined && at >= Math.max(seen, readUntil.get(email) ?? 0)) {
          readUntil.set(email, at + 1);
          return code;
        }
        await Effect.runPromise(Effect.sleep("20 millis"));
      }
      throw new Error(`No code was sent to ${email}`);
    },
  };
}
