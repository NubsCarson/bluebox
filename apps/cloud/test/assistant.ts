import { CLOUD_WORDS_VERSION } from "@bluebox/core";
import { pkceS256 } from "../src/mcp/crypto.ts";
import type { RunningCloud } from "./cloud.ts";
import type { FakeMail } from "./fake-mail.ts";

type Fields = Readonly<Record<string, string>>;
type Answer = Awaited<ReturnType<RunningCloud["fetch"]>>;

const VERIFIER = "bluebox-pkce-verifier-0123456789abcdefghijklmnopqrstuvwxyz";
export const CLAUDE = "https://claude.ai/api/mcp/auth_callback";

export interface Page {
  readonly status: number;
  readonly headers: Answer["headers"];
  readonly html: string;
}

export interface Said {
  readonly status: number;
  readonly isError: boolean;
  readonly text: string;
  readonly more: Readonly<Record<string, unknown>>;
}

export class Assistant {
  clientId = "";
  cookies = new Map<string, string>();
  token = "";
  refreshToken = "";
  readonly #cloud: RunningCloud;
  readonly #address: string;
  readonly #returnsTo: string;
  #form: Fields = {};

  constructor(cloud: RunningCloud, { returnsTo = CLAUDE, address = "203.0.113.50" } = {}) {
    this.#cloud = cloud;
    this.#address = address;
    this.#returnsTo = returnsTo;
  }

  #send(path: string, init: { readonly method?: string; readonly headers?: Fields; readonly body?: string } = {}): Promise<Answer> {
    const cookie = [...this.cookies].map(([name, value]) => `${name}=${value}`).join("; ");
    return this.#cloud.fetch(path, { ...init, redirect: "manual", headers: { "cf-connecting-ip": this.#address, cookie, ...init.headers } });
  }

  async #page(answer: Answer): Promise<Page> {
    for (const line of answer.headers.getSetCookie()) {
      const [, name = "", value = ""] = /^([^=]+)=([^;]*)/.exec(line) ?? [];
      this.cookies.set(name, value);
    }
    const html = await answer.text();
    const hidden = (name: string) => new RegExp(`name="${name}" value="([^"]+)"`).exec(html)?.[1];
    this.#form = { req: hidden("req") ?? this.#form.req ?? "", csrf: hidden("csrf") ?? this.#form.csrf ?? "" };
    return { status: answer.status, headers: answer.headers, html };
  }

  async register(body: Readonly<Record<string, unknown>> = {}): Promise<Answer> {
    const answer = await this.#send("/oauth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ client_name: "Claude", redirect_uris: [this.#returnsTo], ...body }),
    });
    if (answer.status === 201) this.clientId = ((await answer.clone().json()) as { readonly client_id: string }).client_id;
    return answer;
  }

  async open(more: Fields = {}): Promise<Page> {
    const asks = new URLSearchParams({
      response_type: "code",
      client_id: this.clientId,
      redirect_uri: this.#returnsTo,
      state: "a-state",
      code_challenge: pkceS256(VERIFIER),
      code_challenge_method: "S256",
      ...more,
    });
    return this.#page(await this.#send(`/oauth/authorize?${asks.toString()}`));
  }

  async press(step: string, fields: Fields = {}): Promise<Page> {
    const body = new URLSearchParams({ ...this.#form, ...fields }).toString();
    return this.#page(await this.#send(`/oauth/authorize/${step}`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body }));
  }

  ask(path: "/oauth/token" | "/oauth/revoke", fields: Fields): Promise<Answer> {
    const body = new URLSearchParams({ client_id: this.clientId, ...fields }).toString();
    return this.#send(path, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body });
  }

  async allow(): Promise<Answer> {
    const back = wayBackOf(await this.press("consent"));
    return this.keep(await this.ask("/oauth/token", { grant_type: "authorization_code", code: back.searchParams.get("code") ?? "", redirect_uri: this.#returnsTo, code_verifier: VERIFIER }));
  }

  async renew(refreshToken = this.refreshToken): Promise<Answer> {
    return this.ask("/oauth/token", { grant_type: "refresh_token", refresh_token: refreshToken });
  }

  async keep(answer: Answer): Promise<Answer> {
    const said = (await answer.clone().json()) as { readonly access_token?: string; readonly refresh_token?: string };
    this.token = said.access_token ?? "";
    this.refreshToken = said.refresh_token ?? "";
    return answer;
  }

  async connect(mail: FakeMail, email: string, more: Fields = {}): Promise<Page> {
    await this.register();
    await this.open(more);
    await this.press("email", { email });
    const consent = await this.press("code", { code: await mail.codeFor(email), agreed: String(CLOUD_WORDS_VERSION) });
    await this.allow();
    return consent;
  }

  async rpc(method: string, params: Readonly<Record<string, unknown>> = {}, token = this.token) {
    const answer = await this.#send("/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", ...(token === "" ? {} : { authorization: `Bearer ${token}` }) },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    return { status: answer.status, headers: answer.headers, result: ((await answer.json()) as { readonly result?: Readonly<Record<string, unknown>> }).result ?? {} };
  }

  async tool(name: string, args: Readonly<Record<string, unknown>> = {}, token = this.token): Promise<Said> {
    const { status, result } = await this.rpc("tools/call", { name, arguments: args }, token);
    const content = (result.content ?? []) as readonly { readonly text?: string }[];
    return { status, isError: result.isError === true, text: content[0]?.text ?? "", more: (result.structuredContent ?? {}) as Said["more"] };
  }
}

export function wayBackOf({ status, headers }: Pick<Page, "status" | "headers">): URL {
  const [, address] = /^0;url=(.+)$/.exec(headers.get("refresh") ?? "") ?? [];
  if (status !== 200 || address === undefined) throw new Error(`There is no way back in an answer with ${String(status)}`);
  return new URL(address);
}

