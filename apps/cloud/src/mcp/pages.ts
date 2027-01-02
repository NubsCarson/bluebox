// spec/cloud/access.md, "Story: Open an account and keep my keys to myself"
import { CLOUD_WORDS_VERSION } from "@bluebox/core";
import { whereItGoes } from "./crypto.ts";

const ROBOT_CHECK = "https://challenges.cloudflare.com";

export interface OAuthGrantSummary {
  readonly id: string;
  readonly clientName: string;
  readonly scopes: readonly string[];
  readonly createdAt: number;
  readonly expiresAt: number;
}

const SCOPE_DESCRIPTIONS: Readonly<Record<string, string>> = {
  "bluebox:read": "Read your balance, voices, numbers and calls, with what was said in them, and look up business numbers",
  "bluebox:speak": "Generate speech using your ready or cloned voice, paid from your balance",
  "bluebox:call": "Place, control, and hang up Bluebox Cloud phone calls on your behalf",
};

/** @throws {never} */
export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const BASE_STYLES = `
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    min-height: 100svh;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 24px 16px;
    background: #060911 radial-gradient(60% 42% at 50% 0%, rgba(0, 55, 255, 0.32), transparent 72%);
    color: #f4ead5;
    font-family: "Avenir Next", Avenir, -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
    line-height: 1.5;
    -webkit-font-smoothing: antialiased;
  }
  main {
    width: 100%;
    max-width: 420px;
    border-radius: 22px;
    border: 1px solid rgba(166, 202, 255, 0.22);
    background: rgba(12, 18, 36, 0.9);
    padding: 28px 24px;
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.22), 0 24px 64px rgba(0, 10, 42, 0.72);
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-bottom: 18px;
    font-size: 16px;
    font-weight: 700;
    letter-spacing: -0.02em;
    color: #f4ead5;
  }
  .mark {
    width: 26px;
    height: 26px;
    border-radius: 7px;
    background: #0037ff;
    display: inline-grid;
    place-items: center;
    box-shadow: 0 0 16px rgba(0, 55, 255, 0.55);
  }
  h1 {
    margin: 0 0 8px;
    font-size: 26px;
    line-height: 1.15;
    font-weight: 800;
    letter-spacing: -0.03em;
    color: #f4ead5;
  }
  p { margin: 0 0 16px; color: #b4c3e0; font-size: 15px; }
  .to { font-size: 17px; color: #f4ead5; overflow-wrap: anywhere; }
  .tick { display: flex; align-items: flex-start; gap: 10px; }
  .tick input { width: 20px; height: 20px; flex: none; margin: 1px 0 0; }
  .err {
    margin: 0 0 16px;
    padding: 12px 14px;
    border-radius: 12px;
    border: 1px solid rgba(200, 35, 23, 0.55);
    background: rgba(200, 35, 23, 0.16);
    color: #f4ead5;
    font-size: 14px;
  }
  .ok {
    margin: 0 0 16px;
    padding: 12px 14px;
    border-radius: 12px;
    border: 1px solid rgba(56, 201, 122, 0.45);
    background: rgba(56, 201, 122, 0.14);
    color: #f4ead5;
    font-size: 14px;
  }
  form { display: flex; flex-direction: column; gap: 12px; margin-bottom: 14px; }
  label { font-size: 14px; font-weight: 600; color: #f4ead5; }
  input[type="email"], input[type="tel"], input[type="text"] {
    width: 100%;
    min-height: 48px;
    padding: 0 14px;
    border-radius: 12px;
    border: 1px solid rgba(156, 192, 255, 0.28);
    background: #060914;
    color: #f4ead5;
    font-size: 16px;
  }
  input.code {
    font-family: ui-monospace, "SF Mono", Menlo, Consolas, monospace;
    font-size: 20px;
    font-weight: 700;
    letter-spacing: 0.2em;
    text-align: center;
    text-transform: uppercase;
  }
  button {
    width: 100%;
    min-height: 48px;
    border-radius: 9999px;
    border: 1px solid rgba(166, 202, 255, 0.34);
    background: #0037ff;
    color: #fff;
    font-size: 16px;
    font-weight: 700;
    cursor: pointer;
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.32), 0 10px 26px rgba(0, 55, 255, 0.42);
  }
  button.secondary {
    background: #131d3d;
    color: #f4ead5;
    border-color: rgba(156, 192, 255, 0.28);
    box-shadow: none;
    font-weight: 600;
  }
  button.danger {
    background: #8f1c14;
    border-color: rgba(255, 132, 120, 0.35);
    box-shadow: none;
  }
  .divider {
    display: flex;
    align-items: center;
    gap: 10px;
    margin: 14px 0;
    color: #8ea1c4;
    font-size: 13px;
  }
  .divider::before, .divider::after {
    content: "";
    flex: 1;
    height: 1px;
    background: rgba(156, 192, 255, 0.18);
  }
  ul.scopes {
    list-style: none;
    margin: 0 0 18px;
    padding: 14px 16px;
    border-radius: 14px;
    border: 1px solid rgba(156, 192, 255, 0.2);
    background: #091024;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  ul.scopes li { font-size: 14px; color: #f4ead5; }
  .grant {
    border-radius: 14px;
    border: 1px solid rgba(156, 192, 255, 0.2);
    background: #091024;
    padding: 14px 16px;
    margin-bottom: 12px;
  }
  .grant h2 { margin: 0 0 4px; font-size: 16px; color: #f4ead5; }
  .grant p { margin: 0 0 10px; font-size: 13px; }
  .meta { font-size: 12px; color: #8ea1c4; text-align: center; margin-top: 8px; }
  a { color: #8ab5ff; }
`;

function renderPage(title: string, body: string): string {
  return [
    "<!doctype html>",
    '<html lang="en">',
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeHtml(title)} · Bluebox</title>`,
    `<style>${BASE_STYLES}</style>`,
    "</head>",
    "<body>",
    "<main>",
    '<div class="brand"><span class="mark" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24"><circle cx="6" cy="6" r="2" fill="#f4ead5"/><circle cx="12" cy="6" r="2" fill="#f4ead5"/><circle cx="18" cy="6" r="2" fill="#f4ead5"/><circle cx="6" cy="12" r="2" fill="#f4ead5"/><circle cx="12" cy="12" r="2" fill="#f4ead5"/><circle cx="18" cy="12" r="2" fill="#f4ead5"/><circle cx="6" cy="18" r="2" fill="#f4ead5"/><circle cx="12" cy="18" r="2" fill="#f4ead5"/><circle cx="18" cy="18" r="2" fill="#f4ead5"/></svg></span><span>bluebox</span></div>',
    body,
    "</main>",
    "</body>",
    "</html>",
  ].join("");
}

/** @throws {never} */
function policy(withRobotCheck: boolean): string {
  const robots = withRobotCheck ? `script-src ${ROBOT_CHECK}; frame-src ${ROBOT_CHECK}; ` : "";
  return `default-src 'none'; style-src 'unsafe-inline'; ${robots}form-action 'self'; frame-ancestors 'none'`;
}

/** @throws {never} */
function goesToLine(redirectUri: string): string {
  return `<p class="to">The access goes to <strong>${escapeHtml(whereItGoes(redirectUri))}</strong>.</p>`;
}

/** @throws {never} */
export function htmlResponse(status: number, title: string, body: string, extraHeaders: Readonly<Record<string, string>> = {}): Response {
  return new Response(renderPage(title, body), {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "content-security-policy": policy(false),
      "referrer-policy": "no-referrer",
      "x-content-type-options": "nosniff",
      "x-frame-options": "DENY",
      ...extraHeaders,
    },
  });
}

function hiddenFields(requestId: string, csrfToken: string): string {
  return `<input type="hidden" name="req" value="${escapeHtml(requestId)}"><input type="hidden" name="csrf" value="${escapeHtml(csrfToken)}">`;
}

/** @throws {never} */
export function signInPage(params: {
  readonly requestId: string;
  readonly csrfToken: string;
  readonly clientName: string;
  readonly redirectUri: string;
  readonly emailOpen: boolean;
  readonly phoneOpen: boolean;
  readonly robotCheck: string | null;
  readonly error?: string;
}): Response {
  const err = params.error === undefined ? "" : `<p class="err" role="alert">${escapeHtml(params.error)}</p>`;
  const robots = params.robotCheck === null ? "" : `<div class="cf-turnstile" data-sitekey="${escapeHtml(params.robotCheck)}"></div>`;
  const robotScript = params.robotCheck === null ? "" : `<script src="${ROBOT_CHECK}/turnstile/v0/api.js" async defer></script>`;
  const emailSection = params.emailOpen
    ? `<form method="post" action="/oauth/authorize/email">
        ${hiddenFields(params.requestId, params.csrfToken)}
        <label for="email">Email address</label>
        <input id="email" name="email" type="email" required autocomplete="email" placeholder="Enter your email">
        ${robots}
        <button type="submit">Send email code</button>
      </form>`
    : "";
  const divider = params.emailOpen && params.phoneOpen ? '<div class="divider">or</div>' : "";
  const phoneSection = params.phoneOpen
    ? `<form method="post" action="/oauth/authorize/phone">
        ${hiddenFields(params.requestId, params.csrfToken)}
        <label for="phone">Phone number</label>
        <input id="phone" name="phone" type="tel" required autocomplete="tel" placeholder="+1 (415) 555-0199">
        ${robots}
        <button type="submit"${params.emailOpen ? ' class="secondary"' : ""}>Text me a 6-digit code</button>
      </form>`
    : "";
  const unavailable =
    !params.emailOpen && !params.phoneOpen
      ? '<p class="err" role="alert">Sign-in codes are temporarily unavailable. Try again in a moment.</p>'
      : "";
  const cancel = `<form method="post" action="/oauth/authorize/cancel">
      ${hiddenFields(params.requestId, params.csrfToken)}
      <button type="submit" class="secondary">Cancel</button>
    </form>`;
  return htmlResponse(
    200,
    "Connect to Bluebox",
    `<h1>Sign in to Bluebox</h1>
     <p>Confirm your account to connect <strong>${escapeHtml(params.clientName)}</strong>. Your code stays in this browser and is never shared with the assistant.</p>
     ${goesToLine(params.redirectUri)}
     ${err}${unavailable}${emailSection}${divider}${phoneSection}${cancel}
     <p class="meta">Read the <a href="/terms" target="_blank" rel="noopener">terms</a> and <a href="/privacy" target="_blank" rel="noopener">privacy page</a>.</p>${robotScript}`,
    { "content-security-policy": policy(params.robotCheck !== null) },
  );
}

const ONE_YES = `<label class="tick"><input type="checkbox" name="agreed" value="${String(CLOUD_WORDS_VERSION)}" required><span>I am 18 or older and I agree to the terms and the privacy page.</span></label>
       <p class="meta">Read them here: <a href="/terms" target="_blank" rel="noopener">terms</a>, <a href="/privacy" target="_blank" rel="noopener">privacy page</a>. We note the day of your yes. We ask again only when the words change.</p>`;

// spec/cloud/access.md, "Story: Open an account and keep my keys to myself / An account opens only after one yes to being 18 and to the terms"
/** @throws {never} */
export function codePage(params: {
  readonly requestId: string;
  readonly csrfToken: string;
  readonly clientName: string;
  readonly redirectUri: string;
  readonly channel: "email" | "phone";
  readonly contactMasked: string;
  readonly rightCode?: string;
  readonly error?: string;
}): Response {
  const err = params.error === undefined ? "" : `<p class="err" role="alert">${escapeHtml(params.error)}</p>`;
  const label = params.channel === "phone" ? "6-digit SMS code" : "Code from your email";
  const placeholder = params.channel === "phone" ? "482910" : "ABCD-2345";
  const hint =
    params.channel === "phone"
      ? `We texted a 6-digit code to ${escapeHtml(params.contactMasked)}. It expires in 10 minutes.`
      : `If ${escapeHtml(params.contactMasked)} can sign in, a one-time code is on its way. Check spam too.`;
  const [title, words, typed, yes] =
    params.rightCode === undefined
      ? ["Enter your code", hint, "", ""]
      : ["One last thing", "Your code is right. Tick this line, then go on.", ` value="${escapeHtml(params.rightCode)}"`, ONE_YES];
  return htmlResponse(
    200,
    title,
    `<h1>${title}</h1>
     <p>${words}</p>
     ${goesToLine(params.redirectUri)}
     ${err}
     <form method="post" action="/oauth/authorize/code">
       ${hiddenFields(params.requestId, params.csrfToken)}
       <label for="code">${label}</label>
       <input id="code" name="code" type="text" class="code" required autocomplete="one-time-code" placeholder="${placeholder}"${typed}>
       ${yes}
       <button type="submit">Continue to ${escapeHtml(params.clientName)}</button>
     </form>
     <form method="post" action="/oauth/authorize/resend">
       ${hiddenFields(params.requestId, params.csrfToken)}
       <button type="submit" class="secondary">Send a new code</button>
     </form>
     <form method="post" action="/oauth/authorize/cancel">
       ${hiddenFields(params.requestId, params.csrfToken)}
       <button type="submit" class="secondary">Cancel</button>
     </form>`,
  );
}

/** @throws {never} */
export function consentPage(params: {
  readonly requestId: string;
  readonly csrfToken: string;
  readonly clientName: string;
  readonly redirectUri: string;
  readonly accountLabel: string;
  readonly scopes: readonly string[];
  readonly resource: string;
  readonly error?: string;
}): Response {
  const err = params.error === undefined ? "" : `<p class="err" role="alert">${escapeHtml(params.error)}</p>`;
  const list = params.scopes
    .map((scope) => `<li>${escapeHtml(SCOPE_DESCRIPTIONS[scope] ?? scope)}</li>`)
    .join("");
  return htmlResponse(
    200,
    `Allow ${params.clientName}`,
    `<h1>Allow ${escapeHtml(params.clientName)}?</h1>
     ${goesToLine(params.redirectUri)}
     <p>Signed in as <strong>${escapeHtml(params.accountLabel)}</strong>. Connecting to <code>${escapeHtml(params.resource)}</code> lets this assistant:</p>
     ${err}
     <ul class="scopes">${list}</ul>
     <form method="post" action="/oauth/authorize/consent">
       ${hiddenFields(params.requestId, params.csrfToken)}
       <button type="submit">Allow ${escapeHtml(params.clientName)}</button>
     </form>
     <form method="post" action="/oauth/authorize/cancel">
       ${hiddenFields(params.requestId, params.csrfToken)}
       <button type="submit" class="secondary">Cancel</button>
     </form>
     <p class="meta">You can revoke access any time at <a href="/oauth/consents">/oauth/consents</a>.</p>`,
  );
}

/** @throws {never} */
export function wayBackPage(address: string): Response {
  return htmlResponse(
    200,
    "Going back",
    `<h1>Going back</h1>
     <p class="to">You go on to <strong>${escapeHtml(whereItGoes(address))}</strong> now.</p>
     <p><a href="${escapeHtml(address)}">Go on, if nothing happens</a></p>`,
    { refresh: `0;url=${address}` },
  );
}

/** @throws {never} */
export function consentsPage(params: {
  readonly accountLabel: string;
  readonly grants: readonly OAuthGrantSummary[];
  readonly csrfToken: string;
  readonly message?: string;
}): Response {
  const notice = params.message === undefined ? "" : `<p class="ok" role="status">${escapeHtml(params.message)}</p>`;
  const rows =
    params.grants.length === 0
      ? "<p>No assistants are currently connected to your Bluebox account.</p>"
      : params.grants
          .map(
            (grant) => `<div class="grant">
              <h2>${escapeHtml(grant.clientName)}</h2>
              <p>Permissions: ${escapeHtml(grant.scopes.join(", "))}</p>
              <form method="post" action="/oauth/consents/revoke">
                <input type="hidden" name="grant_id" value="${escapeHtml(grant.id)}">
                <input type="hidden" name="csrf" value="${escapeHtml(params.csrfToken)}">
                <button type="submit" class="danger">Revoke access</button>
              </form>
            </div>`,
          )
          .join("");
  return htmlResponse(
    200,
    "Connected assistants",
    `<h1>Connected assistants</h1>
     <p>Signed in as <strong>${escapeHtml(params.accountLabel)}</strong>.</p>
     ${notice}${rows}
     <p class="meta"><a href="/account">Back to Account</a></p>`,
  );
}

/** @throws {never} */
export function oauthErrorPage(status: number, title: string, detail: string): Response {
  return htmlResponse(status, title, `<h1>${escapeHtml(title)}</h1><p>${escapeHtml(detail)}</p><p class="meta"><a href="/">Back to Bluebox</a></p>`);
}
