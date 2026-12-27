// spec/cloud/money.md, "Story: Pay first, then use"
import type { WalletView } from "@bluebox/core";
import { Alert } from "@repo/ui";

export function WalletNotices({ money }: { readonly money: WalletView }) {
  return (
    <>
      {money.stopped ? (
        <Alert variant="warn">You stopped all work. Nothing runs and nothing is charged until you allow it again.</Alert>
      ) : null}
      {money.disputed ? (
        <Alert variant="destructive">
          A payment is disputed at your bank. Its money is out of your balance and no work runs until that is settled.
        </Alert>
      ) : money.frozen ? (
        <Alert variant="destructive">This account is on hold. No work runs. Write to us to find out why.</Alert>
      ) : null}
      {money.left < 0 ? (
        <Alert variant="destructive">
          More was used than is paid for after a refund or dispute.
          {money.frozen || money.disputed ? "" : " Add money to go on."}
        </Alert>
      ) : null}
    </>
  );
}
