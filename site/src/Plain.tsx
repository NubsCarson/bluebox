import { useRef } from "react";
import { AgentLine } from "./AgentLine.tsx";
import { InLine } from "./InLine.tsx";
import { useMyPlace } from "./line.ts";
import { KEYS, pageOfKey, type PageInfo } from "./pages.ts";
import { href } from "./place.ts";
import { AGENT_LINE, AGENT_NEEDS, AGENT_SAYS, IS_OPEN } from "./today.ts";

const IN_THE_BOX = new Set(IS_OPEN ? [AGENT_SAYS, AGENT_LINE, AGENT_NEEDS] : []);

const take = (page: HTMLElement | null | undefined) => page?.focus({ preventScroll: true });
const arrive = (title: HTMLElement | null) => void take(title?.closest("main"));

export function Plain({ page, menu }: { readonly page: PageInfo; readonly menu: boolean }) {
  const isIn = useMyPlace() !== "";
  const [title, ...words] = (!menu && page.words) || ["Thank you for not calling."];
  const isLine = !menu && page.path === "/get";
  const pageRef = useRef<HTMLElement>(null);
  return (
    <main ref={pageRef} tabIndex={-1} className="bb-plain">
      <div>
        <div className="bb-dead" role="status">
          <p>The phone is dead. The words still work.</p>
          <button type="button" onClick={() => location.reload()}>
            Load again
          </button>
        </div>
        <h1 key={`${page.path} ${menu ? "menu" : ""}`} ref={arrive}>{isLine && isIn ? "You are in line." : title}</h1>
        {isLine ? <InLine ref={null} done={() => take(pageRef.current)} /> : null}
        {AgentLine && !menu && (isLine || page.path === "/how") ? <AgentLine /> : null}
        {isLine && isIn ? null : words.filter((said) => !IN_THE_BOX.has(said)).map((said) => <p key={said}>{said}</p>)}
        <nav aria-label="Menu">
          {KEYS.map(({ key, name }) => {
            const to = pageOfKey(key);
            return to ? (
              <a key={key} href={href(to.path)} aria-current={!menu && to.path === page.path ? "page" : undefined}>
                {name}
              </a>
            ) : null;
          })}
          <a href="https://docs.blueboxphone.com">Docs</a>
        </nav>
      </div>
    </main>
  );
}
