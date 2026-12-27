import { cn, focusRing } from "@repo/ui";
import { useState } from "react";
import { SystemWindow } from "./shared.tsx";

type PreviewPostureId = "LocalSafe" | "Supervised" | "LiveAutonomous";

const POSTURE_MODES: readonly {
  readonly id: PreviewPostureId;
  readonly label: string;
  readonly summary: string;
}[] = [
  {
    id: "LocalSafe",
    label: "LocalSafe",
    summary: "Local voice & call rehearsal only. Outbound phone dialing stays hard-blocked.",
  },
  {
    id: "Supervised",
    label: "Supervised",
    summary: "Allowlisted numbers only. You approve each call with Touch ID or your Mac password.",
  },
  {
    id: "LiveAutonomous",
    label: "LiveAutonomous",
    summary: "You still approve each call yourself. Then the agent talks on its own while the software kill switch is clear.",
  },
];

export function BentoShowcase() {
  const [selectedPosture, setSelectedPosture] = useState<PreviewPostureId>("Supervised");
  const active = POSTURE_MODES.find((m) => m.id === selectedPosture) ?? POSTURE_MODES[1];

  return (
    <SystemWindow
      title="Safety Posture"
      ariaLabel="Core capabilities"
      collapsible
      paneClassName="flex flex-col gap-4 p-5 sm:p-6"
    >
      <div role="group" aria-label="Preview safety posture dial" className="flex flex-wrap items-center gap-2.5">
        {POSTURE_MODES.map((mode) => {
          const isSelected = mode.id === selectedPosture;
          return (
            <button
              key={mode.id}
              type="button"
              aria-pressed={isSelected}
              data-sys={isSelected ? "btn-active" : "btn"}
              onClick={() => setSelectedPosture(mode.id)}
              className={cn("btn", focusRing)}
            >
              {mode.label}
            </button>
          );
        })}
      </div>

      <p className="text-sm text-foreground">{active.summary}</p>
    </SystemWindow>
  );
}
