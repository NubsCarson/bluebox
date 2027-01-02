import { Fragment, useCallback, useRef, useState } from "react";

import { Go } from "../../Go.tsx";
import { FIRST_CALL } from "../../pages.ts";
import { href } from "../../place.ts";
import type { House } from "../../room.ts";
import { IS_OPEN } from "../../today.ts";
import { follow, useTold } from "../../told.ts";
import { JOKES, SAY } from "./jokes.ts";
import { Pile, type Said } from "./pile.ts";
import { NoWebGL } from "./render.ts";
import "./pile.css";

const LINE = ["Tell Bluebox what you need.", "It calls, talks in your voice, and tells you what they said."] as const;
const FACTS = [IS_OPEN ? FIRST_CALL[0] : `${FIRST_CALL[0]} Not open yet.`] as const;

function shrink(p: HTMLParagraphElement | null) {
  if (!p?.firstChild) return;
  const range = document.createRange();
  range.selectNodeContents(p);
  p.style.width = `${Math.ceil(range.getBoundingClientRect().width) + 1}px`;
}

export default function Front({ house }: { readonly house: House }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const speechRef = useRef<HTMLDivElement>(null);
  const pillsRef = useRef<HTMLElement[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const [play, setPlay] = useState<Pile | null>(null);
  const [said, setSaid] = useState<Said>(null);
  const [told, setTold] = useState("");
  const [over, setOver] = useState(false);
  const [plain, setPlain] = useState(false);
  const [wrote, setWrote] = useState(false);
  const isLifted = useTold(house.lifted);

  const show = useCallback((stage: HTMLElement | null) => {
    const [canvas, strip, speech, input] = [canvasRef.current, stripRef.current, speechRef.current, inputRef.current];
    if (!stage || !canvas || !strip || !speech || !input) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
    let now: Pile | null = null;
    let leave: (() => void)[] = [];
    const end = () => {
      for (const each of leave) each();
      leave = [];
      now?.destroy();
      now = null;
    };
    const begin = () => {
      end();
      try {
        const pile = new Pile(
          { stage, canvas, strip, speech, input, pills: pillsRef.current },
          { say: setSaid, tell: setTold, end: setOver, wrote: () => setWrote(true), broken: () => setPlain(true) },
          calm.matches,
        );
        now = pile;
        leave = [follow(house.resting, (on) => pile.sleep(on)), follow(house.lifted, (up) => pile.lift(up)), follow(house.sound, () => pile.hear())];
      } catch (error) {
        if (!(error instanceof NoWebGL)) reportError(error);
        setPlain(true);
      }
      setPlay(now);
    };
    begin();
    calm.addEventListener("change", begin);
    house.stand(() => {
      const at = now?.where;
      const box = canvas.getBoundingClientRect();
      return at ? { x: box.left + at.x, y: box.top + at.y, w: at.hx * 2, a: at.a, drawn: true } : null;
    });
    return () => {
      calm.removeEventListener("change", begin);
      end();
    };
  }, [house]);

  return (
    <main ref={show} className="pile" data-in-house="" data-plain={plain || undefined} data-early={(!plain && !play) || undefined}>
      <canvas ref={canvasRef} aria-hidden="true" />
      <h1 className={plain ? "plain-title" : play ? "bb-only" : "early-title"}>Never make a phone call again.</h1>
      <p className="bb-only">The calls you have been putting off lie on the headline and press it flat: the gym, the dentist, the vet, the landlord, the insurance. Throw one at the blue phone. Bluebox makes the call, from your own number, says for whom it calls, and comes back with the answer. If they ask, it says it&apos;s an AI. Only your mother you call yourself.</p>
      <div ref={speechRef} className="speech" data-who={said?.who} data-on={said && !isLifted ? "" : undefined} aria-live="polite">
        {said ? <p key={said.text} ref={shrink}>{said.text}</p> : null}
        {said?.hang ? (
          <button type="button" className="hang" onClick={() => play?.hangUp()}>
            Hang up
          </button>
        ) : null}
        {said?.door ? (
          <a className="hang" data-door="" data-how="why" href={href("/call")}>
            Hear it
          </a>
        ) : null}
      </div>
      <div className="pills" role="group" aria-label="Calls you have been putting off. Press one and the phone makes it.">
        {JOKES.map((joke, i) => (
          <button
            key={joke.id}
            type="button"
            ref={(el) => {
              if (el) pillsRef.current[i] = el;
            }}
            aria-label={plain ? undefined : joke.label || SAY.dread}
            hidden={!plain || joke.kind === "own" || joke.kind === "jaw"}
            data-kind={joke.kind}
            style={plain ? { background: `rgb(${joke.glass.map((v) => Math.round(v * 150)).join(" ")})` } : undefined}
            onClick={(e) => {
              if (plain) e.currentTarget.textContent = joke.done[0] ? joke.done.join(" ").trim() : SAY.mom;
            }}
          >
            {plain ? joke.label : null}
          </button>
        ))}
      </div>
      <input ref={inputRef} hidden type="text" className="own" maxLength={24} placeholder={SAY.dread} aria-label="The call you dread" autoComplete="off" autoCapitalize="none" spellCheck={false} enterKeyHint="go" />
      <p className="bb-only" aria-live="polite">
        {told}
      </p>
      <div ref={stripRef} className="strip">
        <div className="says">
          <p>
            <span>{LINE[0]}</span> <span>{LINE[1]}</span>
          </p>
          <p className="facts">
            {FACTS.map((fact) => (
              <Fragment key={fact}>
                <span>{fact}</span>{" "}
              </Fragment>
            ))}
            <a className="docs-link" href="https://docs.blueboxphone.com">
              Docs
            </a>
          </p>
        </div>
        <div className="does">
          {plain ? null : over ? (
            <button type="button" className="again" onClick={() => play?.start()}>
              Put it all off again
            </button>
          ) : (
            <button type="button" className="again" onClick={() => play?.mine()}>
              {wrote ? "Throw another" : "Throw your own"}
            </button>
          )}
          <div className="actions">
            <a className="bb-voice" href="https://app.blueboxphone.com/voice">
              Use your voice
            </a>
            <Go />
          </div>
        </div>
      </div>
    </main>
  );
}
