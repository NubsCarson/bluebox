import { CLOUD_WORDS_VERSION, type AccountView, type CloudCalls } from "@bluebox/core";
import { KNOWN_COOKIE } from "../src/access/known-browser.vibe";
import { SESSION_COOKIE } from "../src/session.vibe";
import { PUBLIC_URL, type RunningCloud } from "./cloud.ts";
import type { FakeMail } from "./fake-mail.ts";

type Gives<K extends keyof CloudCalls> = CloudCalls[K]["gives"];

export interface Answer<Body> {
  readonly status: number;
  readonly body: Body;
  readonly error: string;
  readonly cookie: string;
}

export class Visitor {
  cookie = "";
  known = "";
  readonly #cloud: RunningCloud;
  readonly #address: string;
  readonly #origin: string;

  constructor(cloud: RunningCloud, address = "203.0.113.1", origin = PUBLIC_URL) {
    this.#cloud = cloud;
    this.#address = address;
    this.#origin = origin;
  }

  async ask<K extends keyof CloudCalls>(
    name: K,
    asks?: CloudCalls[K]["asks"],
    params: Readonly<Record<string, string>> = {},
    headers: Readonly<Record<string, string>> = {},
  ): Promise<Answer<Gives<K>>> {
    const [method = "GET", pattern = ""] = name.split(" ");
    const response = await this.#cloud.fetch(
      pattern.replace(/:([a-z]+)/g, (_, param: string) => params[param] ?? ""),
      {
        method,
        headers: {
          origin: this.#origin,
          "x-bluebox": "1",
          "cf-connecting-ip": this.#address,
          cookie: [this.cookie, this.known].filter((each) => each !== "").join("; "),
          ...headers,
        },
        ...(asks === undefined ? {} : { body: JSON.stringify(asks) }),
      },
    );
    const body = (await response.json()) as Gives<K> & { readonly error?: string };
    const cookies = response.headers.getSetCookie();
    const known = cookies.find((each) => each.startsWith(`${KNOWN_COOKIE}=`));
    if (known !== undefined) this.known = known.includes("Max-Age=0") ? "" : (known.split(";")[0] ?? "");
    return {
      status: response.status,
      body,
      error: (body as { readonly error?: string } | null)?.error ?? "",
      cookie: cookies.find((each) => each.startsWith(`${SESSION_COOKIE}=`)) ?? "",
    };
  }

  async send(
    path: string,
    body: string | Uint8Array,
    headers: Readonly<Record<string, string>> = {},
    signal?: AbortSignal,
  ): Promise<Awaited<ReturnType<RunningCloud["fetch"]>>> {
    return this.#cloud.fetch(path, {
      method: "POST",
      headers: { origin: this.#origin, "x-bluebox": "1", "cf-connecting-ip": this.#address, cookie: this.cookie, ...headers },
      body,
      ...(signal === undefined ? {} : { signal }),
    });
  }

  async enter(mail: FakeMail, email: string): Promise<AccountView> {
    const seen = mail.letters.filter(({ to }) => to === email).length;
    const { codeId } = (await this.ask("POST /api/cloud/codes", { email })).body;
    const answer = await this.ask("POST /api/cloud/sessions", { codeId, code: await mail.codeFor(email, seen), agreed: CLOUD_WORDS_VERSION });
    this.keep(answer.cookie);
    return answer.body;
  }

  keep(cookie: string): void {
    this.cookie = new RegExp(`${SESSION_COOKIE}=[^;]*`).exec(cookie)?.[0] ?? "";
  }
}
