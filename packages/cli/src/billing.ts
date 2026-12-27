import crypto from "node:crypto";
import {
  BLUEBOX_PLANS,
  BLUEBOX_TOPUP_PACKS,
  computeNetInflowPoolMetrics,
  evaluateHostedSpendAdmission,
  getBlueboxPlan,
  getBlueboxTopUpPack,
  resolveHostedBillingConfig,
  tryParseJsonRecord,
  type BlueboxOperationKind,
  type BlueboxPlanId,
  type HostedBillingConfig,
  type HostedSpendAdmissionDecision,
  type NetInflowPoolMetrics,
  type NetInflowPoolSnapshot,
} from "@bluebox/core";
import {
  jsonResponse,
  type HttpResponseSpec,
  type RawHttpRequest,
} from "@bluebox/mcp";

const MAX_STRIPE_WEBHOOK_BODY_BYTES = 256 * 1024;
const HEX_64_RE = /^[0-9a-f]{64}$/i;
const BILLING_SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "cache-control": "no-store",
};

export interface ParsedStripeSignatureHeader {
  readonly timestampSec: number;
  readonly v1Signatures: readonly string[];
}

export type ParseStripeSignatureResult =
  | { readonly ok: true; readonly parsed: ParsedStripeSignatureHeader }
  | { readonly ok: false; readonly reason: string };

export type StripeWebhookVerifyErrorCode =
  | "MISSING_WEBHOOK_SECRET"
  | "INVALID_SIGNATURE_HEADER"
  | "TIMESTAMP_EXPIRED"
  | "TIMESTAMP_FUTURE"
  | "SIGNATURE_MISMATCH";

export interface VerifyStripeWebhookInput {
  readonly rawBody: string | Uint8Array;
  readonly signatureHeader: string | undefined;
  readonly webhookSecret: string | undefined;
  readonly nowSec?: number;
  readonly toleranceSec?: number;
}

export type VerifyStripeWebhookResult =
  | { readonly ok: true; readonly timestampSec: number; readonly matchedSignature: string }
  | { readonly ok: false; readonly code: StripeWebhookVerifyErrorCode; readonly message: string };

export interface StripeBillingWebhookEvent {
  readonly id: string;
  readonly type: string;
  readonly data?: {
    readonly object?: Readonly<Record<string, unknown>>;
  };
}

export interface StripeEventApplyResult {
  readonly applied: boolean;
  readonly duplicate: boolean;
  readonly eventId: string;
  readonly eventType: string;
  readonly deltaInflowCents: number;
  readonly deltaDisputeOrRefundCents: number;
  readonly pool: NetInflowPoolMetrics;
}

export interface AuthorizeHostedSpendInput {
  readonly projectId: string;
  readonly operation: BlueboxOperationKind;
  readonly estimatedCostCents: number;
  readonly utcDay?: string;
  readonly commit?: boolean;
}

export interface HostedBillingLedgerSnapshot {
  readonly mode: HostedBillingConfig["mode"];
  readonly hostedBillingEnabled: boolean;
  readonly zeroCloudCalls: boolean;
  readonly pool: NetInflowPoolMetrics;
  readonly processedEventCount: number;
  readonly activePlans: Readonly<Record<string, BlueboxPlanId>>;
  readonly rolloverTopUpCentsByProject: Readonly<Record<string, number>>;
}

export interface HostedBillingLedger {
  readonly config: HostedBillingConfig;
  readonly getPoolSnapshot: () => NetInflowPoolSnapshot;
  readonly getPoolMetrics: () => NetInflowPoolMetrics;
  readonly getProjectDailySpentCents: (projectId: string, utcDay?: string) => number;
  readonly authorizeSpend: (input: AuthorizeHostedSpendInput) => HostedSpendAdmissionDecision;
  readonly applyStripeEvent: (event: StripeBillingWebhookEvent) => StripeEventApplyResult;
  readonly snapshot: () => HostedBillingLedgerSnapshot;
}

export function parseStripeSignatureHeader(header: string | undefined): ParseStripeSignatureResult {
  if (typeof header !== "string" || header.trim().length === 0) {
    return { ok: false, reason: "Missing Stripe-Signature header." };
  }
  let timestampSec: number | undefined;
  const v1Signatures: string[] = [];
  for (const segment of header.split(",")) {
    const trimmed = segment.trim();
    if (trimmed.length === 0) {
      continue;
    }
    const eqIndex = trimmed.indexOf("=");
    if (eqIndex <= 0) {
      return { ok: false, reason: `Malformed Stripe-Signature segment "${trimmed}".` };
    }
    const key = trimmed.slice(0, eqIndex).trim();
    const value = trimmed.slice(eqIndex + 1).trim();
    if (key === "t") {
      if (!/^\d+$/.test(value)) {
        return { ok: false, reason: "Stripe-Signature timestamp must be a positive integer." };
      }
      const parsed = Number.parseInt(value, 10);
      if (!Number.isSafeInteger(parsed) || parsed <= 0) {
        return { ok: false, reason: "Stripe-Signature timestamp is out of range." };
      }
      if (timestampSec !== undefined) {
        return { ok: false, reason: "Stripe-Signature header contains duplicate timestamp." };
      }
      timestampSec = parsed;
    } else if (key === "v1") {
      if (!HEX_64_RE.test(value)) {
        return { ok: false, reason: "Stripe-Signature v1 digest must be 64 hex characters." };
      }
      v1Signatures.push(value.toLowerCase());
    }
  }
  if (timestampSec === undefined) {
    return { ok: false, reason: "Stripe-Signature header is missing required timestamp (t=)." };
  }
  if (v1Signatures.length === 0) {
    return { ok: false, reason: "Stripe-Signature header is missing required v1 digest (v1=)." };
  }
  return { ok: true, parsed: { timestampSec, v1Signatures } };
}

export function computeStripeWebhookSignature(
  rawBody: string | Uint8Array,
  webhookSecret: string,
  timestampSec: number,
): string {
  const hmac = crypto.createHmac("sha256", webhookSecret);
  hmac.update(`${String(timestampSec)}.`);
  hmac.update(rawBody);
  return hmac.digest("hex");
}

export function buildStripeSignatureHeader(
  rawBody: string | Uint8Array,
  webhookSecret: string,
  timestampSec: number,
): string {
  const digest = computeStripeWebhookSignature(rawBody, webhookSecret, timestampSec);
  return `t=${String(timestampSec)},v1=${digest}`;
}

export function verifyStripeWebhookSignature(
  input: VerifyStripeWebhookInput,
): VerifyStripeWebhookResult {
  const secret = typeof input.webhookSecret === "string" ? input.webhookSecret.trim() : "";
  if (secret.length === 0) {
    return {
      ok: false,
      code: "MISSING_WEBHOOK_SECRET",
      message: "STRIPE_WEBHOOK_SECRET is required to verify Stripe webhooks.",
    };
  }
  const parsed = parseStripeSignatureHeader(input.signatureHeader);
  if (!parsed.ok) {
    return {
      ok: false,
      code: "INVALID_SIGNATURE_HEADER",
      message: parsed.reason,
    };
  }
  const nowSec = input.nowSec ?? Math.floor(Date.now() / 1000);
  const toleranceSec = input.toleranceSec ?? 300;
  const ageSec = nowSec - parsed.parsed.timestampSec;
  if (ageSec > toleranceSec) {
    return {
      ok: false,
      code: "TIMESTAMP_EXPIRED",
      message: `Stripe webhook timestamp expired (${String(ageSec)}s old; tolerance ${String(toleranceSec)}s).`,
    };
  }
  if (ageSec < -toleranceSec) {
    return {
      ok: false,
      code: "TIMESTAMP_FUTURE",
      message: `Stripe webhook timestamp is too far in the future (${String(-ageSec)}s ahead; tolerance ${String(toleranceSec)}s).`,
    };
  }

  const expectedHex = computeStripeWebhookSignature(
    input.rawBody,
    secret,
    parsed.parsed.timestampSec,
  );
  const expectedBytes = Buffer.from(expectedHex, "hex");
  let matchedSignature: string | undefined;
  for (const candidateHex of parsed.parsed.v1Signatures) {
    const candidateBytes = Buffer.from(candidateHex, "hex");
    if (
      candidateBytes.byteLength === expectedBytes.byteLength &&
      crypto.timingSafeEqual(expectedBytes, candidateBytes)
    ) {
      matchedSignature = candidateHex;
    }
  }
  if (matchedSignature === undefined) {
    return {
      ok: false,
      code: "SIGNATURE_MISMATCH",
      message: "Stripe webhook HMAC-SHA256 signature verification failed.",
    };
  }
  return {
    ok: true,
    timestampSec: parsed.parsed.timestampSec,
    matchedSignature,
  };
}

function isPlainRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readStringField(
  record: Readonly<Record<string, unknown>> | undefined,
  key: string,
): string | undefined {
  if (!record) return undefined;
  const val = record[key];
  return typeof val === "string" && val.trim().length > 0 ? val.trim() : undefined;
}

function readNonNegativeIntField(
  record: Readonly<Record<string, unknown>> | undefined,
  key: string,
): number {
  if (!record) return 0;
  const val = record[key];
  if (typeof val !== "number" || !Number.isSafeInteger(val) || val <= 0) {
    return 0;
  }
  return val;
}

function readHeaderCaseInsensitive(
  headers: Readonly<Record<string, string | undefined>>,
  targetName: string,
): string | undefined {
  const lowerTarget = targetName.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === lowerTarget) {
      return value;
    }
  }
  return undefined;
}

function readSettledPaidAmountCents(
  eventType: string,
  obj: Readonly<Record<string, unknown>> | undefined,
): number {
  if (!obj) {
    return 0;
  }
  if (
    eventType === "checkout.session.completed" ||
    eventType === "checkout.session.async_payment_succeeded"
  ) {
    return readNonNegativeIntField(obj, "amount_total");
  }
  if (eventType === "invoice.paid") {
    return readNonNegativeIntField(obj, "amount_paid");
  }
  if (eventType === "payment_intent.succeeded") {
    if ("amount_received" in obj) {
      return readNonNegativeIntField(obj, "amount_received");
    }
    return readNonNegativeIntField(obj, "amount");
  }
  return 0;
}

function resolveUtcDay(utcDay?: string): string {
  if (typeof utcDay === "string" && /^\d{4}-\d{2}-\d{2}$/.test(utcDay)) {
    return utcDay;
  }
  return new Date().toISOString().slice(0, 10);
}

export function parseStripeBillingWebhookEvent(
  rawBody: string,
): { readonly ok: true; readonly event: StripeBillingWebhookEvent } | { readonly ok: false; readonly message: string } {
  const parsed = tryParseJsonRecord(rawBody);
  if (!parsed) {
    return { ok: false, message: "Stripe webhook payload must be a JSON object." };
  }
  const id = readStringField(parsed, "id");
  const type = readStringField(parsed, "type");
  if (!id || !type) {
    return { ok: false, message: "Stripe webhook payload must include non-empty string id and type fields." };
  }
  const dataField = parsed.data;
  const dataObj = isPlainRecord(dataField) && isPlainRecord(dataField.object) ? dataField.object : undefined;
  return {
    ok: true,
    event: {
      id,
      type,
      ...(dataObj ? { data: { object: dataObj } } : {}),
    },
  };
}

export function createHostedBillingLedger(options: {
  readonly config: HostedBillingConfig;
  readonly initialPool?: Partial<NetInflowPoolSnapshot>;
}): HostedBillingLedger {
  let settledInflowCents = Math.max(0, Math.floor(options.initialPool?.settledInflowCents ?? 0));
  let refundedAndDisputedCents = Math.max(0, Math.floor(options.initialPool?.refundedAndDisputedCents ?? 0));
  let spentCents = Math.max(0, Math.floor(options.initialPool?.spentCents ?? 0));
  const dailySpentByKey = new Map<string, number>();
  const processedEventIds = new Set<string>();
  const activePlans = new Map<string, BlueboxPlanId>();
  const rolloverTopUpCents = new Map<string, number>();

  const getPoolSnapshot = (): NetInflowPoolSnapshot => ({
    settledInflowCents,
    refundedAndDisputedCents,
    spentCents,
  });

  const getPoolMetrics = (): NetInflowPoolMetrics =>
    computeNetInflowPoolMetrics(getPoolSnapshot(), {
      disputeReserveBps: options.config.disputeReserveBps,
      disputeReserveMinCents: options.config.disputeReserveMinCents,
    });

  const getProjectDailySpentCents = (projectId: string, utcDay?: string): number => {
    const key = `${projectId}:${resolveUtcDay(utcDay)}`;
    return dailySpentByKey.get(key) ?? 0;
  };

  const authorizeSpend = (input: AuthorizeHostedSpendInput): HostedSpendAdmissionDecision => {
    const day = resolveUtcDay(input.utcDay);
    const key = `${input.projectId}:${day}`;
    const currentDaily = dailySpentByKey.get(key) ?? 0;
    const planId = activePlans.get(input.projectId);
    const decision = evaluateHostedSpendAdmission(options.config, {
      operation: input.operation,
      estimatedCostCents: input.estimatedCostCents,
      projectDailySpentCents: currentDaily,
      pool: getPoolSnapshot(),
      ...(planId ? { planId } : {}),
    });
    if (decision.allowed && decision.billable && input.commit !== false) {
      spentCents += decision.estimatedCostCents;
      dailySpentByKey.set(key, currentDaily + decision.estimatedCostCents);
    }
    return decision;
  };

  const applyStripeEvent = (event: StripeBillingWebhookEvent): StripeEventApplyResult => {
    if (processedEventIds.has(event.id)) {
      return {
        applied: false,
        duplicate: true,
        eventId: event.id,
        eventType: event.type,
        deltaInflowCents: 0,
        deltaDisputeOrRefundCents: 0,
        pool: getPoolMetrics(),
      };
    }
    processedEventIds.add(event.id);
    const obj = event.data?.object;
    const metadata = obj && isPlainRecord(obj.metadata) ? obj.metadata : undefined;
    const projectId =
      readStringField(metadata, "project_id") ??
      readStringField(obj, "client_reference_id") ??
      "default";

    let deltaInflowCents = 0;
    let deltaDisputeOrRefundCents = 0;

    if (
      event.type === "checkout.session.completed" ||
      event.type === "checkout.session.async_payment_succeeded" ||
      event.type === "invoice.paid" ||
      event.type === "payment_intent.succeeded"
    ) {
      const checkoutPaid =
        event.type !== "checkout.session.completed" ||
        readStringField(obj, "payment_status") === "paid";
      if (checkoutPaid) {
        const topUpId = readStringField(metadata, "bluebox_topup_id");
        const planIdRaw = readStringField(metadata, "bluebox_plan_id");
        const pack = topUpId ? getBlueboxTopUpPack(topUpId) : undefined;
        const plan = planIdRaw ? getBlueboxPlan(planIdRaw) : undefined;
        const credited = readSettledPaidAmountCents(event.type, obj);
        if (credited > 0) {
          settledInflowCents += credited;
          deltaInflowCents = credited;
          if (plan) {
            activePlans.set(projectId, plan.id);
          }
          if (pack) {
            rolloverTopUpCents.set(projectId, (rolloverTopUpCents.get(projectId) ?? 0) + credited);
          }
        }
      }
    } else if (event.type === "charge.refunded") {
      const refunded =
        readNonNegativeIntField(obj, "amount_refunded") || readNonNegativeIntField(obj, "amount");
      if (refunded > 0) {
        refundedAndDisputedCents += refunded;
        deltaDisputeOrRefundCents = refunded;
      }
    } else if (
      event.type === "charge.dispute.created" ||
      event.type === "charge.dispute.funds_withdrawn"
    ) {
      const disputed = readNonNegativeIntField(obj, "amount");
      if (disputed > 0) {
        refundedAndDisputedCents += disputed;
        deltaDisputeOrRefundCents = disputed;
      }
    } else if (
      event.type === "charge.dispute.funds_reinstated" ||
      (event.type === "charge.dispute.closed" && readStringField(obj, "status") === "won")
    ) {
      const reinstated = readNonNegativeIntField(obj, "amount");
      if (reinstated > 0) {
        const appliedReinstatement = Math.min(refundedAndDisputedCents, reinstated);
        refundedAndDisputedCents -= appliedReinstatement;
        deltaDisputeOrRefundCents = -appliedReinstatement;
      }
    }

    return {
      applied: deltaInflowCents !== 0 || deltaDisputeOrRefundCents !== 0,
      duplicate: false,
      eventId: event.id,
      eventType: event.type,
      deltaInflowCents,
      deltaDisputeOrRefundCents,
      pool: getPoolMetrics(),
    };
  };

  const snapshot = (): HostedBillingLedgerSnapshot => ({
    mode: options.config.mode,
    hostedBillingEnabled: options.config.hostedBillingEnabled,
    zeroCloudCalls: options.config.zeroCloudCalls,
    pool: getPoolMetrics(),
    processedEventCount: processedEventIds.size,
    activePlans: Object.fromEntries(activePlans.entries()),
    rolloverTopUpCentsByProject: Object.fromEntries(rolloverTopUpCents.entries()),
  });

  return {
    config: options.config,
    getPoolSnapshot,
    getPoolMetrics,
    getProjectDailySpentCents,
    authorizeSpend,
    applyStripeEvent,
    snapshot,
  };
}

export interface HostedBillingHttpHandlerOptions {
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly ledger?: HostedBillingLedger;
  readonly nowSec?: () => number;
}

export function createHostedBillingHttpHandler(
  options?: HostedBillingHttpHandlerOptions,
): {
  readonly config: HostedBillingConfig;
  readonly ledger: HostedBillingLedger;
  readonly handleHttp: (request: RawHttpRequest) => HttpResponseSpec | undefined;
} {
  const env = options?.env ?? process.env;
  const config = options?.ledger?.config ?? resolveHostedBillingConfig(env);
  const ledger = options?.ledger ?? createHostedBillingLedger({ config });

  const handleHttp = (request: RawHttpRequest): HttpResponseSpec | undefined => {
    if (request.pathname === "/api/billing/status") {
      if (request.method !== "GET") {
        return jsonResponse(
          405,
          { error: "method_not_allowed" },
          { ...BILLING_SECURITY_HEADERS, allow: "GET" },
        );
      }
      return jsonResponse(
        200,
        {
          mode: config.mode,
          hostedBillingEnabled: config.hostedBillingEnabled,
          zeroCloudCalls: config.zeroCloudCalls,
          ready: config.ready,
          publicUrl: config.publicUrl,
          stagingUrl: config.stagingUrl,
          guardrails: {
            enforceNetInflowPool: config.enforceNetInflowPool,
            projectDailySpendCapCents: config.projectDailySpendCapCents,
            globalAiKillSwitch: config.globalAiKillSwitch,
            disputeReserveBps: config.disputeReserveBps,
            disputeReserveMinCents: config.disputeReserveMinCents,
            webhookToleranceSeconds: config.webhookToleranceSeconds,
          },
          stripe: {
            secretConfigured: config.stripeSecretConfigured,
            webhookSecretConfigured: config.stripeWebhookSecretConfigured,
            configuredPriceEnvVars: config.configuredPriceEnvVars,
          },
          pool: ledger.getPoolMetrics(),
          plans: BLUEBOX_PLANS,
          topUpPacks: BLUEBOX_TOPUP_PACKS,
          issues: config.issues,
        },
        BILLING_SECURITY_HEADERS,
      );
    }

    if (request.pathname === "/api/billing/webhooks/stripe") {
      if (config.mode !== "hosted") {
        return jsonResponse(
          404,
          {
            error: "hosted_mode_disabled",
            message: "Hosted Stripe webhooks are disabled when BLUEBOX_MODE=local.",
          },
          BILLING_SECURITY_HEADERS,
        );
      }
      if (request.method !== "POST") {
        return jsonResponse(
          405,
          { error: "method_not_allowed" },
          { ...BILLING_SECURITY_HEADERS, allow: "POST" },
        );
      }
      if (Buffer.byteLength(request.rawBody, "utf8") > MAX_STRIPE_WEBHOOK_BODY_BYTES) {
        return jsonResponse(
          413,
          { error: "payload_too_large", message: "Stripe webhook body exceeds 256 KiB limit." },
          BILLING_SECURITY_HEADERS,
        );
      }
      const rawWebhookSecret = env.STRIPE_WEBHOOK_SECRET;
      const webhookSecret =
        typeof rawWebhookSecret === "string" && rawWebhookSecret.trim().length > 0
          ? rawWebhookSecret.trim()
          : undefined;
      if (webhookSecret === undefined) {
        return jsonResponse(
          503,
          {
            error: "webhook_secret_unconfigured",
            message: "STRIPE_WEBHOOK_SECRET must be configured in BLUEBOX_MODE=hosted.",
          },
          BILLING_SECURITY_HEADERS,
        );
      }
      const verified = verifyStripeWebhookSignature({
        rawBody: request.rawBody,
        signatureHeader: readHeaderCaseInsensitive(request.headers, "stripe-signature"),
        webhookSecret,
        nowSec: options?.nowSec ? options.nowSec() : Math.floor(Date.now() / 1000),
        toleranceSec: config.webhookToleranceSeconds,
      });
      if (!verified.ok) {
        return jsonResponse(
          400,
          {
            error: "invalid_stripe_signature",
            code: verified.code,
            message: verified.message,
          },
          BILLING_SECURITY_HEADERS,
        );
      }
      const parsedEvent = parseStripeBillingWebhookEvent(request.rawBody);
      if (!parsedEvent.ok) {
        return jsonResponse(
          400,
          { error: "invalid_webhook_payload", message: parsedEvent.message },
          BILLING_SECURITY_HEADERS,
        );
      }
      const outcome = ledger.applyStripeEvent(parsedEvent.event);
      return jsonResponse(
        200,
        {
          ok: true,
          received: true,
          timestampSec: verified.timestampSec,
          ...outcome,
        },
        BILLING_SECURITY_HEADERS,
      );
    }

    return undefined;
  };

  return { config, ledger, handleHttp };
}
