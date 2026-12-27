import type { AccountView, DeskView, WalletView } from "@bluebox/core";
import { useState, useTransition } from "react";
import { createResource } from "../resource.ts";
import { callCloud, type Reply, type Sending } from "./client.ts";
import type { CloudCalls } from "@bluebox/core";

export const account = createResource<Reply<AccountView> | null>(null, (signal) =>
  callCloud("GET /api/cloud/account", { signal }),
);
export const wallet = createResource<Reply<WalletView> | null>(null, (signal) =>
  callCloud("GET /api/cloud/wallet", { signal }),
);
export const desk = createResource<Reply<DeskView> | null>(null, (signal) => callCloud("GET /api/cloud/desk", { signal }));

export function showAccount(gives: AccountView): void {
  account.set({ ok: true, gives });
}

export function showWallet(gives: WalletView): void {
  wallet.set({ ok: true, gives });
}

export function showDesk(gives: DeskView): void {
  desk.set({ ok: true, gives });
}

export interface Work {
  readonly busy: boolean;
  readonly problem: string;
  readonly run: <K extends keyof CloudCalls>(name: K, sending: Sending<K>, then: (gives: CloudCalls[K]["gives"]) => void) => void;
  readonly attempt: (job: () => Promise<string>) => void;
}

export function useWork(): Work {
  const [busy, start] = useTransition();
  const [problem, setProblem] = useState("");

  const attempt: Work["attempt"] = (job) => {
    start(async () => {
      setProblem("");
      setProblem(await job());
    });
  };

  return {
    busy,
    problem,
    attempt,
    run: (name, sending, then) => {
      attempt(async () => {
        const reply = await callCloud(name, sending);
        if (!reply.ok) return reply.refusal.message;
        then(reply.gives);
        return "";
      });
    },
  };
}
