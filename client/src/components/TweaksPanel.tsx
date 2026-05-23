import { Check, Palette } from "lucide-react";
import { useEffect, useState } from "react";

const STORAGE_KEY = "questarr:accent";

const accents = [
  {
    id: "orange",
    label: "Orange",
    value: "#ff8a3d",
  },
  {
    id: "rose",
    label: "Rose",
    value: "#fb7185",
  },
  {
    id: "teal",
    label: "Teal",
    value: "#2dd4bf",
  },
  {
    id: "violet",
    label: "Violet",
    value: "#a78bfa",
  },
  {
    id: "blue",
    label: "Blue",
    value: "#60a5fa",
  },
] as const;

type AccentId = (typeof accents)[number]["id"];

function isAccent(value: string | null): value is AccentId {
  return accents.some((accent) => accent.id === value);
}

function readStoredAccent(): AccentId {
  if (typeof window === "undefined") return "orange";
  const stored = window.localStorage.getItem(STORAGE_KEY);
  return isAccent(stored) ? stored : "orange";
}

export default function TweaksPanel() {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<AccentId>(readStoredAccent);

  useEffect(() => {
    document.documentElement.dataset.accent = selected;
    window.localStorage.setItem(STORAGE_KEY, selected);
  }, [selected]);

  return (
    <div className="hf-tweaks-panel" data-testid="tweaks-panel">
      {open && (
        <div className="hf-tweaks-menu" role="dialog" aria-label="Appearance tweaks">
          <div className="hf-tweaks-label">Accent</div>
          <div className="hf-tweaks-swatches" role="group" aria-label="Accent color">
            {accents.map((accent) => {
              const active = selected === accent.id;
              return (
                <button
                  key={accent.id}
                  type="button"
                  className="hf-tweaks-swatch"
                  style={{ background: accent.value }}
                  aria-label={`Use ${accent.label} accent`}
                  aria-pressed={active}
                  title={accent.label}
                  onClick={() => setSelected(accent.id)}
                >
                  {active && <Check size={13} strokeWidth={3} aria-hidden="true" />}
                </button>
              );
            })}
          </div>
        </div>
      )}
      <button
        type="button"
        className="hf-tweaks-trigger"
        aria-label="Open appearance tweaks"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <Palette size={16} aria-hidden="true" />
      </button>
    </div>
  );
}
