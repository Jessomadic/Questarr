import { useId } from "react";
import type { CSSProperties } from "react";
import { gradientForTitle } from "@/lib/cover-gradient";

type CoverBackdropVariant = "cover" | "hero";

interface CoverBackdropProps {
  title: string;
  variant?: CoverBackdropVariant;
  showGrid?: boolean;
  className?: string;
}

export function coverGradientStyle(title: string): CSSProperties {
  const grad = gradientForTitle(title);
  return {
    background: `linear-gradient(${grad.angle}deg, ${grad.from} 0%, ${grad.to} 100%)`,
  };
}

export default function CoverBackdrop({
  title,
  variant = "cover",
  showGrid = false,
  className = "",
}: Readonly<CoverBackdropProps>) {
  const gradientId = useId().replace(/:/g, "");
  const isHero = variant === "hero";

  return (
    <div
      className={`absolute inset-0 pointer-events-none overflow-hidden ${className}`}
      aria-hidden="true"
      data-testid={`cover-backdrop-${variant}`}
    >
      <div className="absolute inset-0" style={coverGradientStyle(title)} />
      {showGrid && <div className="absolute inset-0 hf-cover-grid-pattern" />}
      <svg
        className="absolute hf-cover-screen-circle"
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        focusable="false"
        style={{
          width: isHero ? "58%" : "118%",
          height: isHero ? "120%" : "118%",
          top: isHero ? "-32%" : "-28%",
          right: isHero ? "14%" : "-38%",
          opacity: isHero ? 0.2 : 0.24,
        }}
      >
        <defs>
          <radialGradient id={gradientId} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="white" stopOpacity="0.44" />
            <stop offset="42%" stopColor="white" stopOpacity="0.16" />
            <stop offset="72%" stopColor="white" stopOpacity="0.02" />
            <stop offset="100%" stopColor="white" stopOpacity="0" />
          </radialGradient>
        </defs>
        <circle cx="50" cy="50" r="48" fill={`url(#${gradientId})`} />
      </svg>
      <div
        className="absolute hf-cover-dark-wedge"
        style={{
          width: isHero ? "76%" : "92%",
          height: isHero ? "92%" : "78%",
          right: isHero ? "-20%" : "-26%",
          bottom: isHero ? "-28%" : "-22%",
        }}
      />
    </div>
  );
}
