const STRIPE_ANSWER_MS = 10_000;

export async function sendToStripe(question: {
  readonly url: string;
  readonly method: "GET" | "POST" | "DELETE";
  readonly headers: Readonly<Record<string, string>>;
  readonly form?: string;
}): Promise<{ readonly status: number; readonly body: unknown }> {
  const response = await fetch(question.url, {
    method: question.method,
    headers: {
      ...question.headers,
      ...(question.form === undefined ? {} : { "content-type": "application/x-www-form-urlencoded" }),
    },
    redirect: "manual",
    signal: AbortSignal.timeout(STRIPE_ANSWER_MS),
    ...(question.form === undefined ? {} : { body: question.form }),
  });
  return { status: response.status, body: await response.json() };
}

export async function anyHmacMatches(
  secret: string,
  signed: Uint8Array<ArrayBuffer>,
  signatures: readonly string[],
): Promise<boolean> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const answers = await Promise.all(
    signatures.map((signature) =>
      crypto.subtle.verify("HMAC", key, Uint8Array.from(Buffer.from(signature, "hex")), signed),
    ),
  );
  return answers.includes(true);
}

const DAY = new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: "UTC" });

/** @throws {never} */
export function dayWords(seconds: number): string {
  return DAY.format(seconds * 1000);
}

/** @throws {never} */
export function monthOf(seconds: number): number {
  const day = new Date(seconds * 1000);
  return day.getUTCFullYear() * 12 + day.getUTCMonth();
}

/** @throws {never} */
export function moneyWords(amount: number, currency: string): string {
  const words = new Intl.NumberFormat("en-US", { style: "currency", currency });
  return words.format(amount / 10 ** (words.resolvedOptions().maximumFractionDigits ?? 2));
}

/** @throws {never} */
export function pathPart(value: string): string {
  return encodeURIComponent(value.toWellFormed());
}
