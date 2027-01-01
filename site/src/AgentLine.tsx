import "./line.css";
import { useId, useRef, useState } from "react";
import { AGENT_LINE, AGENT_NEEDS, AGENT_SAYS, IS_OPEN } from "./today.ts";

function Line() {
  const [said, setSaid] = useState("");
  const lineRef = useRef<HTMLInputElement>(null);
  const id = useId();
  const copy = async () => {
    lineRef.current?.select();
    const isCopied = await navigator.clipboard.writeText(AGENT_LINE).then(
      () => true,
      () => false,
    );
    setSaid(isCopied ? "Copied. Paste it into the chat with your agent." : "Your browser did not copy it. The line is marked, copy it yourself.");
  };
  return (
    <div className="bb-form bb-agent">
      <label htmlFor={id}>{AGENT_SAYS}</label>
      <div className="bb-field">
        <input ref={lineRef} id={id} type="text" readOnly value={AGENT_LINE} spellCheck={false} aria-describedby={`${id}-said`} onFocus={(event) => event.currentTarget.select()} />
        <button type="button" onClick={() => void copy()}>
          Copy
        </button>
      </div>
      <p id={`${id}-said`} role="status" className="bb-kept" data-said={said === "" ? undefined : ""}>
        {said || AGENT_NEEDS}
      </p>
    </div>
  );
}

export const AgentLine = IS_OPEN ? Line : null;
