import React from "react";

export type GameStatus = string;

interface StatusBadgeProps {
  status: GameStatus;
  /** Larger size for hero/details surfaces. */
  size?: "default" | "lg";
}

type StatusKey = "wanted" | "owned" | "completed" | "downloading";

const statusConfig: Record<StatusKey, { label: string; tone: "ok" | "warn" | "dl" | "neutral" }> = {
  wanted: { label: "Wanted", tone: "warn" },
  owned: { label: "Owned", tone: "ok" },
  completed: { label: "Completed", tone: "ok" },
  downloading: { label: "Downloading", tone: "dl" },
};

export default function StatusBadge({ status, size = "default" }: Readonly<StatusBadgeProps>) {
  const config = statusConfig[status as StatusKey] ?? { label: status, tone: "neutral" as const };
  const toneClass =
    config.tone === "ok"
      ? "ok"
      : config.tone === "warn"
        ? "warn"
        : config.tone === "dl"
          ? "dl"
          : "";

  return (
    <span
      data-testid={`badge-status-${status}`}
      className={`hf-pill ${toneClass}${size === "lg" ? " lg" : ""}`}
    >
      <span className="dot" />
      {config.label}
    </span>
  );
}
