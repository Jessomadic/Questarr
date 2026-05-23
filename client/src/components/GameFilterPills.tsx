import { Search, Download, RefreshCw, EyeOff } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

interface GameFilterPillsProps {
  showSearchResultsOnly: boolean;
  setShowSearchResultsOnly: (value: boolean) => void;
  showDownloadsOnly: boolean;
  setShowDownloadsOnly: (value: boolean | ((prev: boolean) => boolean)) => void;
  showUpdateAvailableOnly?: boolean;
  setShowUpdateAvailableOnly?: (value: boolean | ((prev: boolean) => boolean)) => void;
  showHiddenOnly?: boolean;
  setShowHiddenOnly?: (value: boolean | ((prev: boolean) => boolean)) => void;
}

interface ChipProps {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
  ariaLabel: string;
}

function Chip({ active, onClick, icon, label, ariaLabel }: Readonly<ChipProps>) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={ariaLabel}
      aria-pressed={active}
      className={`hf-chip${active ? " active" : ""}`}
    >
      {icon}
      {label}
    </button>
  );
}

export default function GameFilterPills({
  showSearchResultsOnly,
  setShowSearchResultsOnly,
  showDownloadsOnly,
  setShowDownloadsOnly,
  showUpdateAvailableOnly = false,
  setShowUpdateAvailableOnly,
  showHiddenOnly = false,
  setShowHiddenOnly,
}: Readonly<GameFilterPillsProps>) {
  return (
    <>
      <Chip
        active={showSearchResultsOnly}
        onClick={() => setShowSearchResultsOnly(!showSearchResultsOnly)}
        icon={<Search className="h-3 w-3" />}
        label="Has results"
        ariaLabel="Show games with search results only"
      />
      <Tooltip>
        <TooltipTrigger asChild>
          <Chip
            active={showDownloadsOnly}
            onClick={() => setShowDownloadsOnly((v) => !v)}
            icon={<Download className="h-3 w-3" />}
            label="Has downloads"
            ariaLabel={showDownloadsOnly ? "Show all games" : "Show games with downloads only"}
          />
        </TooltipTrigger>
        <TooltipContent>{showDownloadsOnly ? "Show all" : "Has downloads"}</TooltipContent>
      </Tooltip>
      {setShowUpdateAvailableOnly && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Chip
              active={showUpdateAvailableOnly}
              onClick={() => setShowUpdateAvailableOnly((v) => !v)}
              icon={<RefreshCw className="h-3 w-3" />}
              label="Update available"
              ariaLabel={
                showUpdateAvailableOnly ? "Show all games" : "Show games with update downloads only"
              }
            />
          </TooltipTrigger>
          <TooltipContent>
            {showUpdateAvailableOnly ? "Show all" : "Has update downloads"}
          </TooltipContent>
        </Tooltip>
      )}
      {setShowHiddenOnly && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Chip
              active={showHiddenOnly}
              onClick={() => setShowHiddenOnly((v) => !v)}
              icon={<EyeOff className="h-3 w-3" />}
              label="Hidden"
              ariaLabel={showHiddenOnly ? "Show visible games" : "Show hidden games only"}
            />
          </TooltipTrigger>
          <TooltipContent>{showHiddenOnly ? "Show visible games" : "Hidden games"}</TooltipContent>
        </Tooltip>
      )}
    </>
  );
}
