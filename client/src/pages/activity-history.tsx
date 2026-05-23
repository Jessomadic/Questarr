import { useQuery } from "@tanstack/react-query";
import { Clock3, RefreshCw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { apiRequest } from "@/lib/queryClient";
import { formatBytes } from "@/lib/downloads-utils";
import ActivityTabsHeader from "@/components/ActivityTabsHeader";

interface ActivityHistoryEvent {
  id: string;
  gameId: string;
  gameTitle: string;
  downloadId: string;
  eventType: string;
  source: string;
  title: string;
  message: string;
  releaseTitle: string;
  indexerName: string | null;
  downloadClientName: string | null;
  downloadType: "torrent" | "usenet";
  status: string;
  fileSize?: number | null;
  createdAt: string | number | Date | null;
}

interface ActivityHistoryResponse {
  items: ActivityHistoryEvent[];
  total: number;
}

function formatDate(value: ActivityHistoryEvent["createdAt"]): string {
  if (!value) return "Unknown";
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function statusVariant(status: string): "default" | "secondary" | "destructive" | "outline" {
  if (status === "completed") return "secondary";
  if (status === "failed" || status === "error") return "destructive";
  if (status === "paused") return "outline";
  return "default";
}

export default function ActivityHistoryPage() {
  const { data, isFetching, refetch } = useQuery<ActivityHistoryResponse>({
    queryKey: ["/api/activity/history"],
    queryFn: async () => {
      const response = await apiRequest("GET", "/api/activity/history");
      return response.json();
    },
  });

  const items = data?.items ?? [];

  return (
    <div className="h-full overflow-auto p-4 md:p-6 space-y-4">
      <ActivityTabsHeader active="history" counts={{ history: data?.total ?? 0 }} />
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Clock3 className="h-5 w-5 text-muted-foreground" />
            <h1 className="hf-page-h1">History</h1>
            <Badge variant="secondary">{data?.total ?? 0}</Badge>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Download lifecycle events tracked from Questarr-linked Usenet and torrent downloads.
          </p>
        </div>
        <Button variant="outline" onClick={() => void refetch()} disabled={isFetching}>
          <RefreshCw className={isFetching ? "animate-spin" : ""} />
          Refresh
        </Button>
      </div>

      <Card className="rounded-md">
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="h-9">Release</TableHead>
                <TableHead className="h-9">Game</TableHead>
                <TableHead className="h-9">Event</TableHead>
                <TableHead className="h-9">Client</TableHead>
                <TableHead className="h-9">Size</TableHead>
                <TableHead className="h-9">Date</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">
                    No tracked download history yet.
                  </TableCell>
                </TableRow>
              ) : (
                items.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell className="py-3">
                      <div className="font-medium">{item.releaseTitle}</div>
                      <div className="text-xs text-muted-foreground">{item.downloadId}</div>
                    </TableCell>
                    <TableCell className="py-3">{item.gameTitle}</TableCell>
                    <TableCell className="py-3">
                      <Badge variant={statusVariant(item.status)}>{item.eventType}</Badge>
                    </TableCell>
                    <TableCell className="py-3">
                      <div>{item.downloadClientName ?? "Unknown"}</div>
                      <div className="text-xs uppercase text-muted-foreground">
                        {item.downloadType}
                      </div>
                    </TableCell>
                    <TableCell className="py-3">
                      {item.fileSize ? formatBytes(item.fileSize) : "-"}
                    </TableCell>
                    <TableCell className="py-3">{formatDate(item.createdAt)}</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
