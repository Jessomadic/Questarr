import { useLocation } from "wouter";

type SystemTab = "status" | "tasks" | "logs";

interface Tab {
  id: SystemTab;
  label: string;
  url: string;
}

const tabs: Tab[] = [
  { id: "status", label: "Status", url: "/system/status" },
  { id: "tasks", label: "Tasks", url: "/system/tasks" },
  { id: "logs", label: "Logs", url: "/system/logs" },
];

interface SystemTabsHeaderProps {
  active: SystemTab;
}

/**
 * Shared System sub-navigation. The sidebar's single "System" entry points at
 * /system/status, so Tasks and Logs need in-page tabs to be reachable.
 */
export default function SystemTabsHeader({ active }: Readonly<SystemTabsHeaderProps>) {
  const [, navigate] = useLocation();

  return (
    <div
      className="hf-tabs-row"
      style={{ padding: 0, marginBottom: 24 }}
      role="tablist"
      aria-label="System sections"
    >
      {tabs.map((tab) => {
        const isActive = tab.id === active;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            className={`hf-tab${isActive ? " active" : ""}`}
            onClick={() => navigate(tab.url)}
            data-testid={`system-tab-${tab.id}`}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
