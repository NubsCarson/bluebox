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
  readonly codeFor: (email: string, sentBefore?: number) => Promise<string>;
}

export async function startMail(port = 0): Promise<FakeMail> {
  const letters: Letter[] = [];
  let refusing = false;
  const server = await standIn(({ body }) => {
    if (refusing) return { status: 500 };
    letters.push(JSON.parse(body.toString("utf8")) as Letter);
    return {};
  }, port);
  return {
    ...server,
    letters,
    refuse: (next) => {
      refusing = next;
    },
    codeFor: async (email, sentBefore = 0) => {
      for (let look = 0; look < 250; look += 1) {
        const letter = letters.slice(sentBefore).findLast((each) => each.to === email);
        const code = /Your code is ([A-Z2-9]{4}-[A-Z2-9]{4})\./.exec(letter?.text ?? "")?.[1];
        if (code !== undefined) return code;
        await Effect.runPromise(Effect.sleep("20 millis"));
      }
      throw new Error(`No code was sent to ${email}`);
    },
  };
}
