// spec/cloud/money.md, "Story: Pay first, then use"; spec/cloud/desk.md, "Story: Stop everything with one switch"
import type { OfferView, WalletView } from "@bluebox/core";
import { Alert } from "@repo/ui";

export function WalletNotices({ money, offer }: { readonly money: WalletView; readonly offer: OfferView }) {
  return (
    <>
      {offer.stopped ? (
        <Alert variant="warn">Work is stopped for everybody right now. Nothing is charged, and your money stays.</Alert>
      ) : null}
      {money.stopped ? (
        <Alert variant="warn">You stopped all work. Nothing runs and nothing is charged until you allow it again.</Alert>
      ) : null}
      {money.disputed ? (
        <Alert variant="destructive">
          A payment is disputed at your bank. Its money is out of your balance and no work runs until that is settled.
        </Alert>
      ) : money.frozen ? (
        <Alert variant="destructive">
          This account is on hold. No work runs.{" "}
          {offer.supportEmail === null ? null : (
            <>
              Write to <a href={`mailto:${offer.supportEmail}`}>{offer.supportEmail}</a> to find out why.
            </>
          )}
        </Alert>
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
