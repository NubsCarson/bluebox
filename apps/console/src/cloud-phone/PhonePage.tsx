// spec/cloud/money.md, "Story: Pay first, then use"; spec/call/index.md, "Story: Hear at once who calls and why, and read in one sentence what came out"
import type { PageProps } from "../pages.ts";
import "./cloud-phone.css";
import { CloudPhoneApp } from "./CloudPhoneApp.tsx";

export default function PhonePage({ address }: PageProps) {
  return <CloudPhoneApp address={address} />;
}
