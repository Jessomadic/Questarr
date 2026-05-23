import { useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { RefreshCw, ExternalLink } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { safeUrl } from "@/lib/utils";
import type { RssFeed, RssFeedItem } from "@shared/schema";

function formatRelative(value: Date | string | null | undefined): string {
  if (!value) return "never";
  const time = typeof value === "string" ? new Date(value).getTime() : value.getTime();
  if (!Number.isFinite(time)) return "never";
  const diffSec = Math.max(0, Math.floor((Date.now() - time) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return `${Math.floor(diffHr / 24)}d ago`;
}

/**
 * RSS feeds management table (design page 11): one row per configured feed
 * showing status, total entries, IGDB-matched count, and last poll time.
 * Sits above the recent-items browser.
 */
export default function RssFeedsTable() {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: feeds = [] } = useQuery<RssFeed[]>({ queryKey: ["/api/rss/feeds"] });
  const { data: items = [] } = useQuery<RssFeedItem[]>({
    queryKey: ["/api/rss/items"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/rss/items?limit=500");
      return res.json();
    },
  });

  const perFeed = useMemo(() => {
    const map = new Map<string, { entries: number; matched: number }>();
    for (const it of items) {
      const e = map.get(it.feedId) ?? { entries: 0, matched: 0 };
      e.entries++;
      if (it.igdbGameId != null) e.matched++;
      map.set(it.feedId, e);
    }
    return map;
  }, [items]);

  const refreshMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/rss/refresh");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/rss/feeds"] });
      queryClient.invalidateQueries({ queryKey: ["/api/rss/items"] });
      toast({ description: "RSS feeds refreshed" });
    },
    onError: () => {
      toast({ description: "Failed to refresh feeds", variant: "destructive" });
    },
  });

  if (feeds.length === 0) return null;

  return (
    <div className="hf-card overflow-hidden">
      <div className="hf-card-h">
        <h3>Feeds</h3>
        <span className="hf-mono hf-fg3" style={{ fontSize: 10 }}>
          · {feeds.filter((f) => f.enabled).length} active
        </span>
        <span className="hf-spacer" />
        <button
          type="button"
          className="hf-btn sm ghost"
          onClick={() => refreshMutation.mutate()}
          disabled={refreshMutation.isPending}
        >
          <RefreshCw size={12} className={refreshMutation.isPending ? "animate-spin" : ""} />
          Refresh all
        </button>
      </div>
      <div className="overflow-x-auto">
        <table className="hf-tbl" data-testid="table-rss-feeds">
          <thead>
            <tr>
              <th>Feed · URL</th>
              <th style={{ width: 110 }}>Status</th>
              <th style={{ width: 90 }}>Entries</th>
              <th style={{ width: 90 }}>Matched</th>
              <th style={{ width: 120 }}>Last poll</th>
              <th style={{ width: 56 }}></th>
            </tr>
          </thead>
          <tbody>
            {feeds.map((feed) => {
              const counts = perFeed.get(feed.id) ?? { entries: 0, matched: 0 };
              const tone = !feed.enabled ? "" : feed.status === "error" ? "err" : "ok";
              const label = !feed.enabled
                ? "disabled"
                : feed.status === "error"
                  ? "error"
                  : "active";
              return (
                <tr key={feed.id} data-testid={`row-rss-feed-${feed.id}`}>
                  <td>
                    <div style={{ fontWeight: 500, fontSize: 13 }}>{feed.name}</div>
                    <div
                      className="hf-mono truncate"
                      style={{
                        fontSize: 10.5,
                        color: "var(--hf-fg-3)",
                        marginTop: 2,
                        maxWidth: 360,
                      }}
                    >
                      {feed.url}
                    </div>
                  </td>
                  <td>
                    <span className={`hf-pill ${tone}`} title={feed.errorMessage ?? undefined}>
                      <span className="dot" />
                      {label}
                    </span>
                  </td>
                  <td className="hf-mono hf-fg2">{counts.entries}</td>
                  <td
                    className="hf-mono"
                    style={{ color: counts.matched > 0 ? "var(--hf-ok)" : "var(--hf-fg-3)" }}
                  >
                    {counts.matched}
                  </td>
                  <td className="hf-mono hf-fg3" style={{ fontSize: 11 }}>
                    {formatRelative(feed.lastCheck as unknown as Date | string)}
                  </td>
                  <td>
                    <a
                      href={safeUrl(feed.url)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="hf-btn sm ghost icon"
                      aria-label={`Open ${feed.name}`}
                    >
                      <ExternalLink size={12} />
                    </a>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
