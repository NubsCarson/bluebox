// spec/console/index.md, "Story: Start calling as myself from any page"
import { startsAt, type Place, type Start } from "../../gen/console.ts";
import { hostedAddress } from "../place.ts";

export interface StartLink {
  readonly start: Start;
  readonly href: string;
  readonly label: string;
  readonly invite: string;
}

const LABELS: Readonly<Record<Start, string>> = {
  OpenControlPanel: "Dashboard",
  SignInHere: "Sign In",
  SignInAtHosted: "Sign In",
  SeePrices: "See prices",
};

const INVITES: Readonly<Record<Start, string>> = {
  OpenControlPanel: "Try For Free",
  SignInHere: "Try For Free",
  SignInAtHosted: "Try For Free",
  SeePrices: "See prices",
};

export function startLink(place: Place, hosted: string | undefined = hostedAddress()): StartLink {
  const start = startsAt(place, hosted !== undefined);
  const href =
    start === "OpenControlPanel"
      ? "/console"
      : start === "SignInHere"
        ? "/sign-in?next=/calls"
        : start === "SignInAtHosted" && hosted !== undefined
          ? `${hosted}/sign-in?next=/calls`
          : "/#pricing";
  return { start, href, label: LABELS[start], invite: INVITES[start] };
}
