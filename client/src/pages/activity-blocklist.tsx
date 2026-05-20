import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, RefreshCw, Trash2 } from "lucide-react";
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
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import ActivityTabsHeader from "@/components/ActivityTabsHeader";

interface BlocklistItem {
  id: string;
  gameId: string;
  gameTitle: string;
  releaseTitle: string;
  indexerName: string | null;
  createdAt: string | number | Date | null;
}

interface BlocklistResponse {
  items: BlocklistItem[];
  total: number;
}

function formatDate(value: BlocklistItem["createdAt"]): string {
  if (!value) return "Unknown";
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

export default function ActivityBlocklistPage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data, isFetching, refetch } = useQuery<BlocklistResponse>({
    queryKey: ["/api/activity/blocklist"],
    queryFn: async () => {
      const response = await apiRequest("GET", "/api/activity/blocklist");
      return response.json();
    },
  });

  const removeMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiRequest("DELETE", `/api/activity/blocklist/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/activity/blocklist"] });
      queryClient.invalidateQueries({ queryKey: ["/api/blacklist"] });
      toast({ description: "Release removed from blocklist" });
    },
    onError: () => {
      toast({ description: "Failed to remove blocklist entry", variant: "destructive" });
    },
  });

  const items = data?.items ?? [];

  return (
    <div className="h-full overflow-auto p-4 md:p-6 space-y-4">
      <ActivityTabsHeader active="blocklist" counts={{ blocklist: data?.total ?? 0 }} />
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Ban className="h-5 w-5 text-muted-foreground" />
            <h1 className="hf-page-h1">Blocklist</h1>
            <Badge variant="secondary">{data?.total ?? 0}</Badge>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Releases rejected for a game and excluded from future manual search results.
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
                <TableHead className="h-9">Indexer</TableHead>
                <TableHead className="h-9">Added</TableHead>
                <TableHead className="h-9 w-20 text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="py-8 text-center text-muted-foreground">
                    No blocked releases.
                  </TableCell>
                </TableRow>
              ) : (
                items.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell className="py-3 font-medium">{item.releaseTitle}</TableCell>
                    <TableCell className="py-3">{item.gameTitle}</TableCell>
                    <TableCell className="py-3">{item.indexerName ?? "-"}</TableCell>
                    <TableCell className="py-3">{formatDate(item.createdAt)}</TableCell>
                    <TableCell className="py-3 text-right">
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Remove ${item.releaseTitle} from blocklist`}
                        disabled={removeMutation.isPending}
                        onClick={() => removeMutation.mutate(item.id)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </TableCell>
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
