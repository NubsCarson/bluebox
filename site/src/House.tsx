import "./house.css";
import { Component, lazy, Suspense, useCallback, useRef, useState, useSyncExternalStore, type CSSProperties, type MouseEvent, type ReactNode } from "react";
import { whenQuiet } from "./clock.ts";
import { fetched } from "./fetched.ts";
import { Go } from "./Go.tsx";
import { Blue } from "./Handset.tsx";
import { isOfTheApp, KEYS, pageOf, pageOfKey, roomOf, type PageInfo } from "./pages.ts";
import type { World } from "./phone/scenes.ts";
import { Plain } from "./Plain.tsx";
import { go, goBack, href, pathOf, placeNow } from "./place.ts";
import type { House as ForRoom } from "./room.ts";
import { loadRoom, ROOM_IDS } from "./rooms.ts";
import { live, sound, useSound } from "./sound.ts";
import { Flag, useTold } from "./told.ts";
import { useHandset } from "./useHandset.ts";
import { Walk } from "./walk.ts";

const KEYPAD_MS = 8000;
const loadPhone = fetched(() => Promise.all([import("./phone/Phone.tsx"), import("./phone/scenes.ts")]).then(([made]) => made), KEYPAD_MS);
const OPEN = { phone: lazy(loadPhone) };
const door = (id: string) => lazy(() => loadRoom(id));
const ROOMS = Object.fromEntries(ROOM_IDS.map((id) => [id, door(id)]));

if (typeof window !== "undefined") {
  const entry = pageOf(placeNow().path);
  (entry.kind === "phone" ? loadPhone() : loadRoom(roomOf(entry))).catch(() => undefined);
}

function Settled({ tell }: { readonly tell: () => void }) {
  const stands = useCallback(
    (mark: HTMLElement | null) => {
      if (mark) tell();
    },
    [tell],
  );
  return <i ref={stands} hidden />;
}
class Walls extends Component<{ readonly children: ReactNode; readonly say?: string; readonly fell: () => void }, { readonly fell: boolean }> {
  override state = { fell: false };
  static getDerivedStateFromError() {
    return { fell: true };
  }
  override componentDidCatch(error: unknown) {
    reportError(error);
    this.props.fell();
  }
  override render() {
    const { children, say } = this.props;
    if (!this.state.fell) return children;
    return say ? <p className="bb-fell">{say}</p> : null;
  }
}

function nameIt({ about, kind, title }: PageInfo) {
  if (kind === "paper") return;
  document.title = title;
  const known = document.querySelector<HTMLMetaElement>('meta[name="description"]');
  const meta = known ?? Object.assign(document.createElement("meta"), { name: "description" });
  if (!known) document.head.append(meta);
  meta.content = about;
}

export default function House() {
  const isOn = useSound() !== "off";
  const [first] = useState(() => pageOf(placeNow().path));
  const isPhone = first.kind === "phone";
  const [room, setRoom] = useState(() => (isPhone ? null : roomOf(first)));
  const [resting] = useState(() => new Flag(isPhone));
  const [covered, setCovered] = useState(isPhone);
  const [lifted] = useState(() => new Flag(isPhone));
  const [wanted, setWanted] = useState(isPhone);
  const [up, setUp] = useState(false);
  const [plain, setPlain] = useState(false);
  const [tries, setTries] = useState(0);
  const [world, setWorld] = useState<World | null>(null);
  const [ring, setRing] = useState(false);
  const [want] = useState(() => () => setWanted(true));
  const [askAgain] = useState(() => () => {
    OPEN.phone = lazy(loadPhone);
    setTries((last) => last + 1);
  });
  const handsetRef = useRef<HTMLButtonElement>(null);
  const [lamp] = useState(() => (level: number) => handsetRef.current?.style.setProperty("--lamp", String(level)));
  const [enter] = useState(() => (id: string) => {
    lamp(0);
    setRoom(id);
  });
  const [walk] = useState(() => new Walk(first, { named: nameIt, room: enter, over: resting.set, covered: setCovered, lifted: lifted.set, wanted: want, again: askAgain, plain: setPlain, world: setWorld, ring: setRing, up: () => setUp(true) }));
  const place = useSyncExternalStore(walk.follow, placeNow, placeNow);
  const page = pageOf(place.path);
  const isOver = useTold(resting);
  const isLifted = useTold(lifted);
  const holdHandset = useHandset(handsetRef, walk, isLifted);
  const [warm] = useState(() => (house: HTMLElement | null) => {
    if (!house) return;
    return whenQuiet(2600, 3000, () => {
      want();
      sound.ready();
    });
  });

  const onClick = (event: MouseEvent) => {
    const target = event.target as HTMLElement;
    if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = target.closest<HTMLAnchorElement>("a[href]");
    if (!link || link.target || link.getAttribute("href")?.startsWith("#") || link.dataset.key) return;
    const to = pathOf(link.href);
    if (to === null || isOfTheApp(to) || /\.\w+$/.test(to) || (to === place.path && new URL(link.href).hash)) return;
    event.preventDefault();
    const { how } = link.dataset;
    if (how) sound.natural();
    go(to, how);
  };

  const [forRoom] = useState<ForRoom>(() => ({ natural: () => sound.natural(), stand: walk.standsAt, ring: setRing, lamp, sound: live, resting, lifted }));

  const open = place.menu || page.kind === "phone";
  const Room = room ? ROOMS[room] : null;
  const Phone = OPEN.phone;
  const look = world && (isOver || open) ? ({ "--ink": world.ink, "--under": world.under } as CSSProperties) : room === "/blog" ? ({ "--ink": "var(--bb-black)", "--under": "var(--bb-yellow)" } as CSSProperties) : undefined;

  return (
    <div ref={warm} className="bb" style={look} data-room={room ?? undefined} data-open={open || undefined} onClickCapture={onClick}>
      <header className="bb-bar">
        <div className="bb-ways">
          {open || page.path === "/" ? null : (
            <button type="button" className="bb-back" aria-label="Back" onClick={goBack}>
              <Arrow />
            </button>
          )}
          <a className="bb-brand" href={href("/")} aria-label="bluebox, the front page">
            <Mark />
            <span>bluebox</span>
          </a>
        </div>
        <p className="bb-hint" aria-hidden={!open}>
          {open ? "Press a key. Or don't." : null}
        </p>
        <div className="bb-switches">
          {open ? (
            <a className="bb-bar-link" href="https://docs.blueboxphone.com">
              Docs
            </a>
          ) : (
            <Go small />
          )}
          <button type="button" className="bb-sound" aria-pressed={isOn} aria-label="Sound" onClick={() => sound.set(!isOn)}>
            <Speaker on={isOn} />
            <span aria-hidden>{isOn ? "Sound on" : "Sound off"}</span>
          </button>
          <button ref={walk.holdMenu} type="button" aria-expanded={open} onClick={(event) => walk.toggleMenu(event.currentTarget)}>
            {open ? "Hang up" : "Menu"}
          </button>
        </div>
      </header>

      {plain && open ? <Plain page={page} menu={place.menu} /> : null}
      {page.words && !place.menu && !plain ? (
        <main key={page.path} className={up ? "bb-only" : "bb-early"}>
          <h1>{page.words[0]}</h1>
          {page.words.slice(1).map((words) => (
            <p key={words}>{words}</p>
          ))}
          <noscript>
            <p>{page.path === "/get" ? "The field for your email needs JavaScript, and so does the phone. These can be read without it:" : "The phone needs JavaScript. These can be read without it:"}</p>
            <nav aria-label="Menu">
              {KEYS.map(({ key, name }) => {
                const to = pageOfKey(key);
                return to && to.path !== page.path ? (
                  <a key={key} href={href(to.path)}>
                    {name}
                  </a>
                ) : null;
              })}
              <a href="https://docs.blueboxphone.com">Docs</a>
            </nav>
          </noscript>
        </main>
      ) : null}

      <div ref={walk.holdWalls} className="bb-room" tabIndex={-1} inert={isOver} data-covered={covered || undefined} data-lifted={isLifted || undefined}>
        {Room ? (
          <Walls key={room} say="This room fell down. The phone still works." fell={() => {
              if (room) ROOMS[room] = door(room);
              walk.roomFell();
            }}>
            <Suspense>
              <Room house={forRoom} />
              <Settled tell={walk.roomIsUp} />
            </Suspense>
          </Walls>
        ) : null}
      </div>

      <button ref={holdHandset} type="button" className="bb-handset" data-away="" data-ring={ring || undefined} aria-label="The blue phone: opens the menu" onClick={(event) => walk.toggleMenu(event.currentTarget)} inert={isLifted}>
        <span className="bb-shade" aria-hidden />
        <Blue />
      </button>

      {wanted ? (
        <Walls key={tries} fell={walk.phoneFell}>
          <Suspense>
            <Phone ref={walk.holdPhone} menu={place.menu} onPress={walk.dial} onInk={setWorld} />
            <Settled tell={walk.phoneIsUp} />
          </Suspense>
        </Walls>
      ) : null}
    </div>
  );
}

const Arrow = () => (
  <svg viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M20 12H4.500M11 5l-7 7 7 7" />
  </svg>
);
const Mark = () => (
  <svg viewBox="0 0 32 32" aria-hidden>
    <rect width="32" height="32" rx="9" />
    {[9, 16, 23].flatMap((y) => [9, 16, 23].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="2.5" />))}
  </svg>
);
const Speaker = ({ on }: { readonly on: boolean }) => (
  <svg viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.500z" fill="currentColor" />
    {on ? <path d="M15.500 9a4.200 4.200 0 0 1 0 6M18.300 6.200a8.200 8.200 0 0 1 0 11.600" /> : <path d="M16 9.500l5 5M21 9.500l-5 5" />}
  </svg>
);
