// spec/console/index.md, "Story: Choose between running Bluebox myself and paying for hosting"
import type { OfferView } from "@bluebox/core";
import { placeOf, type Place } from "../gen/console.ts";
import { callCloud } from "./cloud/client.ts";
import { createResource } from "./resource.ts";
import { withTimeout } from "./timeout.ts";

export interface Surroundings {
  readonly place: Place;
  readonly settled: boolean;
  readonly live: boolean;
  readonly linked: boolean;
  readonly offer: OfferView | null;
}

const PROBE_TIMEOUT_MS = 5_000;
const NOT_KNOWN_YET: Surroundings = { place: "OwnComputer", settled: false, live: false, linked: false, offer: null };

function isKnownPublicAddress(host: string): boolean {
  return (
    host === "blueboxphone.com" ||
    host.endsWith(".blueboxphone.com") ||
    host.endsWith(".pages.dev") ||
    host.endsWith(".workers.dev") ||
    host.endsWith(".github.io")
  );
}

async function askBluebox(signal: AbortSignal): Promise<Pick<Surroundings, "live" | "linked">> {
  try {
    const response = await fetch("/api/console/snapshot", {
      headers: { accept: "application/json" },
      signal: withTimeout(signal, PROBE_TIMEOUT_MS) ?? null,
    });
    const body = response.ok ? ((await response.json()) as unknown) : null;
    const live = typeof body === "object" && body !== null && "mode" in body && body.mode === "live";
    return { live, linked: live && "link" in body && body.link !== null };
  } catch {
    return { live: false, linked: false };
  }
}

async function lookAround(signal: AbortSignal): Promise<Surroundings> {
  const { protocol, hostname } = window.location;
  if (protocol !== "http:" && protocol !== "https:") {
    return { ...NOT_KNOWN_YET, settled: true };
  }
  const knownPublic = isKnownPublicAddress(hostname.toLowerCase());
  const { live, linked } = knownPublic ? NOT_KNOWN_YET : await askBluebox(signal);
  const asked = live ? undefined : await callCloud("GET /api/cloud/offer", { signal });
  const offer = asked?.ok === true ? asked.gives : null;
  return { place: placeOf(live, offer !== null, knownPublic), settled: true, live, linked, offer };
}

export const surroundings = createResource(NOT_KNOWN_YET, lookAround);

export function hostedAddress(): string | undefined {
  const raw: unknown = import.meta.env.VITE_BLUEBOX_HOSTED_URL;
  return typeof raw === "string" && URL.canParse(raw) && new URL(raw).protocol === "https:" ? new URL(raw).origin : undefined;
}
