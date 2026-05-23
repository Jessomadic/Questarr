import { useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import type { Indexer, Downloader } from "@shared/schema";

type SettingsTab = "general" | "indexers" | "downloaders" | "profiles" | "media";

interface Tab {
  id: SettingsTab;
  label: string;
  url: string;
}

const tabs: Tab[] = [
  { id: "general", label: "General", url: "/settings" },
  { id: "indexers", label: "Indexers", url: "/settings/indexers" },
  { id: "downloaders", label: "Downloaders", url: "/settings/download-clients" },
  { id: "profiles", label: "Profiles", url: "/settings/profiles" },
  { id: "media", label: "Media management", url: "/settings/media-management" },
];

interface SettingsTabsHeaderProps {
  active: SettingsTab;
}

/**
 * Shared settings sub-navigation (the design's `.set-sub` segmented control).
 * Lives at the top of every settings sub-route so Indexers / Downloaders /
 * General are reachable from each other — they consolidated under Settings in
 * the sidebar and previously had no in-page navigation between them.
 */
export default function SettingsTabsHeader({ active }: Readonly<SettingsTabsHeaderProps>) {
  const [, navigate] = useLocation();

  const { data: indexers = [] } = useQuery<Indexer[]>({ queryKey: ["/api/indexers"] });
  const { data: downloaders = [] } = useQuery<Downloader[]>({ queryKey: ["/api/downloaders"] });

  const counts: Partial<Record<SettingsTab, number>> = {
    indexers: indexers.length,
    downloaders: downloaders.length,
  };

  return (
    <div className="mb-6 flex items-center gap-3 flex-wrap">
      <div className="hf-set-sub" role="tablist" aria-label="Settings sections">
        {tabs.map((tab) => {
          const isActive = tab.id === active;
          const count = counts[tab.id];
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              className={`item${isActive ? " active" : ""}`}
              onClick={() => navigate(tab.url)}
              data-testid={`settings-tab-${tab.id}`}
            >
              {tab.label}
              {count != null && count > 0 && <span className="num">{count}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
