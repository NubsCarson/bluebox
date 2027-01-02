// spec/console/calls.md, "Story: See at once what Bluebox does for me"
import { LinkButton } from "./parts.tsx";
import { Handset, PhoneStage } from "./PhoneStage.tsx";

export default function NotFoundPage() {
  return (
    <PhoneStage room="red" way={["/sign-in", "Sign in"]}>
      <div data-ph="step">
        <div data-ph="middle">
          <h1 data-ph="big">
            Wrong number.
            <Handset offHook />
          </h1>
        </div>
        <div data-ph="foot">
          <div data-ph="small">
            <p>404. Nobody picked up at this address. We let it ring four times, and even our AI didn&apos;t leave a message.</p>
          </div>
          <div data-ph="key">
            <LinkButton href="/" strong size="lg">
              Back to Bluebox
            </LinkButton>
          </div>
        </div>
      </div>
    </PhoneStage>
  );
}
