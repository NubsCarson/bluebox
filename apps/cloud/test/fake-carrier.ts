// spec/cloud/money.md, "Story: Pay first, then use"
import crypto from "node:crypto";
import { standIn, type Heard, type Said, type StandIn } from "./stand-in.ts";

export const TELNYX_KEY = "fake-telnyx-key";
export const TELNYX_CONNECTION = "conn-fake-1";
export const TELNYX_FROM = "+14155550100";
export const TWILIO_SID = "AC00000000000000000000000000000001";
export const TWILIO_TOKEN = "fake-twilio-auth-token";
export const TWILIO_FROM = "+14155550109";

export interface PlacedCarrierCall {
  readonly carrier: "telnyx" | "twilio";
  readonly carrierCallId: string;
  readonly to: string;
  readonly from: string;
  readonly streamUrl: string;
  readonly hasRecordParam: boolean;
  readonly rawBody: string;
}

export interface SentVerificationCode {
  readonly carrier: "telnyx" | "twilio";
  readonly to: string;
  readonly code: string;
  readonly channel: "sms" | "voice";
}

export interface AnsweredTelnyxCall {
  readonly carrierCallId: string;
  readonly streamUrl: string;
  readonly streamTrack: string;
  readonly streamCodec: string;
  readonly streamBidirectionalMode: string;
  readonly streamBidirectionalCodec: string;
  readonly enableReconnect?: boolean;
  readonly commandId: string;
  readonly clientState: string;
}

export interface RejectedTelnyxCall {
  readonly carrierCallId: string;
  readonly cause: string;
}

export interface TelnyxAvailableCandidate {
  readonly phone_number: string
  readonly phone_number_type: string
  readonly features: readonly { readonly name: string }[]
  readonly cost_information: {
    readonly currency: string
    readonly monthly_cost: string
    readonly upfront_cost: string
  }
}

export interface FakeCarrierServer extends StandIn {
  readonly telnyxPublicKeyPem: string;
  readonly placedCalls: PlacedCarrierCall[];
  readonly answeredTelnyxCalls: AnsweredTelnyxCall[];
  readonly rejectedTelnyxCalls: RejectedTelnyxCall[];
  readonly hungUp: { readonly carrier: "telnyx" | "twilio"; readonly carrierCallId: string }[];
  readonly dtmfSent: { readonly carrier: "telnyx" | "twilio"; readonly carrierCallId: string; readonly digits: string }[];
  readonly verificationCodes: SentVerificationCode[];
  readonly provisioned: {
    readonly carrier: "telnyx" | "twilio";
    readonly e164: string;
    readonly carrierNumberId: string;
    readonly orderId?: string;
    readonly customerReference?: string;
    readonly voiceUrl?: string;
    readonly voiceMethod?: string;
    readonly statusCallback?: string;
    readonly statusCallbackMethod?: string;
  }[];
  readonly released: { readonly carrier: "telnyx" | "twilio"; readonly carrierNumberId: string }[];
  readonly allowTelnyxCallerId: (e164: string) => void;
  readonly allowTwilioCallerId: (e164: string) => void;
  readonly setEmptyAreaCodes: (carrier: "telnyx" | "twilio", areaCodes: readonly string[]) => void;
  readonly setNextTelnyxAvailableNumbers: (candidates: readonly TelnyxAvailableCandidate[] | null) => void;
  readonly setNextTelnyxOrderStatus: (status: "pending" | "success" | "failure") => void;
  readonly timeoutNextTelnyxOrder: (count?: number) => void;
  readonly delayNextTelnyxNumberLookup: (count?: number) => void;
  readonly setTelnyxOrderStatus: (orderId: string, status: "pending" | "success" | "failure") => void;
  readonly failNextAnswerCall: (count?: number) => void;
  readonly failNextHangUp: (count?: number) => void;
  readonly failNextDtmfAlreadyEnded: (count?: number) => void;
  readonly failNextPlaceCall: (count?: number) => void;
  readonly failNextProvision: (count?: number) => void;
  readonly failNextRelease: (count?: number) => void;
  readonly signTelnyx: (rawBody: string, timestamp: number) => Readonly<Record<string, string>>;
  readonly signTwilio: (fullUrl: string, params: URLSearchParams) => string;
  readonly envVars: () => Readonly<Record<string, string>>;
}

function extractSixDigitCode(text: string): string {
  const spaced = /(\d) (\d) (\d) (\d) (\d) (\d)/.exec(text);
  if (spaced) return `${spaced[1]}${spaced[2]}${spaced[3]}${spaced[4]}${spaced[5]}${spaced[6]}`;
  return /\b(\d{6})\b/.exec(text)?.[1] ?? "";
}

function asStr(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export async function startFakeCarrier(): Promise<FakeCarrierServer> {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
  const telnyxPublicKeyPem = publicKey.export({ type: "spki", format: "pem" }).toString();
  const placedCalls: PlacedCarrierCall[] = [];
  const answeredTelnyxCalls: AnsweredTelnyxCall[] = [];
  const rejectedTelnyxCalls: RejectedTelnyxCall[] = [];
  const hungUp: { readonly carrier: "telnyx" | "twilio"; readonly carrierCallId: string }[] = [];
  const dtmfSent: { readonly carrier: "telnyx" | "twilio"; readonly carrierCallId: string; readonly digits: string }[] = [];
  const verificationCodes: SentVerificationCode[] = [];
  const provisioned: {
    readonly carrier: "telnyx" | "twilio";
    readonly e164: string;
    readonly carrierNumberId: string;
    readonly orderId?: string;
    readonly customerReference?: string;
    readonly voiceUrl?: string;
    readonly voiceMethod?: string;
    readonly statusCallback?: string;
    readonly statusCallbackMethod?: string;
  }[] = [];
  const released: { readonly carrier: "telnyx" | "twilio"; readonly carrierNumberId: string }[] = [];
  const telnyxVerifiedCallerIds = new Set<string>([TELNYX_FROM]);
  const twilioVerifiedCallerIds = new Set<string>([TWILIO_FROM]);
  const emptyTelnyxAreas = new Set<string>();
  const emptyTwilioAreas = new Set<string>();
  const telnyxOrderStatuses = new Map<string, "pending" | "success" | "failure">();
  let nextTelnyxAvailable: readonly TelnyxAvailableCandidate[] | null = null;
  let nextTelnyxOrderStatus: "pending" | "success" | "failure" = "success";
  let seq = 0;
  let numSeq = 2000;
  let delayTelnyxLookupRemaining = 0;
  let timeoutOrderRemaining = 0;
  let failAnswerRemaining = 0;
  let failHangUpRemaining = 0;
  let failDtmfEndedRemaining = 0;
  let failPlaceRemaining = 0;
  let failProvisionRemaining = 0;
  let failReleaseRemaining = 0;

  const handleTelnyx = (heard: Heard): Said => {
    if (heard.bearer !== TELNYX_KEY) return { status: 401, body: JSON.stringify({ errors: [{ code: "10009" }] }) };
    const raw = heard.body.toString("utf8");
    const pathname = new URL(heard.path, "http://127.0.0.1").pathname;

    if (heard.method === "POST" && pathname === "/v2/calls") {
      const payload = JSON.parse(raw) as Readonly<Record<string, unknown>>;
      if ("text" in payload) {
        return { status: 422, body: JSON.stringify({ errors: [{ code: "10015", detail: "Unexpected parameter: text" }] }) };
      }
      if (failPlaceRemaining > 0) {
        failPlaceRemaining -= 1;
        return { status: 503, body: JSON.stringify({ errors: [{ code: "50300", detail: "simulated carrier outage" }] }) };
      }
      const from = asStr(payload.from);
      const ownedTelnyx = provisioned.some((p) => p.carrier === "telnyx" && p.e164 === from);
      if (!ownedTelnyx && !telnyxVerifiedCallerIds.has(from)) {
        return {
          status: 403,
          body: JSON.stringify({ errors: [{ code: "D51", detail: "Unverified Caller Origination Number" }] }),
        };
      }
      const id = `v3:telnyx-call-${String((seq += 1))}`;
      placedCalls.push({
        carrier: "telnyx",
        carrierCallId: id,
        to: asStr(payload.to),
        from,
        streamUrl: asStr(payload.stream_url),
        hasRecordParam: "record" in payload || "record_channels" in payload || "Record" in payload,
        rawBody: raw,
      });
      return { body: JSON.stringify({ data: { call_control_id: id } }) };
    }

    const getVerified = /^\/v2\/verified_numbers\/([^/]+)$/.exec(pathname);
    if (heard.method === "GET" && getVerified?.[1]) {
      const wanted = decodeURIComponent(getVerified[1]);
      if (!telnyxVerifiedCallerIds.has(wanted)) {
        return { status: 404, body: JSON.stringify({ errors: [{ code: "10005", detail: "Verified number not found" }] }) };
      }
      return {
        body: JSON.stringify({
          data: { record_type: "verified_number", phone_number: wanted, verified_at: "2027-01-01T00:00:00Z" },
        }),
      };
    }

    if (heard.method === "POST" && pathname === "/v2/messages") {
      const payload = JSON.parse(raw) as Readonly<Record<string, unknown>>;
      verificationCodes.push({
        carrier: "telnyx",
        to: asStr(payload.to),
        code: extractSixDigitCode(asStr(payload.text)),
        channel: "sms",
      });
      return { body: JSON.stringify({ data: { id: `msg-${String((seq += 1))}` } }) };
    }

    const answerMatch = /^\/v2\/calls\/([^/]+)\/actions\/answer$/.exec(pathname);
    if (heard.method === "POST" && answerMatch?.[1]) {
      if (failAnswerRemaining > 0) {
        failAnswerRemaining -= 1;
        return { status: 503, body: JSON.stringify({ errors: [{ code: "50303", detail: "simulated answer failure" }] }) };
      }
      const payload = JSON.parse(raw) as Readonly<Record<string, unknown>>;
      answeredTelnyxCalls.push({
        carrierCallId: decodeURIComponent(answerMatch[1]),
        streamUrl: asStr(payload.stream_url),
        streamTrack: asStr(payload.stream_track),
        streamCodec: asStr(payload.stream_codec),
        streamBidirectionalMode: asStr(payload.stream_bidirectional_mode),
        streamBidirectionalCodec: asStr(payload.stream_bidirectional_codec),
        ...(typeof payload.enable_reconnect === "boolean" ? { enableReconnect: payload.enable_reconnect } : {}),
        commandId: asStr(payload.command_id),
        clientState: asStr(payload.client_state),
      });
      return { body: JSON.stringify({ data: { result: "ok" } }) };
    }

    const rejectMatch = /^\/v2\/calls\/([^/]+)\/actions\/reject$/.exec(pathname);
    if (heard.method === "POST" && rejectMatch?.[1]) {
      const payload = JSON.parse(raw) as { readonly cause?: unknown };
      rejectedTelnyxCalls.push({
        carrierCallId: decodeURIComponent(rejectMatch[1]),
        cause: asStr(payload.cause),
      });
      return { body: JSON.stringify({ data: { result: "ok" } }) };
    }

    const hangupMatch = /^\/v2\/calls\/([^/]+)\/actions\/hangup$/.exec(pathname);
    if (heard.method === "POST" && hangupMatch?.[1]) {
      if (failHangUpRemaining > 0) {
        failHangUpRemaining -= 1;
        return { status: 503, body: JSON.stringify({ errors: [{ code: "50304", detail: "simulated hangup failure" }] }) };
      }
      hungUp.push({ carrier: "telnyx", carrierCallId: decodeURIComponent(hangupMatch[1]) });
      return { body: JSON.stringify({ data: { result: "ok" } }) };
    }

    const dtmfMatch = /^\/v2\/calls\/([^/]+)\/actions\/send_dtmf$/.exec(pathname);
    if (heard.method === "POST" && dtmfMatch?.[1]) {
      if (failDtmfEndedRemaining > 0) {
        failDtmfEndedRemaining -= 1;
        return { status: 422, body: JSON.stringify({ errors: [{ code: "90018", detail: "Call has already ended" }] }) };
      }
      const payload = JSON.parse(raw) as { readonly digits?: unknown };
      dtmfSent.push({
        carrier: "telnyx",
        carrierCallId: decodeURIComponent(dtmfMatch[1]),
        digits: asStr(payload.digits),
      });
      return { body: JSON.stringify({ data: { result: "ok" } }) };
    }

    if (heard.method === "GET" && pathname === "/v2/available_phone_numbers") {
      const url = new URL(heard.path, "http://127.0.0.1");
      if (nextTelnyxAvailable !== null) {
        const custom = nextTelnyxAvailable;
        nextTelnyxAvailable = null;
        return { body: JSON.stringify({ data: custom }) };
      }
      const requestedArea = url.searchParams.get("filter[national_destination_code]");
      if (requestedArea !== null && emptyTelnyxAreas.has(requestedArea)) {
        return { body: JSON.stringify({ data: [] }) };
      }
      const area = requestedArea ?? "415";
      numSeq += 1;
      const e164 = `+1${area}555${String(numSeq).slice(-4)}`;
      return {
        body: JSON.stringify({
          data: [
            {
              phone_number: e164,
              phone_number_type: "local",
              features: [{ name: "voice" }, { name: "sms" }],
              cost_information: { currency: "USD", monthly_cost: "1.00000", upfront_cost: "1.00000" },
            },
          ],
        }),
      };
    }

    if (heard.method === "POST" && pathname === "/v2/number_orders") {
      if (failProvisionRemaining > 0) {
        failProvisionRemaining -= 1;
        return { status: 503, body: JSON.stringify({ errors: [{ code: "50301", detail: "simulated number order outage" }] }) };
      }
      const payload = JSON.parse(raw) as {
        readonly phone_numbers?: readonly { readonly phone_number?: string }[];
        readonly customer_reference?: unknown;
      };
      const e164 = payload.phone_numbers?.[0]?.phone_number ?? "";
      const customerReference = typeof payload.customer_reference === "string" ? payload.customer_reference : undefined;
      const orderId = crypto.randomUUID();
      const phoneNumberId = String(3095648257400000000n + BigInt((seq += 1)));
      const initialStatus = nextTelnyxOrderStatus;
      nextTelnyxOrderStatus = "success";
      telnyxOrderStatuses.set(orderId, initialStatus);
      provisioned.push({
        carrier: "telnyx",
        e164,
        carrierNumberId: phoneNumberId,
        orderId,
        ...(customerReference === undefined ? {} : { customerReference }),
      });
      if (timeoutOrderRemaining > 0) {
        timeoutOrderRemaining -= 1;
        return { status: 504, body: JSON.stringify({ errors: [{ code: "50400", detail: "simulated timeout after order accepted" }] }) };
      }
      return {
        body: JSON.stringify({
          data: {
            id: orderId,
            status: initialStatus,
            customer_reference: customerReference ?? null,
            phone_numbers: [{ id: crypto.randomUUID(), phone_number: e164 }],
          },
        }),
      };
    }

    if (heard.method === "GET" && pathname === "/v2/number_orders") {
      const url = new URL(heard.path, "http://127.0.0.1");
      const ref = url.searchParams.get("filter[customer_reference]");
      const matches = provisioned
        .filter((p) => p.carrier === "telnyx" && p.orderId !== undefined && (ref === null || p.customerReference === ref))
        .map((p) => ({
          id: p.orderId ?? "",
          status: telnyxOrderStatuses.get(p.orderId ?? "") ?? "success",
          customer_reference: p.customerReference ?? null,
          phone_numbers: [{ phone_number: p.e164 }],
        }));
      return { body: JSON.stringify({ data: matches }) };
    }

    const getOrder = /^\/v2\/number_orders\/([^/]+)$/.exec(pathname);
    if (heard.method === "GET" && getOrder?.[1]) {
      const orderId = decodeURIComponent(getOrder[1]);
      const match = provisioned.find((p) => p.carrier === "telnyx" && p.orderId === orderId);
      if (!match) {
        return { status: 404, body: JSON.stringify({ errors: [{ code: "10005" }] }) };
      }
      const orderStatus = telnyxOrderStatuses.get(orderId) ?? "success";
      return { body: JSON.stringify({ data: { id: orderId, status: orderStatus, phone_numbers: [{ phone_number: match.e164 }] } }) };
    }

    if (heard.method === "GET" && pathname === "/v2/phone_numbers") {
      const url = new URL(heard.path, "http://127.0.0.1");
      if (delayTelnyxLookupRemaining > 0) {
        delayTelnyxLookupRemaining -= 1;
        return { body: JSON.stringify({ data: [] }) };
      }
      const wanted = url.searchParams.get("filter[phone_number]");
      if (wanted !== null && /\D/.test(wanted)) {
        return { body: JSON.stringify({ data: [] }) };
      }
      const matches = provisioned
        .filter((p) => p.carrier === "telnyx" && (wanted === null || p.e164.replace(/\D/g, "") === wanted))
        .map((p) => ({ id: p.carrierNumberId, phone_number: p.e164, status: "active" }));
      return { body: JSON.stringify({ data: matches }) };
    }

    const delNum = /^\/v2\/phone_numbers\/([^/]+)$/.exec(pathname);
    if (heard.method === "DELETE" && delNum?.[1]) {
      if (failReleaseRemaining > 0) {
        failReleaseRemaining -= 1;
        return { status: 503, body: JSON.stringify({ errors: [{ code: "50302", detail: "simulated number release outage" }] }) };
      }
      const target = decodeURIComponent(delNum[1]);
      const ownsPhoneId = provisioned.some((p) => p.carrier === "telnyx" && p.carrierNumberId === target);
      if (!ownsPhoneId) {
        return { status: 404, body: JSON.stringify({ errors: [{ code: "10005", detail: "Phone number not found" }] }) };
      }
      released.push({ carrier: "telnyx", carrierNumberId: target });
      return { status: 204, body: "" };
    }

    return { status: 404, body: JSON.stringify({ error: "not_found" }) };
  };

  const handleTwilio = (heard: Heard): Said => {
    const expectedAuth = `Basic ${Buffer.from(`${TWILIO_SID}:${TWILIO_TOKEN}`, "utf8").toString("base64")}`;
    if (heard.headers.authorization !== expectedAuth) return { status: 401, body: JSON.stringify({ message: "Unauthorized" }) };
    const raw = heard.body.toString("utf8");
    const pathname = new URL(heard.path, "http://127.0.0.1").pathname;
    const prefix = `/2010-04-01/Accounts/${TWILIO_SID}/`;
    if (!pathname.startsWith(prefix)) return { status: 404, body: "{}" };
    const rest = pathname.slice(prefix.length);

    if (heard.method === "POST" && rest === "Calls.json") {
      const form = new URLSearchParams(raw);
      const twiml = form.get("Twiml") ?? "";
      if (twiml.includes("verification code")) {
        verificationCodes.push({
          carrier: "twilio",
          to: form.get("To") ?? "",
          code: extractSixDigitCode(twiml),
          channel: "voice",
        });
        return { body: JSON.stringify({ sid: `CA${String((seq += 1)).padStart(16, "0")}` }) };
      }
      if (failPlaceRemaining > 0) {
        failPlaceRemaining -= 1;
        return { status: 503, body: JSON.stringify({ message: "simulated twilio outage" }) };
      }
      const from = form.get("From") ?? "";
      const ownedTwilio = provisioned.some((p) => p.carrier === "twilio" && p.e164 === from);
      if (!ownedTwilio && !twilioVerifiedCallerIds.has(from)) {
        return {
          status: 400,
          body: JSON.stringify({ code: 21210, message: "The source phone number provided is not yet verified for your account." }),
        };
      }
      const sid = `CA${String((seq += 1)).padStart(16, "0")}`;
      const streamMatch = /url="([^"]+)"/.exec(twiml);
      placedCalls.push({
        carrier: "twilio",
        carrierCallId: sid,
        to: form.get("To") ?? "",
        from: form.get("From") ?? "",
        streamUrl: streamMatch?.[1] ?? "",
        hasRecordParam: form.has("Record") || form.has("RecordingStatusCallback") || /<Record\b/i.test(twiml),
        rawBody: raw,
      });
      return { body: JSON.stringify({ sid }) };
    }

    if (heard.method === "POST" && rest === "Messages.json") {
      const form = new URLSearchParams(raw);
      verificationCodes.push({
        carrier: "twilio",
        to: form.get("To") ?? "",
        code: extractSixDigitCode(form.get("Body") ?? ""),
        channel: "sms",
      });
      return { body: JSON.stringify({ sid: `SM${String((seq += 1)).padStart(16, "0")}` }) };
    }

    const callMatch = /^Calls\/([^/]+)\.json$/.exec(rest);
    if (heard.method === "POST" && callMatch?.[1]) {
      const form = new URLSearchParams(raw);
      const sid = decodeURIComponent(callMatch[1]);
      if (form.get("Status") === "completed") {
        hungUp.push({ carrier: "twilio", carrierCallId: sid });
      }
      const twiml = form.get("Twiml") ?? "";
      const playMatch = /digits="([^"]+)"/.exec(twiml);
      if (playMatch?.[1]) {
        dtmfSent.push({ carrier: "twilio", carrierCallId: sid, digits: playMatch[1] });
      }
      return { body: JSON.stringify({ sid, status: form.get("Status") ?? "in-progress" }) };
    }

    if (heard.method === "GET" && rest === "AvailablePhoneNumbers/US/Local.json") {
      const requestedArea = new URL(heard.path, "http://127.0.0.1").searchParams.get("AreaCode");
      if (requestedArea !== null && emptyTwilioAreas.has(requestedArea)) {
        return { body: JSON.stringify({ available_phone_numbers: [] }) };
      }
      const area = requestedArea ?? "628";
      numSeq += 1;
      const e164 = `+1${area}555${String(numSeq).slice(-4)}`;
      return { body: JSON.stringify({ available_phone_numbers: [{ phone_number: e164 }] }) };
    }

    if (heard.method === "GET" && rest === "OutgoingCallerIds.json") {
      const requested = new URL(heard.path, "http://127.0.0.1").searchParams.get("PhoneNumber");
      const matches = [...twilioVerifiedCallerIds]
        .filter((num) => requested === null || num === requested)
        .map((num, idx) => ({ sid: `PNVER${String(idx + 1).padStart(12, "0")}`, phone_number: num }));
      return { body: JSON.stringify({ outgoing_caller_ids: matches }) };
    }

    if (heard.method === "POST" && rest === "IncomingPhoneNumbers.json") {
      const form = new URLSearchParams(raw);
      const e164 = form.get("PhoneNumber") ?? "";
      const sid = `PN${String((seq += 1)).padStart(16, "0")}`;
      provisioned.push({
        carrier: "twilio",
        e164,
        carrierNumberId: sid,
        ...(form.has("VoiceUrl") ? { voiceUrl: form.get("VoiceUrl") ?? "" } : {}),
        ...(form.has("VoiceMethod") ? { voiceMethod: form.get("VoiceMethod") ?? "" } : {}),
        ...(form.has("StatusCallback") ? { statusCallback: form.get("StatusCallback") ?? "" } : {}),
        ...(form.has("StatusCallbackMethod") ? { statusCallbackMethod: form.get("StatusCallbackMethod") ?? "" } : {}),
      });
      return { body: JSON.stringify({ sid, phone_number: e164 }) };
    }

    const delNum = /^IncomingPhoneNumbers\/([^/]+)\.json$/.exec(rest);
    if (heard.method === "DELETE" && delNum?.[1]) {
      if (failReleaseRemaining > 0) {
        failReleaseRemaining -= 1;
        return { status: 503, body: JSON.stringify({ message: "simulated twilio release outage" }) };
      }
      released.push({ carrier: "twilio", carrierNumberId: decodeURIComponent(delNum[1]) });
      return { status: 204, body: "" };
    }

    return { status: 404, body: "{}" };
  };

  const server = await standIn((heard: Heard) => {
    if (heard.path.startsWith("/v2/")) return handleTelnyx(heard);
    if (heard.path.startsWith("/2010-04-01/")) return handleTwilio(heard);
    return { status: 404, body: "{}" };
  });

  return {
    ...server,
    telnyxPublicKeyPem,
    placedCalls,
    answeredTelnyxCalls,
    rejectedTelnyxCalls,
    hungUp,
    dtmfSent,
    verificationCodes,
    provisioned,
    released,
    allowTelnyxCallerId: (e164: string) => {
      telnyxVerifiedCallerIds.add(e164);
    },
    allowTwilioCallerId: (e164: string) => {
      twilioVerifiedCallerIds.add(e164);
    },
    setEmptyAreaCodes: (carrierKind: "telnyx" | "twilio", areaCodes: readonly string[]) => {
      const set = carrierKind === "telnyx" ? emptyTelnyxAreas : emptyTwilioAreas;
      set.clear();
      for (const code of areaCodes) set.add(code);
    },
    setNextTelnyxAvailableNumbers: (candidates: readonly TelnyxAvailableCandidate[] | null) => {
      nextTelnyxAvailable = candidates;
    },
    setNextTelnyxOrderStatus: (status: "pending" | "success" | "failure") => {
      nextTelnyxOrderStatus = status;
    },
    timeoutNextTelnyxOrder: (count = 1) => {
      timeoutOrderRemaining = count;
    },
    delayNextTelnyxNumberLookup: (count = 1) => {
      delayTelnyxLookupRemaining = count;
    },
    setTelnyxOrderStatus: (orderId: string, status: "pending" | "success" | "failure") => {
      telnyxOrderStatuses.set(orderId, status);
    },
    failNextAnswerCall: (count = 1) => {
      failAnswerRemaining = count;
    },
    failNextHangUp: (count = 1) => {
      failHangUpRemaining = count;
    },
    failNextDtmfAlreadyEnded: (count = 1) => {
      failDtmfEndedRemaining = count;
    },
    failNextPlaceCall: (count = 1) => {
      failPlaceRemaining = count;
    },
    failNextProvision: (count = 1) => {
      failProvisionRemaining = count;
    },
    failNextRelease: (count = 1) => {
      failReleaseRemaining = count;
    },
    signTelnyx: (rawBody: string, timestamp: number) => {
      const sig = crypto.sign(null, Buffer.from(`${String(timestamp)}|${rawBody}`, "utf8"), privateKey).toString("base64");
      return { "telnyx-signature-ed25519": sig, "telnyx-timestamp": String(timestamp) };
    },
    signTwilio: (fullUrl: string, params: URLSearchParams) => {
      const signed = [...new Set(params.keys())]
        .sort()
        .reduce((text, name) => `${text}${name}${params.get(name) ?? ""}`, fullUrl);
      return crypto.createHmac("sha1", TWILIO_TOKEN).update(signed, "utf8").digest("base64");
    },
    envVars: () => ({
      CLOUD_CALLS_ENABLED: "1",
      CLOUD_CARRIER_PRIMARY: "telnyx",
      CLOUD_TELNYX_API: server.url,
      TELNYX_API_KEY: TELNYX_KEY,
      TELNYX_CONNECTION_ID: TELNYX_CONNECTION,
      TELNYX_PUBLIC_KEY: telnyxPublicKeyPem,
      TELNYX_FROM_NUMBER: TELNYX_FROM,
      CLOUD_TWILIO_API: server.url,
      TWILIO_ACCOUNT_SID: TWILIO_SID,
      TWILIO_AUTH_TOKEN: TWILIO_TOKEN,
      TWILIO_FROM_NUMBER: TWILIO_FROM,
    }),
  };
}
