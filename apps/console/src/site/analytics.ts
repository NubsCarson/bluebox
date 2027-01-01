// spec/console/index.md, "Story: Start calling as myself from any page / Visits are counted only on the public pages, and never against a person's wish"
import { countsVisits, type Place } from "../../gen/console.ts";

interface Counted {
  dataLayer?: ArrayLike<unknown>[];
}

const MEASUREMENT_ID = /^G-[A-Z0-9]{4,20}$/;

export function measurementId(): string | undefined {
  const raw: unknown = import.meta.env.VITE_GA_MEASUREMENT_ID;
  return typeof raw === "string" && MEASUREMENT_ID.test(raw) ? raw : undefined;
}

function askedNotToBeTracked(): boolean {
  const nav = navigator as Navigator & { readonly globalPrivacyControl?: boolean };
  return nav.globalPrivacyControl === true || nav.doNotTrack === "1";
}

function push(..._entry: readonly unknown[]): void {
  const counted = window as Counted;
  counted.dataLayer ??= [];
  // eslint-disable-next-line prefer-rest-params -- Google's tag reads only the arguments object and drops an array without a word
  counted.dataLayer.push(arguments);
}

let counting = false;

export function countVisits(place: Place, anyoneMayReadThePage: boolean): boolean {
  const id = measurementId();
  if (counting || id === undefined || !countsVisits(place, anyoneMayReadThePage, id !== undefined, askedNotToBeTracked())) return counting;
  counting = true;
  push("consent", "default", {
    ad_storage: "denied",
    ad_user_data: "denied",
    ad_personalization: "denied",
    analytics_storage: "granted",
  });
  push("js", new Date());
  push("config", id);
  const script = document.createElement("script");
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${id}`;
  document.head.append(script);
  return counting;
}

export function count(event: string, details: Readonly<Record<string, string>> = {}): void {
  if (counting) push("event", event, details);
}
