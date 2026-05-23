import RssFeedList from "@/components/RssFeedList";
import RssFeedsTable from "@/components/RssFeedsTable";
import RssSettings from "@/components/RssSettings";

export default function RssPage() {
  return (
    <div className="p-6 space-y-6 h-full overflow-y-auto">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="hf-page-h1">RSS feeds</h1>
          <p
            className="hf-mono mt-1"
            style={{
              fontSize: 10.5,
              letterSpacing: ".08em",
              color: "var(--hf-fg-3)",
              textTransform: "uppercase",
            }}
          >
            Inbound release streams · auto-tracked
          </p>
          <p className="mt-2 text-sm text-muted-foreground max-w-[760px]">
            Browse and manage RSS feeds to automatically track releases.
          </p>
        </div>
        <div className="shrink-0 pt-1">
          <RssSettings />
        </div>
      </div>

      <RssFeedsTable />

      <div>
        <h2
          className="hf-display mb-3"
          style={{ fontSize: 15, fontWeight: 600, color: "var(--hf-fg)" }}
        >
          Recent items
        </h2>
        <RssFeedList />
      </div>
    </div>
  );
}
