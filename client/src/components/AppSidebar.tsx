import {
  Home,
  Library as LibraryIcon,
  Download,
  Calendar,
  Settings,
  Compass,
  Newspaper,
  Rss,
  PieChart,
  ServerCog,
  Bookmark,
} from "lucide-react";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { type Game, type DownloadStatus } from "@shared/schema";
import { useAuth } from "@/lib/auth";

interface NavItem {
  title: string;
  url: string;
  icon: typeof Home;
  legacyUrls?: string[];
  alert?: boolean;
}

interface NavGroup {
  items: NavItem[];
}

const navGroups: NavGroup[] = [
  {
    items: [
      { title: "Dashboard", url: "/", icon: Home },
      { title: "Discover", url: "/discover", icon: Compass },
      { title: "Library", url: "/library", icon: LibraryIcon },
      {
        title: "Downloads",
        url: "/activity/queue",
        icon: Download,
        legacyUrls: ["/downloads", "/activity", "/activity/history", "/activity/blocklist"],
      },
      { title: "Calendar", url: "/calendar", icon: Calendar },
      {
        title: "Wishlist",
        url: "/wanted",
        icon: Bookmark,
        legacyUrls: ["/wishlist"],
      },
      { title: "xREL.to", url: "/xrel", icon: Newspaper },
      { title: "RSS Feeds", url: "/rss", icon: Rss },
      { title: "Stats", url: "/stats", icon: PieChart },
    ],
  },
  {
    items: [
      {
        title: "Settings",
        url: "/settings",
        icon: Settings,
        legacyUrls: [
          "/indexers",
          "/downloaders",
          "/settings/profiles",
          "/settings/media-management",
          "/settings/indexers",
          "/settings/download-clients",
          "/settings/connect",
        ],
      },
      {
        title: "System",
        url: "/system/status",
        icon: ServerCog,
        legacyUrls: ["/system/tasks", "/system/logs"],
      },
    ],
  },
];

interface StorageInfo {
  downloaderId: string;
  downloaderName: string;
  freeSpace: number;
  totalSpace?: number;
  error?: string;
}

interface AppSidebarProps {
  activeItem?: string;
  onNavigate?: (url: string) => void;
}

function formatTB(bytes: number): string {
  if (!bytes || bytes < 0) return "0";
  const tb = bytes / 1024 ** 4;
  if (tb >= 1) return tb.toFixed(2);
  const gb = bytes / 1024 ** 3;
  return gb.toFixed(0);
}

function formatTBUnit(bytes: number): string {
  if (bytes >= 1024 ** 4) return "TB";
  return "GB";
}

export default function AppSidebar({ activeItem = "/", onNavigate }: Readonly<AppSidebarProps>) {
  const { logout, user } = useAuth();

  const { data: games = [] } = useQuery<Game[]>({
    queryKey: ["/api/games"],
  });

  const { data: downloadsData } = useQuery<{ downloads: DownloadStatus[] }>({
    queryKey: ["/api/downloads"],
    refetchInterval: 5000,
  });

  const { data: storageInfo = [] } = useQuery<StorageInfo[]>({
    queryKey: ["/api/downloaders/storage"],
    refetchInterval: 5 * 60 * 1000,
  });

  const { libraryCount, wantedCount } = useMemo(() => {
    return games.reduce(
      (counts, g) => {
        if (["owned", "completed", "downloading"].includes(g.status)) {
          counts.libraryCount++;
        } else if (g.status === "wanted") {
          counts.wantedCount++;
        }
        return counts;
      },
      { libraryCount: 0, wantedCount: 0 }
    );
  }, [games]);

  const activeDownloadsCount =
    downloadsData?.downloads?.filter((d) => d.status === "downloading").length ?? 0;

  const badges: Record<string, { value: number; alert?: boolean } | undefined> = {
    Library: libraryCount > 0 ? { value: libraryCount } : undefined,
    Wishlist: wantedCount > 0 ? { value: wantedCount } : undefined,
    Downloads: activeDownloadsCount > 0 ? { value: activeDownloadsCount, alert: true } : undefined,
  };

  const isActive = (item: NavItem): boolean => {
    if (activeItem === item.url) return true;
    if (item.legacyUrls?.includes(activeItem)) return true;
    const depth = item.url.split("/").filter(Boolean).length;
    if (depth > 1 && activeItem.startsWith(`${item.url}/`)) return true;
    return false;
  };

  // Aggregate free/total across downloaders for the ambient disk indicator.
  const disk = useMemo(() => {
    if (storageInfo.length === 0) return null;
    const free = storageInfo.reduce((sum, s) => sum + (s.freeSpace ?? 0), 0);
    const total = storageInfo.reduce((sum, s) => sum + (s.totalSpace ?? 0), 0);
    if (!total) return { free, total: 0, pct: 0 };
    const used = total - free;
    const pct = Math.max(0, Math.min(100, (used / total) * 100));
    return { free, total, pct };
  }, [storageInfo]);

  const userInitial = (user?.username ?? "?").charAt(0).toUpperCase();

  return (
    <aside className="hf-side" data-testid="sidebar-main">
      <div className="hf-brand">
        <div className="hf-brand-mark" aria-hidden="true">
          Q
        </div>
        <div className="min-w-0 flex-1">
          <div className="hf-brand-name">Questarr</div>
          <div className="hf-brand-ver">v1.3.0</div>
        </div>
      </div>

      {navGroups.map((group, gIdx) => (
        <div key={gIdx} className="contents">
          {gIdx > 0 && <div className="hf-nav-divider" />}
          {group.items.map((item) => {
            const Icon = item.icon;
            const active = isActive(item);
            const badge = badges[item.title];
            return (
              <button
                key={item.title}
                type="button"
                onClick={() => onNavigate?.(item.url)}
                className={`hf-nav-item${active ? " active" : ""}`}
                aria-current={active ? "page" : undefined}
                data-testid={`nav-${item.title.toLowerCase().replace(/[\s.]+/g, "-")}`}
              >
                <span className="hf-nav-ico">
                  <Icon strokeWidth={1.75} />
                </span>
                <span className="hf-nav-label">{item.title}</span>
                {badge && (
                  <span className={`hf-nav-badge${badge.alert ? " alert" : ""}`}>
                    {badge.value}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      ))}

      <div className="hf-side-foot">
        {disk && disk.total > 0 && (
          <div className="hf-disk" aria-label="Disk usage">
            <div className="hf-disk-label">
              <span>Disk</span>
              <span className="hf-disk-val">
                <b>{formatTB(disk.total - disk.free)}</b> / {formatTB(disk.total)}{" "}
                {formatTBUnit(disk.total)}
              </span>
            </div>
            <div className="hf-disk-bar">
              <div style={{ width: `${disk.pct}%` }} />
            </div>
          </div>
        )}

        <button
          type="button"
          className="hf-user"
          onClick={() => logout()}
          aria-label="User menu — click to log out"
          data-testid="button-user-menu"
        >
          <div className="hf-avatar" aria-hidden="true">
            {userInitial}
          </div>
          <div className="min-w-0 flex-1">
            <div className="hf-user-who">{user?.username ?? "User"}</div>
            <div className="hf-user-role">Sign out</div>
          </div>
          <span className="hf-user-cog" aria-hidden="true">
            <Settings size={13} strokeWidth={1.75} />
          </span>
        </button>
      </div>
    </aside>
  );
}
