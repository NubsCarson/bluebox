import { BLUEBOX_VERSION } from "@bluebox/core";
import { cn, focusRing } from "@repo/ui";
import {
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { playMfToneBurst } from "./mfTone.ts";

export function BlueboxMark({ className }: { readonly className: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" shapeRendering="crispEdges" className={className}>
      <rect x="6" y="3" width="14" height="19" className="fill-foreground" />
      <rect x="4" y="1" width="14" height="19" className="fill-info stroke-foreground" strokeWidth="1.5" />
      <rect x="6" y="4" width="1.5" height="1.5" className="fill-card" />
      <rect x="8.5" y="4" width="1.5" height="1.5" className="fill-card" />
      <rect x="13.5" y="3.5" width="2" height="2" className="fill-destructive" />
      <rect x="9" y="7" width="4" height="2" className="fill-card" />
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
      <rect x="21" y="12" width="3" height="2" className="fill-foreground" />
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
      <rect x="7" y="10" width="6" height="3" className="fill-card stroke-foreground" strokeWidth="1.5" />
      <rect x="12" y="16" width="6" height="3" className="fill-card stroke-foreground" strokeWidth="1.5" />
      <rect x="17" y="12" width="6" height="3" className="fill-card stroke-foreground" strokeWidth="1.5" />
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

export function SystemWindow({
  title,
  details,
  id,
  ariaLabel,
  collapsible = false,
  className,
  paneClassName,
  children,
}: {
  readonly title: string;
  readonly details?: ReactNode;
  readonly id?: string;
  readonly ariaLabel?: string;
  readonly collapsible?: boolean;
  readonly className?: string;
  readonly paneClassName?: string;
  readonly children: ReactNode;
}) {
  const [shaded, setShaded] = useState(false);

  return (
    <section id={id} aria-label={ariaLabel} data-sys="window" className={cn("window scroll-mt-14", className)}>
      <div className="title-bar">
        <span aria-hidden="true" className="close" />
        <span className="title">{title}</span>
        {collapsible ? (
          <button
            type="button"
            aria-label={shaded ? `Expand ${title}` : `Shade ${title}`}
            aria-expanded={!shaded}
            onClick={() => setShaded((prev) => !prev)}
            className="resize"
          />
        ) : (
          <button type="button" aria-hidden="true" className="resize hidden" tabIndex={-1} />
        )}
      </div>

      {!shaded ? <div className="separator" /> : null}

      {details && !shaded ? <div className="details-bar">{details}</div> : null}

      {!shaded ? <div className={cn("window-pane p-5 sm:p-7", paneClassName)}>{children}</div> : null}
    </section>
  );
}

const MENU_IDS = ["file", "voice", "special"] as const;
type MenuId = (typeof MENU_IDS)[number];

const MENU_LABELS: Readonly<Record<MenuId, string>> = {
  file: "File",
  voice: "Voice",
  special: "Special",
};

const MENU_ITEM_CLASS =
  "flex w-full cursor-pointer items-center justify-between gap-4 px-3.5 py-1.5 text-left text-sm text-foreground no-underline";

const FOCUSGROUP_MENU_ATTRS = { focusgroup: "menu nomemory" } as Record<string, string>;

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

function MenuItems({
  menuId,
  onHomePage,
  onClose,
  onOpenAbout,
}: {
  readonly menuId: MenuId;
  readonly onHomePage: boolean;
  readonly onClose: () => void;
  readonly onOpenAbout: () => void;
}) {
  if (menuId === "file") {
    return (
      <>
        <a href="/console" role="menuitem" data-sys="menu-item" onClick={onClose} className={MENU_ITEM_CLASS}>
          <span>Control Panel</span>
        </a>
        <a
          href="/SKILL.md"
          target="_blank"
          rel="noopener noreferrer"
          role="menuitem"
          data-sys="menu-item"
          onClick={onClose}
          className={MENU_ITEM_CLASS}
        >
          <span>SKILL.md</span>
          <span className="text-xs opacity-60">↗</span>
        </a>
        <a href="/run" role="menuitem" data-sys="menu-item" onClick={onClose} className={MENU_ITEM_CLASS}>
          <span>Run it yourself</span>
        </a>
        <a href="/prices" role="menuitem" data-sys="menu-item" onClick={onClose} className={MENU_ITEM_CLASS}>
          <span>Prices</span>
        </a>
        <hr className="my-1 border-border" />
        <a
          href="https://github.com/NubsCarson/bluebox"
          target="_blank"
          rel="noopener noreferrer"
          role="menuitem"
          data-sys="menu-item"
          onClick={onClose}
          className={MENU_ITEM_CLASS}
        >
          <span>GitHub</span>
          <span className="text-xs opacity-60">MIT</span>
        </a>
      </>
    );
  }

  if (menuId === "voice") {
    return (
      <>
        <a
          href={onHomePage ? "#demo" : "/#demo"}
          role="menuitem"
          data-sys="menu-item"
          onClick={onClose}
          className={MENU_ITEM_CLASS}
        >
          <span>Blue Box (1971)</span>
        </a>
        <button
          type="button"
          role="menuitem"
          data-sys="menu-item"
          onClick={() => {
            playMfToneBurst([2600], 0.35);
            onClose();
          }}
          className={MENU_ITEM_CLASS}
        >
          <span>Play Trunk Tone</span>
        </button>
      </>
    );
  }

  return (
    <>
      <button type="button" role="menuitem" data-sys="menu-item" onClick={onOpenAbout} className={MENU_ITEM_CLASS}>
        <span>About Bluebox…</span>
      </button>
      <a
        href="https://github.com/NubsCarson/bluebox#formal-verification"
        target="_blank"
        rel="noopener noreferrer"
        role="menuitem"
        data-sys="menu-item"
        onClick={onClose}
        className={MENU_ITEM_CLASS}
      >
        <span>What is proved</span>
      </a>
    </>
  );
}

function SystemMenuBar({
  onHomePage,
  onOpenAbout,
}: {
  readonly onHomePage: boolean;
  readonly onOpenAbout: () => void;
}) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [openMenu, setOpenMenu] = useState<MenuId | null>(null);
  const triggerMapRef = useRef<Record<MenuId, HTMLButtonElement | null>>({
    file: null,
    voice: null,
    special: null,
  });
  const popoverMapRef = useRef<Record<MenuId, HTMLDivElement | null>>({
    file: null,
    voice: null,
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
    const maxLeft = Math.max(8, (typeof window !== "undefined" ? window.innerWidth : 1024) - 210);
    pop.style.left = `${String(Math.min(Math.max(4, rect.left), maxLeft))}px`;
    pop.style.top = `${String(rect.bottom + 2)}px`;
  };

  const closeAll = () => {
    for (const id of MENU_IDS) hidePopoverSafe(popoverMapRef.current[id]);
    setOpenMenu(null);
  };

  const openSpecific = (id: MenuId, focusFirst = false) => {
    for (const other of MENU_IDS) {
      if (other !== id) hidePopoverSafe(popoverMapRef.current[other]);
    }
    const trigger = triggerMapRef.current[id];
    const pop = popoverMapRef.current[id];
    positionPopoverFallback(id);
    showPopoverSafe(pop, trigger);
    setOpenMenu(id);
    if (focusFirst && pop !== null) {
      pop.querySelector<HTMLElement>("a, button")?.focus({ preventScroll: true });
    }
  };

  const moveToTrigger = (fromIndex: number, dir: -1 | 1) => {
    const nextIndex = (fromIndex + dir + MENU_IDS.length) % MENU_IDS.length;
    const nextId = MENU_IDS[nextIndex] ?? "file";
    setActiveIndex(nextIndex);
    closeAll();
    triggerMapRef.current[nextId]?.focus({ preventScroll: true });
    openSpecific(nextId, false);
  };

  const handleTriggerKey = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number, id: MenuId) => {
    if (event.key === "ArrowRight") {
      event.preventDefault();
      moveToTrigger(index, 1);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      moveToTrigger(index, -1);
    } else if (event.key === "ArrowDown" || event.key === "Home") {
      event.preventDefault();
      openSpecific(id, true);
    } else if (event.key === "End") {
      event.preventDefault();
      openSpecific(id, false);
      const items = popoverMapRef.current[id]?.querySelectorAll<HTMLElement>("a, button");
      const last = items && items.length > 0 ? items[items.length - 1] : undefined;
      last?.focus({ preventScroll: true });
    } else if (event.key === "Escape" || event.key === "Tab") {
      closeAll();
    }
  };

  const handleMenuKey = (event: ReactKeyboardEvent<HTMLDivElement>, index: number, id: MenuId) => {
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
      closeAll();
      triggerMapRef.current[id]?.focus({ preventScroll: true });
      return;
    }
    if (event.key === "Tab") {
      closeAll();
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
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          closeAll();
        }
      }}
      className="hidden items-center sm:flex"
    >
      <div role="menubar" aria-label="Macintosh menu bar" className="flex items-center">
        {MENU_IDS.map((menuId, index) => {
          const isOpen = openMenu === menuId;
          return (
            <button
              key={menuId}
              ref={(el) => {
                triggerMapRef.current[menuId] = el;
              }}
              id={`sys-menu-trigger-${menuId}`}
              type="button"
              role="menuitem"
              aria-haspopup="menu"
              aria-controls={`sys-menu-${menuId}`}
              aria-expanded={isOpen}
              tabIndex={activeIndex === index ? 0 : -1}
              onClick={() => {
                setActiveIndex(index);
                if (isOpen) {
                  closeAll();
                } else {
                  openSpecific(menuId, false);
                }
              }}
              onPointerEnter={() => {
                if (openMenu !== null && openMenu !== menuId) {
                  setActiveIndex(index);
                  openSpecific(menuId, false);
                  triggerMapRef.current[menuId]?.focus({ preventScroll: true });
                }
              }}
              onKeyDown={(event) => handleTriggerKey(event, index, menuId)}
              className={cn("flex h-9 cursor-pointer items-center px-3 text-sm font-bold text-foreground", focusRing)}
            >
              {MENU_LABELS[menuId]}
            </button>
          );
        })}
      </div>

      {MENU_IDS.map((menuId, index) => {
        const isOpen = openMenu === menuId;
        return (
          <div
            key={menuId}
            ref={(el) => {
              popoverMapRef.current[menuId] = el;
            }}
            id={`sys-menu-${menuId}`}
            popover="auto"
            data-sys="menu-pop"
            data-open={isOpen ? "true" : undefined}
            onToggle={(event) => {
              if (event.nativeEvent.newState !== "open" && openMenu === menuId) {
                setOpenMenu(null);
              }
            }}
            onKeyDown={(event) => handleMenuKey(event, index, menuId)}
          >
            <div role="menu" aria-labelledby={`sys-menu-trigger-${menuId}`} {...FOCUSGROUP_MENU_ATTRS}>
              <MenuItems
                menuId={menuId}
                onHomePage={onHomePage}
                onClose={closeAll}
                onOpenAbout={() => {
                  closeAll();
                  onOpenAbout();
                }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

function DesktopIcons({
  onHomePage,
  onOpenAbout,
}: {
  readonly onHomePage: boolean;
  readonly onOpenAbout: () => void;
}) {
  return (
    <aside
      aria-label="Desktop icons"
      className="sticky top-14 hidden w-24 shrink-0 flex-col items-center gap-5 pt-8 pr-4 xl:flex"
    >
      <a
        href={onHomePage ? "#top" : "/"}
        data-sys="desktop-icon"
        className={cn("flex w-20 flex-col items-center gap-1 text-center no-underline", focusRing)}
      >
        <MacHardDiskIcon className="size-9" />
        <span data-sys="desktop-label" className="bg-card px-1.5 py-0.5 text-xs font-bold text-foreground">
          Bluebox HD
        </span>
      </a>

      <a
        href={onHomePage ? "#demo" : "/#demo"}
        data-sys="desktop-icon"
        className={cn("flex w-20 flex-col items-center gap-1 text-center no-underline", focusRing)}
      >
        <BlueboxMark className="size-9" />
        <span data-sys="desktop-label" className="bg-card px-1.5 py-0.5 text-xs font-bold text-foreground">
          1971 Box
        </span>
      </a>

      <a
        href="/console"
        data-sys="desktop-icon"
        className={cn("flex w-20 flex-col items-center gap-1 text-center no-underline", focusRing)}
      >
        <MacControlPanelIcon className="size-9" />
        <span data-sys="desktop-label" className="bg-card px-1.5 py-0.5 text-xs font-bold text-foreground">
          Console
        </span>
      </a>

      <button
        type="button"
        data-sys="desktop-icon"
        onClick={onOpenAbout}
        className={cn("mt-4 flex w-20 cursor-pointer flex-col items-center gap-1 text-center", focusRing)}
      >
        <MacTrashIcon className="size-9" />
        <span data-sys="desktop-label" className="bg-card px-1.5 py-0.5 text-xs font-bold text-foreground">
          Cloud Bills
        </span>
      </button>
    </aside>
  );
}

function AboutDialog({
  dialogRef,
  onClose,
}: {
  readonly dialogRef: RefObject<HTMLDialogElement | null>;
  readonly onClose: () => void;
}) {
  return (
    <dialog
      ref={dialogRef}
      data-sys="about-dialog"
      aria-labelledby="about-bluebox-title"
      {...({ closedby: "any" } as Record<string, string>)}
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
      <div className="modal-dialog outer-border">
        <div className="inner-border flex flex-col items-center gap-3 p-5 text-center">
          <BlueboxMark className="size-11" />
          <h2 id="about-bluebox-title" data-sys="chicago" className="text-xl font-bold text-foreground">
            Bluebox {BLUEBOX_VERSION}
          </h2>
          <p className="text-sm text-foreground">&ldquo;He&apos;s got the whole world in his hands.&rdquo;</p>
          <p data-sys="monaco" className="text-xs text-muted-foreground">
            MIT license · rules proved in Dafny · system.css
          </p>
          <button type="button" data-sys="btn" onClick={onClose} className={cn("btn btn-default mt-2", focusRing)}>
            OK
          </button>
        </div>
      </div>
    </dialog>
  );
}

export function AppShell({
  onHomePage,
  statusSlot,
  children,
}: {
  readonly onHomePage: boolean;
  readonly statusSlot?: ReactNode;
  readonly children: ReactNode;
}) {
  const aboutDialogRef = useRef<HTMLDialogElement | null>(null);

  const openAbout = () => {
    const dlg = aboutDialogRef.current;
    if (dlg === null) return;
    if (typeof dlg.showModal === "function") {
      if (!dlg.open) {
        try {
          dlg.showModal();
        } catch {
          return;
        }
      }
      return;
    }
    dlg.setAttribute("open", "");
  };

  const closeAbout = () => {
    const dlg = aboutDialogRef.current;
    if (dlg === null) return;
    if (typeof dlg.close === "function" && dlg.open) {
      dlg.close();
      return;
    }
    dlg.removeAttribute("open");
  };

  return (
    <div className="flex min-h-screen flex-col text-foreground">
      <header data-sys="menubar" className="sticky top-0 z-30 w-full">
        <div className="mx-auto flex h-10 max-w-6xl items-center justify-between gap-2 px-3 sm:px-5">
          <div className="flex min-w-0 items-center">
            <a
              href="/"
              aria-label="bluebox Home"
              className={cn(
                "flex h-10 shrink-0 items-center gap-2 px-2 text-sm font-bold text-foreground no-underline hover:bg-foreground hover:text-card",
                focusRing,
              )}
            >
              <BlueboxMark className="size-4.5 shrink-0" />
              <span>bluebox</span>
            </a>

            <SystemMenuBar onHomePage={onHomePage} onOpenAbout={openAbout} />
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {statusSlot}
            <a
              href="https://github.com/NubsCarson/bluebox"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Star bluebox on GitHub"
              data-sys="btn"
              className={cn("btn inline-flex items-center gap-1.5 text-foreground no-underline", focusRing)}
            >
              <span>GitHub</span>
            </a>
          </div>
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-6xl flex-1 items-start justify-center">
        <div className="min-w-0 flex-1">{children}</div>
        <DesktopIcons onHomePage={onHomePage} onOpenAbout={openAbout} />
      </div>

      <AboutDialog dialogRef={aboutDialogRef} onClose={closeAbout} />

      <footer className="mt-8 border-t-2 border-border bg-card px-4 py-3 text-center text-xs text-foreground">
        <nav aria-label="Footer" className="flex flex-wrap justify-center gap-x-4 gap-y-1">
          <a href="/run">Run it yourself</a>
          <a href="/prices">Prices</a>
          <a href="/terms">Terms</a>
          <a href="/privacy">Privacy</a>
          <a href="https://github.com/NubsCarson/bluebox" target="_blank" rel="noopener noreferrer">
            GitHub
          </a>
          <a href="/licenses.txt">MIT license and notices</a>
          <a href="https://vibestack.fun" target="_blank" rel="noopener noreferrer">
            Vibestack
          </a>
          <a href="https://vibelang.sh" target="_blank" rel="noopener noreferrer">
            VibeLang
          </a>
        </nav>
      </footer>
    </div>
  );
}
