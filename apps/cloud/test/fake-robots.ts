import { standIn, type StandIn } from "./stand-in.ts";

export const ROBOT_KEYS = {
  site: "1x00000000000000000000AA",
  passes: "1x0000000000000000000000000000000AA",
  fails: "2x0000000000000000000000000000000AA",
  spent: "3x0000000000000000000000000000000AA",
} as const;
export const ROBOT_ANSWER = "XXXX.DUMMY.TOKEN.XXXX";
export const OWN_SECRET = "a-secret-of-our-own";

export interface FakeRobots extends StandIn {
  readonly asked: URLSearchParams[];
  readonly breakDown: (broken: boolean) => void;
}

function verdict(codes: readonly string[]): string {
  return JSON.stringify({
    success: codes.length === 0,
    "error-codes": codes,
    ...(codes.length === 0 ? { hostname: "example.com", challenge_ts: new Date().toISOString() } : { messages: [] }),
    metadata: { result_with_testing_key: true },
  });
}

export async function startRobots(port = 0): Promise<FakeRobots> {
  const asked: URLSearchParams[] = [];
  const spent = new Set<string>();
  let broken = false;
  const server = await standIn(({ method, path, body }) => {
    if (broken || method !== "POST" || path !== "/turnstile/v0/siteverify") return { status: 500, body: "<html>" };
    const fields = new URLSearchParams(body.toString("utf8"));
    asked.push(fields);
    const answer = fields.get("response") ?? "";
    if (answer === "") return { body: verdict(["missing-input-response"]) };
    switch (fields.get("secret") ?? "") {
      case ROBOT_KEYS.passes:
        return { body: verdict([]) };
      case ROBOT_KEYS.fails:
        return { body: verdict(["invalid-input-response"]) };
      case ROBOT_KEYS.spent:
        return { body: verdict(["timeout-or-duplicate"]) };
      case OWN_SECRET: {
        const again = spent.has(answer);
        spent.add(answer);
        return { body: verdict(again ? ["timeout-or-duplicate"] : []) };
      }
      default:
        return { body: verdict(["invalid-input-secret"]) };
    }
  }, port);
  return {
    ...server,
    asked,
    breakDown: (next) => {
      broken = next;
    },
  };
}
