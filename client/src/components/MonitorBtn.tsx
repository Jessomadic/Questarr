import React from "react";
import { Bookmark } from "lucide-react";
import { useMonitoredMutation } from "@/hooks/use-monitored-mutation";

type MonitorBtnVariant = "default" | "compact" | "overlay";

interface MonitorBtnProps {
  gameId: string;
  monitored: boolean;
  variant?: MonitorBtnVariant;
  /** Optional click handler invoked alongside the mutation (e.g. stop propagation). */
  onToggle?: (next: boolean) => void;
}

/**
 * MonitorBtn — bookmark toggle used across covers, list rows, and the
 * game-details hero. Filled when monitored, outlined otherwise.
 *
 * - `default`: standard hf-btn that fits next to other action buttons
 * - `compact`: small button used in tables / dense list rows
 * - `overlay`: blurred-glass square pinned to a cover corner (top-left)
 */
export default function MonitorBtn({
  gameId,
  monitored,
  variant = "default",
  onToggle,
}: Readonly<MonitorBtnProps>) {
  const mutation = useMonitoredMutation();
  const next = !monitored;

  const handleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    onToggle?.(next);
    mutation.mutate({ gameId, monitored: next });
  };

  const label = monitored ? "Monitored" : "Not monitored";
  const ariaLabel = monitored
    ? "Stop monitoring this game"
    : "Start monitoring this game for new releases";

  if (variant === "overlay") {
    return (
      <button
        type="button"
        onClick={handleClick}
        disabled={mutation.isPending}
        aria-label={ariaLabel}
        aria-pressed={monitored}
        title={label}
        data-testid={`btn-monitor-${gameId}`}
        className="absolute top-2 left-2 z-20 inline-flex items-center justify-center rounded transition-colors"
        style={{
          width: 24,
          height: 24,
          background: "rgba(0,0,0,.5)",
          backdropFilter: "blur(6px)",
          WebkitBackdropFilter: "blur(6px)",
          border: "1px solid rgba(255,255,255,.15)",
        }}
      >
        <Bookmark
          size={13}
          strokeWidth={1.8}
          fill={monitored ? "currentColor" : "transparent"}
          style={{ color: monitored ? "var(--hf-accent)" : "rgba(255,255,255,.9)" }}
        />
      </button>
    );
  }

  if (variant === "compact") {
    return (
      <button
        type="button"
        onClick={handleClick}
        disabled={mutation.isPending}
        aria-label={ariaLabel}
        aria-pressed={monitored}
        title={label}
        data-testid={`btn-monitor-${gameId}`}
        className="inline-flex items-center justify-center rounded transition-colors hover:bg-[var(--hf-bg-2)]"
        style={{
          width: 22,
          height: 22,
        }}
      >
        <Bookmark
          size={13}
          strokeWidth={1.8}
          fill={monitored ? "currentColor" : "transparent"}
          style={{ color: monitored ? "var(--hf-accent)" : "var(--hf-fg-3)" }}
        />
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={mutation.isPending}
      aria-label={ariaLabel}
      aria-pressed={monitored}
      title={label}
      data-testid={`btn-monitor-${gameId}`}
      className="hf-btn"
      style={
        monitored
          ? {
              background: "rgba(255,255,255,.12)",
              borderColor: "rgba(255,255,255,.2)",
              color: "white",
            }
          : {
              background: "transparent",
              borderColor: "rgba(255,255,255,.18)",
              color: "rgba(255,255,255,.85)",
            }
      }
    >
      <Bookmark
        size={13}
        strokeWidth={1.8}
        fill={monitored ? "currentColor" : "transparent"}
        style={{ color: monitored ? "var(--hf-accent)" : "currentColor" }}
      />
      {monitored ? "Monitored" : "Monitor"}
    </button>
  );
}
