import { useQuery } from "@tanstack/react-query";
import { FileText, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/queryClient";
import SystemTabsHeader from "@/components/SystemTabsHeader";

interface LogLine {
  id: number;
  line: string;
}

interface LogsResponse {
  items: LogLine[];
  total: number;
  logPath: string;
}

// Best-effort log-level detection so we can colour each line. Matches
// "INFO ", "[INFO]", "level=info", etc.
function detectLevel(line: string): "info" | "warn" | "error" | "debug" | undefined {
  const upper = line.toUpperCase();
  if (/\b(ERROR|ERR|FATAL|PANIC)\b/.test(upper)) return "error";
  if (/\b(WARN|WARNING)\b/.test(upper)) return "warn";
  if (/\b(DEBUG|TRACE)\b/.test(upper)) return "debug";
  if (/\b(INFO|NOTICE)\b/.test(upper)) return "info";
  return undefined;
}

function levelColor(level: ReturnType<typeof detectLevel>): string {
  if (level === "error") return "var(--hf-err)";
  if (level === "warn") return "var(--hf-warn)";
  if (level === "debug") return "var(--hf-fg-3)";
  return "var(--hf-fg-2)";
}

export default function SystemLogsPage() {
  const { data, isFetching, refetch } = useQuery<LogsResponse>({
    queryKey: ["/api/system/logs"],
    queryFn: async () => {
      const response = await apiRequest("GET", "/api/system/logs?limit=300");
      return response.json();
    },
  });

  const lines = data?.items ?? [];

  return (
    <div className="h-full overflow-auto p-4 md:p-6 space-y-4">
      <SystemTabsHeader active="logs" />
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <FileText className="h-5 w-5 text-muted-foreground" />
            <h1 className="hf-page-h1">Logs</h1>
          </div>
          <p
            className="hf-mono mt-1"
            style={{
              fontSize: 10.5,
              letterSpacing: ".08em",
              color: "var(--hf-fg-3)",
              textTransform: "uppercase",
            }}
          >
            <span style={{ color: "var(--hf-fg)" }}>{data?.total ?? 0}</span> lines · secrets
            redacted
          </p>
          <p className="mt-2 text-sm text-muted-foreground">
            Recent server log lines with tokens, API keys, passwords, and bearer credentials
            redacted.
          </p>
        </div>
        <Button variant="outline" onClick={() => void refetch()} disabled={isFetching}>
          <RefreshCw className={isFetching ? "animate-spin" : ""} />
          Refresh
        </Button>
      </div>

      <div className="hf-card overflow-hidden">
        <div
          className="hf-mono flex items-center justify-between gap-2 border-b px-3 py-2"
          style={{
            fontSize: 10.5,
            color: "var(--hf-fg-3)",
            letterSpacing: ".04em",
            borderColor: "var(--hf-bd)",
            background: "var(--hf-bg)",
          }}
        >
          <span className="break-all">{data?.logPath ?? "server.log"}</span>
          <span style={{ color: "var(--hf-fg-3)" }}>tail · last {lines.length}</span>
        </div>
        <div className="max-h-[70vh] overflow-auto" style={{ background: "var(--hf-bg)" }}>
          {lines.length === 0 ? (
            <div className="py-8 text-center text-sm text-muted-foreground">
              No log lines are available yet.
            </div>
          ) : (
            <pre
              className="hf-mono whitespace-pre-wrap break-words p-3"
              style={{
                fontSize: 11,
                lineHeight: 1.6,
                color: "var(--hf-fg-2)",
              }}
            >
              {lines.map((item) => {
                const level = detectLevel(item.line);
                return (
                  <div
                    key={item.id}
                    style={{
                      color: levelColor(level),
                      display: "block",
                    }}
                  >
                    {item.line}
                  </div>
                );
              })}
            </pre>
          )}
        </div>
      </div>
    </div>
  );
}
