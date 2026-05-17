import { useQuery } from "@tanstack/react-query";
import { FileText, RefreshCw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { apiRequest } from "@/lib/queryClient";

interface LogLine {
  id: number;
  line: string;
}

interface LogsResponse {
  items: LogLine[];
  total: number;
  logPath: string;
}

export default function SystemLogsPage() {
  const { data, isFetching, refetch } = useQuery<LogsResponse>({
    queryKey: ["/api/system/logs"],
    queryFn: async () => {
      const response = await apiRequest("GET", "/api/system/logs?limit=300");
      return response.json();
    },
  });

  return (
    <div className="h-full overflow-auto p-4 md:p-6 space-y-4">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <FileText className="h-5 w-5 text-muted-foreground" />
            <h2 className="text-lg font-semibold tracking-normal">Logs</h2>
            <Badge variant="secondary">{data?.total ?? 0}</Badge>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Recent server log lines with tokens, API keys, passwords, and bearer credentials
            redacted.
          </p>
        </div>
        <Button variant="outline" onClick={() => void refetch()} disabled={isFetching}>
          <RefreshCw className={isFetching ? "animate-spin" : ""} />
          Refresh
        </Button>
      </div>

      <Card className="rounded-md">
        <CardContent className="p-0">
          <div className="border-b px-3 py-2 text-xs text-muted-foreground break-all">
            {data?.logPath ?? "server.log"}
          </div>
          <div className="max-h-[70vh] overflow-auto">
            {(data?.items ?? []).length === 0 ? (
              <div className="py-8 text-center text-sm text-muted-foreground">
                No log lines are available yet.
              </div>
            ) : (
              <pre className="whitespace-pre-wrap break-words p-3 text-xs leading-relaxed">
                {(data?.items ?? []).map((item) => item.line).join("\n")}
              </pre>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
