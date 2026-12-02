import { cn, focusRing } from "@repo/ui";
import {
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { playMfToneBurst } from "./mfTone.ts";

export type ColorSchemePreference = "system" | "light" | "dark";

export function trackSpotlight(event: PointerEvent<HTMLElement>): void {
  const rect = event.currentTarget.getBoundingClientRect();
  event.currentTarget.style.setProperty("--mx", `${String(Math.round(event.clientX - rect.left))}px`);
  event.currentTarget.style.setProperty("--my", `${String(Math.round(event.clientY - rect.top))}px`);
}

function readStoredScheme(): ColorSchemePreference {
  if (typeof window === "undefined") return "system";
  try {
    const val = window.localStorage.getItem("color-scheme");
    if (val === "light" || val === "dark") return val;
  } catch {
    return "system";
  }
  return "system";
}

function readSystemDark(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function applySchemeToDocument(pref: ColorSchemePreference): void {
  if (typeof document === "undefined") return;
  const meta = document.querySelector('meta[name="color-scheme"]');
  const content = pref === "system" ? "light dark" : pref;
  if (meta !== null) {
    meta.setAttribute("content", content);
  }
  document.documentElement.classList.remove("light", "dark");
  if (pref === "light" || pref === "dark") {
    document.documentElement.classList.add(pref);
  }
}

interface SchemeSnapshot {
  readonly pref: ColorSchemePreference;
  readonly systemDark: boolean;
}

const schemeListeners = new Set<() => void>();
let currentSchemeSnapshot: SchemeSnapshot = { pref: "system", systemDark: false };

function refreshSchemeSnapshot(): void {
  const pref = readStoredScheme();
  const systemDark = readSystemDark();
  applySchemeToDocument(pref);
  if (currentSchemeSnapshot.pref !== pref || currentSchemeSnapshot.systemDark !== systemDark) {
    currentSchemeSnapshot = { pref, systemDark };
    for (const listener of schemeListeners) listener();
  }
}

function persistSchemePreference(pref: ColorSchemePreference): void {
  applySchemeToDocument(pref);
  if (typeof window !== "undefined") {
    try {
      if (pref === "system") {
        window.localStorage.removeItem("color-scheme");
      } else {
        window.localStorage.setItem("color-scheme", pref);
      }
    } catch {
      return;
    }
  }
  const systemDark = readSystemDark();
  currentSchemeSnapshot = { pref, systemDark };
  for (const listener of schemeListeners) listener();
}

function subscribeScheme(listener: () => void): () => void {
  schemeListeners.add(listener);
  if (typeof window === "undefined") {
    return () => {
      schemeListeners.delete(listener);
    };
  }
  refreshSchemeSnapshot();
  const onStorage = (event: StorageEvent) => {
    if (event.key === "color-scheme" || event.key === null) {
      refreshSchemeSnapshot();
    }
  };
  window.addEventListener("storage", onStorage);
  let mql: MediaQueryList | null = null;
  const onMedia = () => {
    refreshSchemeSnapshot();
  };
  if (typeof window.matchMedia === "function") {
    mql = window.matchMedia("(prefers-color-scheme: dark)");
    mql.addEventListener("change", onMedia);
  }
  return () => {
    schemeListeners.delete(listener);
    window.removeEventListener("storage", onStorage);
    mql?.removeEventListener("change", onMedia);
  };
}

const SERVER_SCHEME_SNAPSHOT: SchemeSnapshot = { pref: "system", systemDark: false };

function getSchemeSnapshot(): SchemeSnapshot {
  return currentSchemeSnapshot;
}

function getServerSchemeSnapshot(): SchemeSnapshot {
  return SERVER_SCHEME_SNAPSHOT;
}

function useColorScheme(): SchemeSnapshot {
  return useSyncExternalStore(subscribeScheme, getSchemeSnapshot, getServerSchemeSnapshot);
}

export function BlueboxMark({ className }: { readonly className: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" shapeRendering="crispEdges" className={className}>
      <rect x="6" y="3" width="14" height="19" className="fill-foreground" />
      <rect x="4" y="1" width="14" height="19" className="fill-info stroke-foreground" strokeWidth="1.5" />
      <rect x="6" y="4" width="1.5" height="1.5" className="fill-primary-foreground" />
      <rect x="8.5" y="4" width="1.5" height="1.5" className="fill-primary-foreground" />
      <rect x="13.5" y="3.5" width="2" height="2" className="fill-destructive" />
      <rect x="9" y="7" width="4" height="2" className="fill-primary-foreground" />
      <rect x="6.5" y="10.5" width="2.2" height="2" className="fill-card" />
      <rect x="9.9" y="10.5" width="2.2" height="2" className="fill-card" />
      <rect x="13.3" y="10.5" width="2.2" height="2" className="fill-card" />
      <rect x="6.5" y="13.5" width="2.2" height="2" className="fill-card" />
      <rect x="9.9" y="13.5" width="2.2" height="2" className="fill-card" />
      <rect x="13.3" y="13.5" width="2.2" height="2" className="fill-card" />
      <rect x="6.5" y="16.5" width="2.2" height="2" className="fill-foreground" />
      <rect x="9.9" y="16.5" width="2.2" height="2" className="fill-card" />
      <rect x="13.3" y="16.5" width="2.2" height="2" className="fill-foreground" />
    </svg>
  );
}

function MacHardDiskIcon({ className }: { readonly className: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 32 32" fill="none" shapeRendering="crispEdges" className={className}>
      <rect x="5" y="10" width="24" height="14" className="fill-foreground" />
      <rect x="3" y="8" width="24" height="14" className="fill-card stroke-foreground" strokeWidth="2" />
      <rect x="6" y="17" width="18" height="2" className="fill-foreground" />
      <rect x="21" y="12" width="3" height="2" className="fill-ok" />
    </svg>
  );
}

function MacControlPanelIcon({ className }: { readonly className: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 32 32" fill="none" shapeRendering="crispEdges" className={className}>
      <rect x="6" y="5" width="22" height="24" className="fill-foreground" />
      <rect x="4" y="3" width="22" height="24" className="fill-card stroke-foreground" strokeWidth="2" />
      <rect x="9" y="7" width="2" height="16" className="fill-foreground" />
      <rect x="14" y="7" width="2" height="16" className="fill-foreground" />
      <rect x="19" y="7" width="2" height="16" className="fill-foreground" />
      <rect x="7" y="10" width="6" height="3" className="fill-info stroke-foreground" strokeWidth="1" />
      <rect x="12" y="16" width="6" height="3" className="fill-card stroke-foreground" strokeWidth="1" />
      <rect x="17" y="12" width="6" height="3" className="fill-ok stroke-foreground" strokeWidth="1" />
    </svg>
  );
}

function MacDocIcon({ className }: { readonly className: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 32 32" fill="none" shapeRendering="crispEdges" className={className}>
      <path d="M8 5H21L26 10V29H8V5Z" className="fill-foreground" />
      <path d="M6 3H19L24 8V27H6V3Z" className="fill-card stroke-foreground" strokeWidth="2" />
      <path d="M18 3V9H24" className="stroke-foreground" strokeWidth="2" />
      <rect x="9" y="12" width="10" height="2" className="fill-foreground" />
      <rect x="9" y="16" width="12" height="2" className="fill-foreground" />
      <rect x="9" y="20" width="8" height="2" className="fill-info" />
    </svg>
  );
}

function MacFloppyIcon({ className }: { readonly className: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 32 32" fill="none" shapeRendering="crispEdges" className={className}>
      <rect x="6" y="5" width="22" height="24" className="fill-foreground" />
      <rect x="4" y="3" width="22" height="24" className="fill-info stroke-foreground" strokeWidth="2" />
      <rect x="9" y="4" width="11" height="8" className="fill-secondary stroke-foreground" strokeWidth="1.5" />
      <rect x="15" y="6" width="3" height="4" className="fill-foreground" />
      <rect x="7" y="15" width="16" height="11" className="fill-card stroke-foreground" strokeWidth="1.5" />
      <rect x="9" y="18" width="10" height="2" className="fill-foreground" />
      <rect x="9" y="21" width="7" height="2" className="fill-muted-foreground" />
    </svg>
  );
}

function MacTrashIcon({ className }: { readonly className: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 32 32" fill="none" shapeRendering="crispEdges" className={className}>
      <rect x="12" y="3" width="8" height="3" className="fill-card stroke-foreground" strokeWidth="2" />
      <rect x="6" y="6" width="20" height="3" className="fill-card stroke-foreground" strokeWidth="2" />
      <rect x="9" y="11" width="16" height="18" className="fill-foreground" />
      <rect x="7" y="9" width="16" height="18" className="fill-card stroke-foreground" strokeWidth="2" />
      <rect x="11" y="12" width="2" height="12" className="fill-foreground" />
      <rect x="15" y="12" width="2" height="12" className="fill-foreground" />
      <rect x="19" y="12" width="2" height="12" className="fill-foreground" />
    </svg>
  );
}

export function MacWindow({
  title,
  infoStrip,
  id,
  ariaLabel,
  collapsible = false,
  className,
  bodyClassName,
  children,
}: {
  readonly title: string;
  readonly infoStrip?: ReactNode;
  readonly id?: string;
  readonly ariaLabel?: string;
  readonly collapsible?: boolean;
  readonly className?: string;
  readonly bodyClassName?: string;
  readonly children: ReactNode;
}) {
  const [shaded, setShaded] = useState(false);

  return (
    <section id={id} aria-label={ariaLabel} data-mac="window" className={cn("scroll-mt-14 rounded-sm", className)}>
      <div data-mac="titlebar">
        <div aria-hidden="true" data-mac="stripes" />
        <span aria-hidden="true" data-mac="win-box" title="Close box" />
        <span
          data-mac="title-pill"
          className="truncate font-mono text-xs font-bold tracking-tight text-foreground sm:text-[13px]"
        >
          {title}
        </span>
        {collapsible ? (
          <button
            type="button"
            data-mac="win-box"
            aria-label={shaded ? `Expand ${title}` : `Shade ${title}`}
            aria-expanded={!shaded}
            onClick={() => setShaded((prev) => !prev)}
            className={cn("cursor-pointer font-mono text-[9px] leading-none text-foreground", focusRing)}
          >
            <span aria-hidden="true">{shaded ? "+" : "−"}</span>
          </button>
        ) : (
          <span aria-hidden="true" data-mac="win-box" className="opacity-85">
            <span className="block size-1.5 border border-foreground" />
          </span>
        )}
      </div>

      {infoStrip && !shaded ? (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-border bg-secondary px-3 py-1 font-mono text-[11px] text-muted-foreground">
          {infoStrip}
        </div>
      ) : null}

      {!shaded ? <div className={cn("p-4 sm:p-6", bodyClassName)}>{children}</div> : null}
    </section>
  );
}

const MENU_IDS = ["file", "voice", "view", "special"] as const;
type MenuId = (typeof MENU_IDS)[number];

const MENU_LABELS: Readonly<Record<MenuId, string>> = {
  file: "File",
  voice: "Voice",
  view: "View",
  special: "Special",
};

const MENU_ITEM_CLASS =
  "flex w-full cursor-pointer items-center justify-between gap-4 px-3 py-1.5 text-left font-mono text-xs text-popover-foreground transition-colors";

const FOOTER_LINK_CLASS =
  "text-foreground underline decoration-border underline-offset-4 transition-colors hover:decoration-foreground";

const FOCUSGROUP_MENU_ATTRS = { focusgroup: "menu nomemory" } as Record<string, string>;

function MacMenuPanelItems({
  menuId,
  onConsolePage,
  schemePref,
  systemDark,
  stippleEnabled,
  onClose,
  onSelectScheme,
  onToggleStipple,
  onOpenAbout,
}: {
  readonly menuId: MenuId;
  readonly onConsolePage: boolean;
  readonly schemePref: ColorSchemePreference;
  readonly systemDark: boolean;
  readonly stippleEnabled: boolean;
  readonly onClose: () => void;
  readonly onSelectScheme: (pref: ColorSchemePreference) => void;
  readonly onToggleStipple: () => void;
  readonly onOpenAbout: () => void;
}) {
  if (menuId === "file") {
    return (
      <>
        <a href="/console" role="menuitem" data-mac="menu-item" onClick={onClose} className={MENU_ITEM_CLASS}>
          <span>Open Airgap Console</span>
          <span className="text-[10px] opacity-70">⌘O</span>
        </a>
        <a
          href="/SKILL.md"
          target="_blank"
          rel="noopener noreferrer"
          role="menuitem"
          data-mac="menu-item"
          onClick={onClose}
          className={MENU_ITEM_CLASS}
        >
          <span>Read SKILL.md</span>
          <span className="text-[10px] opacity-70">↗</span>
        </a>
        <hr className="my-1 border-border" />
        <a
          href="https://github.com/NubsCarson/bluebox"
          target="_blank"
          rel="noopener noreferrer"
          role="menuitem"
          data-mac="menu-item"
          onClick={onClose}
          className={MENU_ITEM_CLASS}
        >
          <span>GitHub Repository</span>
          <span className="text-[10px] opacity-70">MIT</span>
        </a>
      </>
    );
  }

  if (menuId === "voice") {
    return (
      <>
        <a
          href={onConsolePage ? "/#demo" : "#demo"}
          role="menuitem"
          data-mac="menu-item"
          onClick={onClose}
          className={MENU_ITEM_CLASS}
        >
          <span>Woz 1971 Blue Box</span>
          <span className="text-[10px] opacity-70">DA</span>
        </a>
        <button
          type="button"
          role="menuitem"
          data-mac="menu-item"
          onClick={() => {
            playMfToneBurst([2600], 0.35);
            onClose();
          }}
          className={MENU_ITEM_CLASS}
        >
          <span>Trunk Seize Tone</span>
          <span className="text-[10px] opacity-70">SF</span>
        </button>
        <a
          href={onConsolePage ? "/#capabilities" : "#capabilities"}
          role="menuitem"
          data-mac="menu-item"
          onClick={onClose}
          className={MENU_ITEM_CLASS}
        >
          <span>Local Voice Benchmarks</span>
          <span className="text-[10px] opacity-70">51ms</span>
        </a>
      </>
    );
  }

  if (menuId === "view") {
    return (
      <>
        <button
          type="button"
          role="menuitemradio"
          aria-checked={schemePref === "light"}
          data-mac="menu-item"
          onClick={() => onSelectScheme("light")}
          className={MENU_ITEM_CLASS}
        >
          <span>Classic 1984 (Light)</span>
          <span aria-hidden="true">{schemePref === "light" ? "✓" : ""}</span>
        </button>
        <button
          type="button"
          role="menuitemradio"
          aria-checked={schemePref === "dark"}
          data-mac="menu-item"
          onClick={() => onSelectScheme("dark")}
          className={MENU_ITEM_CLASS}
        >
          <span>CRT Inverse (Dark)</span>
          <span aria-hidden="true">{schemePref === "dark" ? "✓" : ""}</span>
        </button>
        <button
          type="button"
          role="menuitemradio"
          aria-checked={schemePref === "system"}
          data-mac="menu-item"
          onClick={() => onSelectScheme("system")}
          className={MENU_ITEM_CLASS}
        >
          <span>System ({systemDark ? "Dark" : "Light"})</span>
          <span aria-hidden="true">{schemePref === "system" ? "✓" : ""}</span>
        </button>
        <hr className="my-1 border-border" />
        <button
          type="button"
          role="menuitemcheckbox"
          aria-checked={stippleEnabled}
          data-mac="menu-item"
          onClick={() => {
            onToggleStipple();
            onClose();
          }}
          className={MENU_ITEM_CLASS}
        >
          <span>1-Bit Stipple Desktop</span>
          <span aria-hidden="true">{stippleEnabled ? "✓" : ""}</span>
        </button>
      </>
    );
  }

  return (
    <>
      <button type="button" role="menuitem" data-mac="menu-item" onClick={onOpenAbout} className={MENU_ITEM_CLASS}>
        <span>About Bluebox…</span>
        <span className="text-[10px] opacity-70">1971</span>
      </button>
      <a
        href="https://x.com/nubsvault"
        target="_blank"
        rel="noopener noreferrer"
        role="menuitem"
        data-mac="menu-item"
        onClick={onClose}
        className={MENU_ITEM_CLASS}
      >
        <span>Follow @nubsvault</span>
        <span className="text-[10px] opacity-70">X</span>
      </a>
      <a
        href="https://vibestack.fun"
        target="_blank"
        rel="noopener noreferrer"
        role="menuitem"
        data-mac="menu-item"
        onClick={onClose}
        className={MENU_ITEM_CLASS}
      >
        <span>Vibestack Proofs</span>
        <span className="text-[10px] opacity-70">186</span>
      </a>
    </>
  );
}

function hidePopoverSafe(pop: HTMLDivElement | null): void {
  if (pop === null || typeof pop.hidePopover !== "function") return;
  try {
    if (pop.matches(":popover-open")) {
      pop.hidePopover();
    }
  } catch {
    return;
  }
}

function showPopoverSafe(pop: HTMLDivElement | null, trigger: HTMLButtonElement | null): void {
  if (pop === null || typeof pop.showPopover !== "function") return;
  try {
    const withSource = pop as unknown as { showPopover(options?: { readonly source?: HTMLElement }): void };
    withSource.showPopover(trigger ? { source: trigger } : undefined);
  } catch {
    try {
      pop.showPopover();
    } catch {
      return;
    }
  }
}

function MacMenuBar({
  onConsolePage,
  schemePref,
  systemDark,
  stippleEnabled,
  onSelectScheme,
  onToggleStipple,
  onOpenAbout,
}: {
  readonly onConsolePage: boolean;
  readonly schemePref: ColorSchemePreference;
  readonly systemDark: boolean;
  readonly stippleEnabled: boolean;
  readonly onSelectScheme: (pref: ColorSchemePreference) => void;
  readonly onToggleStipple: () => void;
  readonly onOpenAbout: () => void;
}) {
  const [activeMenuIndex, setActiveMenuIndex] = useState(0);
  const [openMenu, setOpenMenu] = useState<MenuId | null>(null);
  const triggerMapRef = useRef<Record<MenuId, HTMLButtonElement | null>>({
    file: null,
    voice: null,
    view: null,
    special: null,
  });
  const popoverMapRef = useRef<Record<MenuId, HTMLDivElement | null>>({
    file: null,
    voice: null,
    view: null,
    special: null,
  });

  const positionPopoverFallback = (id: MenuId) => {
    const trigger = triggerMapRef.current[id];
    const pop = popoverMapRef.current[id];
    if (!trigger || !pop) return;
    const supportsAnchor =
      typeof CSS !== "undefined" && typeof CSS.supports === "function" && CSS.supports("position-area", "block-end");
    if (supportsAnchor) return;
    const rect = trigger.getBoundingClientRect();
    const maxLeft = Math.max(8, (typeof window !== "undefined" ? window.innerWidth : 1024) - 232);
    pop.style.left = `${String(Math.min(Math.max(4, rect.left), maxLeft))}px`;
    pop.style.top = `${String(rect.bottom + 2)}px`;
  };

  const closeAllMenus = () => {
    for (const id of MENU_IDS) {
      hidePopoverSafe(popoverMapRef.current[id]);
    }
    setOpenMenu(null);
  };

  const openSpecificMenu = (id: MenuId, focusFirstItem = false) => {
    for (const other of MENU_IDS) {
      if (other !== id) hidePopoverSafe(popoverMapRef.current[other]);
    }
    const trigger = triggerMapRef.current[id];
    const pop = popoverMapRef.current[id];
    positionPopoverFallback(id);
    showPopoverSafe(pop, trigger);
    setOpenMenu(id);
    if (focusFirstItem && pop !== null) {
      pop.querySelector<HTMLElement>("a, button")?.focus({ preventScroll: true });
    }
  };

  const moveToTrigger = (fromIndex: number, direction: -1 | 1) => {
    const nextIndex = (fromIndex + direction + MENU_IDS.length) % MENU_IDS.length;
    const nextId = MENU_IDS[nextIndex] ?? "file";
    setActiveMenuIndex(nextIndex);
    closeAllMenus();
    triggerMapRef.current[nextId]?.focus({ preventScroll: true });
    openSpecificMenu(nextId, false);
  };

  const handleTriggerKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number, id: MenuId) => {
    if (event.key === "ArrowRight") {
      event.preventDefault();
      moveToTrigger(index, 1);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      moveToTrigger(index, -1);
    } else if (event.key === "ArrowDown" || event.key === "Home") {
      event.preventDefault();
      openSpecificMenu(id, true);
    } else if (event.key === "End") {
      event.preventDefault();
      openSpecificMenu(id, false);
      const items = popoverMapRef.current[id]?.querySelectorAll<HTMLElement>("a, button");
      const last = items && items.length > 0 ? items[items.length - 1] : undefined;
      last?.focus({ preventScroll: true });
    } else if (event.key === "Escape" || event.key === "Tab") {
      closeAllMenus();
    }
  };

  const handleMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>, index: number, id: MenuId) => {
    if (event.key === "ArrowRight") {
      event.preventDefault();
      moveToTrigger(index, 1);
      return;
    }
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      moveToTrigger(index, -1);
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      closeAllMenus();
      triggerMapRef.current[id]?.focus({ preventScroll: true });
      return;
    }
    if (event.key === "Tab") {
      closeAllMenus();
      return;
    }
    if (!("focusGroup" in HTMLElement.prototype) && ["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
      const container = popoverMapRef.current[id];
      if (!container) return;
      const items = Array.from(container.querySelectorAll<HTMLElement>("a, button"));
      if (items.length === 0) return;
      const current = items.indexOf(document.activeElement as HTMLElement);
      const next =
        event.key === "Home"
          ? 0
          : event.key === "End"
            ? items.length - 1
            : (Math.max(current, 0) + (event.key === "ArrowUp" ? -1 : 1) + items.length) % items.length;
      event.preventDefault();
      items[next]?.focus({ preventScroll: true });
    }
  };

  return (
    <div
      role="menubar"
      aria-label="Bluebox desktop menu bar"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          closeAllMenus();
        }
      }}
      className="hidden items-center sm:flex"
    >
      {MENU_IDS.map((menuId, index) => {
        const isOpen = openMenu === menuId;
        return (
          <div key={menuId} className="relative flex items-center">
            <button
              ref={(el) => {
                triggerMapRef.current[menuId] = el;
              }}
              id={`mac-menu-trigger-${menuId}`}
              type="button"
              role="menuitem"
              aria-haspopup="menu"
              aria-expanded={isOpen}
              tabIndex={activeMenuIndex === index ? 0 : -1}
              onClick={() => {
                setActiveMenuIndex(index);
                if (isOpen) {
                  closeAllMenus();
                } else {
                  openSpecificMenu(menuId, false);
                }
              }}
              onPointerEnter={() => {
                if (openMenu !== null && openMenu !== menuId) {
                  setActiveMenuIndex(index);
                  openSpecificMenu(menuId, false);
                  triggerMapRef.current[menuId]?.focus({ preventScroll: true });
                }
              }}
              onKeyDown={(event) => handleTriggerKeyDown(event, index, menuId)}
              className={cn(
                "flex h-9 cursor-pointer items-center px-3 font-mono text-xs font-bold text-foreground transition-colors",
                focusRing,
              )}
            >
              {MENU_LABELS[menuId]}
            </button>

            <div
              ref={(el) => {
                popoverMapRef.current[menuId] = el;
              }}
              id={`mac-menu-${menuId}`}
              popover="auto"
              data-mac="menu-popover"
              data-open={isOpen ? "true" : undefined}
              hidden={!isOpen}
              onToggle={(event) => {
                if (event.nativeEvent.newState !== "open" && openMenu === menuId) {
                  setOpenMenu(null);
                }
              }}
              onKeyDown={(event) => handleMenuKeyDown(event, index, menuId)}
              className={cn(!isOpen && "hidden")}
            >
              <div role="menu" aria-labelledby={`mac-menu-trigger-${menuId}`} {...FOCUSGROUP_MENU_ATTRS}>
                <MacMenuPanelItems
                  menuId={menuId}
                  onConsolePage={onConsolePage}
                  schemePref={schemePref}
                  systemDark={systemDark}
                  stippleEnabled={stippleEnabled}
                  onClose={closeAllMenus}
                  onSelectScheme={(next) => {
                    onSelectScheme(next);
                    closeAllMenus();
                  }}
                  onToggleStipple={onToggleStipple}
                  onOpenAbout={() => {
                    closeAllMenus();
                    onOpenAbout();
                  }}
                />
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function MacDesktopIcons({
  onConsolePage,
  onOpenAbout,
}: {
  readonly onConsolePage: boolean;
  readonly onOpenAbout: () => void;
}) {
  return (
    <aside
      aria-label="Macintosh desktop icons"
      className="sticky top-14 hidden w-26 shrink-0 flex-col items-center gap-4 pt-8 pr-4 xl:flex"
    >
      <a
        href={onConsolePage ? "/" : "#top"}
        data-mac="desktop-icon"
        className={cn("flex w-22 flex-col items-center gap-1 rounded-sm p-1 text-center", focusRing)}
      >
        <MacHardDiskIcon className="size-9" />
        <span
          data-mac="desktop-label"
          className="rounded-sm bg-card px-1.5 py-0.5 font-mono text-[10px] font-bold text-foreground shadow-sm"
        >
          Bluebox HD
        </span>
      </a>

      <a
        href={onConsolePage ? "/#demo" : "#demo"}
        data-mac="desktop-icon"
        className={cn("flex w-22 flex-col items-center gap-1 rounded-sm p-1 text-center", focusRing)}
      >
        <BlueboxMark className="size-9" />
        <span
          data-mac="desktop-label"
          className="rounded-sm bg-card px-1.5 py-0.5 font-mono text-[10px] font-bold text-foreground shadow-sm"
        >
          1971 Box
        </span>
      </a>

      <a
        href="/console"
        data-mac="desktop-icon"
        className={cn("flex w-22 flex-col items-center gap-1 rounded-sm p-1 text-center", focusRing)}
      >
        <MacControlPanelIcon className="size-9" />
        <span
          data-mac="desktop-label"
          className="rounded-sm bg-card px-1.5 py-0.5 font-mono text-[10px] font-bold text-foreground shadow-sm"
        >
          Airgap CP
        </span>
      </a>

      <a
        href="/SKILL.md"
        target="_blank"
        rel="noopener noreferrer"
        data-mac="desktop-icon"
        className={cn("flex w-22 flex-col items-center gap-1 rounded-sm p-1 text-center", focusRing)}
      >
        <MacDocIcon className="size-9" />
        <span
          data-mac="desktop-label"
          className="rounded-sm bg-card px-1.5 py-0.5 font-mono text-[10px] font-bold text-foreground shadow-sm"
        >
          SKILL.md
        </span>
      </a>

      <a
        href="https://github.com/NubsCarson/bluebox"
        target="_blank"
        rel="noopener noreferrer"
        data-mac="desktop-icon"
        className={cn("flex w-22 flex-col items-center gap-1 rounded-sm p-1 text-center", focusRing)}
      >
        <MacFloppyIcon className="size-9" />
        <span
          data-mac="desktop-label"
          className="rounded-sm bg-card px-1.5 py-0.5 font-mono text-[10px] font-bold text-foreground shadow-sm"
        >
          Source.dsk
        </span>
      </a>

      <button
        type="button"
        data-mac="desktop-icon"
        onClick={onOpenAbout}
        className={cn("mt-4 flex w-22 cursor-pointer flex-col items-center gap-1 rounded-sm p-1 text-center", focusRing)}
      >
        <MacTrashIcon className="size-9" />
        <span
          data-mac="desktop-label"
          className="rounded-sm bg-card px-1.5 py-0.5 font-mono text-[10px] font-bold text-foreground shadow-sm"
        >
          Cloud Bills
        </span>
      </button>
    </aside>
  );
}

function AboutBlueboxDialog({
  dialogRef,
  open,
  onClose,
}: {
  readonly dialogRef: RefObject<HTMLDialogElement | null>;
  readonly open: boolean;
  readonly onClose: () => void;
}) {
  return (
    <dialog
      ref={dialogRef}
      open={open}
      data-mac="about-dialog"
      aria-labelledby="about-bluebox-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === dialogRef.current) {
          onClose();
        }
      }}
    >
      <div data-mac="titlebar">
        <div aria-hidden="true" data-mac="stripes" />
        <button
          type="button"
          data-mac="win-box"
          aria-label="Close About Bluebox"
          onClick={onClose}
          className={cn("cursor-pointer font-mono text-[10px] text-foreground", focusRing)}
        >
          ×
        </button>
        <span id="about-bluebox-title" data-mac="title-pill" className="font-mono text-xs font-bold text-foreground">
          About Bluebox 1.0
        </span>
        <span aria-hidden="true" className="w-3.5" />
      </div>
      <div className="flex flex-col items-center gap-3 p-6 text-center">
        <BlueboxMark className="size-12" />
        <div className="flex flex-col gap-1">
          <p className="font-mono text-base font-bold text-foreground">Bluebox Voice OS &amp; Agent Phone</p>
          <p className="font-mono text-xs text-muted-foreground">
            1971 Wozniak Digital MF · 1984 Macintosh System 6 · 2026 Local Voice
          </p>
        </div>
        <p className="border border-border bg-secondary px-3 py-2 font-mono text-xs italic text-foreground">
          &ldquo;He&apos;s got the whole world in his hands.&rdquo;
        </p>
        <div className="grid w-full grid-cols-2 gap-2 text-left font-mono text-[11px] text-muted-foreground">
          <div className="border border-border bg-background px-2.5 py-1.5">
            <strong className="block text-foreground">Proofs</strong>
            186/186 Dafny 4.11
          </div>
          <div className="border border-border bg-background px-2.5 py-1.5">
            <strong className="block text-foreground">License</strong>
            100% MIT · Local-first
          </div>
        </div>
        <button
          type="button"
          data-mac="default-btn"
          onClick={onClose}
          className={cn(
            "mt-2 cursor-pointer rounded-sm border border-border bg-primary px-6 py-1.5 font-mono text-xs font-bold text-primary-foreground",
            focusRing,
          )}
        >
          OK
        </button>
      </div>
    </dialog>
  );
}

export function AppShell({
  onConsolePage,
  statusSlot,
  children,
}: {
  readonly onConsolePage: boolean;
  readonly statusSlot?: ReactNode;
  readonly children: ReactNode;
}) {
  const { pref: schemePref, systemDark } = useColorScheme();
  const [stippleEnabled, setStippleEnabled] = useState(true);
  const [aboutOpen, setAboutOpen] = useState(false);
  const aboutDialogRef = useRef<HTMLDialogElement | null>(null);

  const resolvedDark = schemePref === "dark" || (schemePref === "system" && systemDark);

  const toggleQuickScheme = () => {
    const target: "light" | "dark" = resolvedDark ? "light" : "dark";
    const systemPref: "light" | "dark" = systemDark ? "dark" : "light";
    persistSchemePreference(target === systemPref ? "system" : target);
  };

  const openAboutDialog = () => {
    setAboutOpen(true);
    const dlg = aboutDialogRef.current;
    if (dlg !== null && typeof dlg.showModal === "function" && !dlg.open) {
      try {
        dlg.showModal();
      } catch {
        return;
      }
    }
  };

  const closeAboutDialog = () => {
    const dlg = aboutDialogRef.current;
    if (dlg !== null && typeof dlg.close === "function" && dlg.open) {
      dlg.close();
    }
    setAboutOpen(false);
  };

  return (
    <div data-bbx="stage" data-stipple={stippleEnabled ? "on" : "off"} className="min-h-screen text-foreground">
      <div aria-hidden="true" data-bbx="dots" />

      <header data-mac="menubar-shell" className="sticky top-0 z-30 w-full bg-card text-card-foreground">
        <div className="mx-auto flex h-9 max-w-6xl items-center justify-between gap-2 px-2 sm:px-4">
          <div className="flex min-w-0 items-center">
            <a
              href="/"
              aria-label="bluebox Home"
              className={cn(
                "flex h-9 shrink-0 items-center gap-2 px-2.5 font-mono text-xs font-bold tracking-tight text-foreground transition-colors hover:bg-foreground hover:text-background",
                focusRing,
              )}
            >
              <BlueboxMark className="size-4.5 shrink-0" />
              <span>bluebox</span>
            </a>

            <MacMenuBar
              onConsolePage={onConsolePage}
              schemePref={schemePref}
              systemDark={systemDark}
              stippleEnabled={stippleEnabled}
              onSelectScheme={persistSchemePreference}
              onToggleStipple={() => setStippleEnabled((v) => !v)}
              onOpenAbout={openAboutDialog}
            />
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {statusSlot}

            <button
              type="button"
              data-bbx="press"
              onClick={toggleQuickScheme}
              aria-label={resolvedDark ? "Switch to Classic 1984 Light theme" : "Switch to CRT Inverse Dark theme"}
              title={resolvedDark ? "Classic 1984 Light" : "CRT Inverse Dark"}
              className={cn(
                "inline-flex h-7 cursor-pointer items-center gap-1 rounded-sm border border-border bg-secondary px-2 font-mono text-[11px] font-bold text-foreground transition-colors hover:bg-foreground hover:text-background",
                focusRing,
              )}
            >
              <span aria-hidden="true">{resolvedDark ? "☀" : "☾"}</span>
              <span className="hidden md:inline">{resolvedDark ? "1984" : "CRT"}</span>
            </button>

            <a
              href="https://github.com/NubsCarson/bluebox"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Star bluebox on GitHub"
              data-bbx="press"
              className={cn(
                "inline-flex h-7 items-center gap-1 rounded-sm border border-border bg-card px-2 font-mono text-[11px] font-bold text-foreground transition-colors hover:bg-foreground hover:text-background",
                focusRing,
              )}
            >
              <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3.5 fill-current">
                <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
              </svg>
              <span className="hidden sm:inline">Star</span>
            </a>

            <span className="hidden border-l border-border pl-2 font-mono text-[11px] font-bold text-muted-foreground lg:inline">
              Sys 6 · 1984
            </span>
          </div>
        </div>
      </header>

      <div className="relative mx-auto flex max-w-7xl items-start justify-center">
        <div className="min-w-0 flex-1">{children}</div>
        <MacDesktopIcons onConsolePage={onConsolePage} onOpenAbout={openAboutDialog} />
      </div>

      <AboutBlueboxDialog dialogRef={aboutDialogRef} open={aboutOpen} onClose={closeAboutDialog} />

      <footer className="mt-8 border-t-2 border-border bg-card px-4 py-4 text-center font-mono text-xs text-muted-foreground sm:px-6">
        Handcrafted (mostly) by{" "}
        <a href="https://x.com/nubsvault" target="_blank" rel="noopener noreferrer" className={FOOTER_LINK_CLASS}>
          Nubs
        </a>
        {" · 100% MIT · Built on "}
        <a href="https://vibestack.fun" target="_blank" rel="noopener noreferrer" className={FOOTER_LINK_CLASS}>
          Vibestack
        </a>
        {" · Written in "}
        <a href="https://vibelang.sh" target="_blank" rel="noopener noreferrer" className={FOOTER_LINK_CLASS}>
          VibeLang
        </a>
      </footer>
    </div>
  );
}
