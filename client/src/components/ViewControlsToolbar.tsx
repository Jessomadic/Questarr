import React from "react";
import { LayoutGrid, List, Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

interface ViewControlsToolbarProps {
  viewMode: "grid" | "list";
  onViewModeChange: (mode: "grid" | "list") => void;
  listDensity: "comfortable" | "compact" | "ultra-compact";
  onListDensityChange: (density: "comfortable" | "compact" | "ultra-compact") => void;
}

/**
 * Hi-fi view toggle — segmented grid/list control matching the design's
 * ViewToggle primitive (single rounded shell, active swatch tinted with
 * accent-soft + accent text).
 */
function ViewToggleButton({
  active,
  onClick,
  ariaLabel,
  children,
}: Readonly<{
  active: boolean;
  onClick: () => void;
  ariaLabel: string;
  children: React.ReactNode;
}>) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={ariaLabel}
      aria-pressed={active}
      className="inline-flex items-center justify-center rounded-[5px] transition-colors"
      style={{
        height: 24,
        width: 30,
        background: active ? "var(--hf-accent-soft)" : "transparent",
        color: active ? "var(--hf-accent)" : "var(--hf-fg-3)",
        border: "1px solid transparent",
        borderColor: active ? "var(--hf-accent-line)" : "transparent",
      }}
    >
      {children}
    </button>
  );
}

export default function ViewControlsToolbar({
  viewMode,
  onViewModeChange,
  listDensity,
  onListDensityChange,
}: ViewControlsToolbarProps) {
  return (
    <>
      {viewMode === "list" && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" className="h-8 gap-1">
              <Settings2 className="h-3.5 w-3.5" />
              <span className="sr-only sm:not-sr-only sm:inline-block">
                {listDensity === "comfortable"
                  ? "Comfortable"
                  : listDensity === "compact"
                    ? "Compact"
                    : "Ultra-compact"}
              </span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuLabel>Row Density</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => onListDensityChange("comfortable")}>
              Comfortable
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => onListDensityChange("compact")}>
              Compact
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => onListDensityChange("ultra-compact")}>
              Ultra-compact
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      <div
        className="inline-flex items-center gap-0.5 rounded-md p-0.5"
        style={{
          background: "var(--hf-bg-2)",
          border: "1px solid var(--hf-bd)",
        }}
        role="group"
        aria-label="View mode"
      >
        <ViewToggleButton
          active={viewMode === "grid"}
          onClick={() => onViewModeChange("grid")}
          ariaLabel="Grid view"
        >
          <LayoutGrid className="h-3.5 w-3.5" />
        </ViewToggleButton>
        <ViewToggleButton
          active={viewMode === "list"}
          onClick={() => onViewModeChange("list")}
          ariaLabel="List view"
        >
          <List className="h-3.5 w-3.5" />
        </ViewToggleButton>
      </div>
    </>
  );
}
