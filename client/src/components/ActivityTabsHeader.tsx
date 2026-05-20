import { useLocation } from "wouter";

type ActiveTab = "queue" | "history" | "blocklist";

interface Tab {
  id: ActiveTab;
  label: string;
  url: string;
  legacyUrls?: string[];
}

const tabs: Tab[] = [
  { id: "queue", label: "Queue", url: "/activity/queue", legacyUrls: ["/downloads", "/activity"] },
  { id: "history", label: "History", url: "/activity/history" },
  { id: "blocklist", label: "Blocklist", url: "/activity/blocklist" },
];

interface ActivityTabsHeaderProps {
  active: ActiveTab;
  /** Optional counts shown on the right of each tab label. */
  counts?: Partial<Record<ActiveTab, number>>;
}

export default function ActivityTabsHeader({ active, counts }: Readonly<ActivityTabsHeaderProps>) {
  const [, navigate] = useLocation();

  return (
    <div
      className="hf-tabs-row"
      style={{ padding: 0, marginBottom: 24 }}
      role="tablist"
      aria-label="Activity sections"
    >
      {tabs.map((tab) => {
        const isActive = tab.id === active;
        const ct = counts?.[tab.id];
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            className={`hf-tab${isActive ? " active" : ""}`}
            onClick={() => navigate(tab.url)}
            data-testid={`tab-activity-${tab.id}`}
          >
            {tab.label}
            {ct != null && ct > 0 && <span className="ct">{ct}</span>}
          </button>
        );
      })}
    </div>
  );
}
