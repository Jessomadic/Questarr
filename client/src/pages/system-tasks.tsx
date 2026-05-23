import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Clock3, Play, RefreshCw, ShieldCheck } from "lucide-react";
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
import SystemTabsHeader from "@/components/SystemTabsHeader";

interface SystemTask {
  name: string;
  title: string;
  description: string;
}

interface SystemTasksResponse {
  items: SystemTask[];
  total: number;
}

interface BackupItem {
  name: string;
  path: string;
  size: number;
  createdAt: string | number | Date;
}

interface BackupsResponse {
  items: BackupItem[];
  total: number;
  backupDir: string;
}

function formatDate(value: BackupItem["createdAt"]): string {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

export default function SystemTasksPage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data, isFetching, refetch } = useQuery<SystemTasksResponse>({
    queryKey: ["/api/system/tasks"],
    queryFn: async () => {
      const response = await apiRequest("GET", "/api/system/tasks");
      return response.json();
    },
  });
  const { data: backups } = useQuery<BackupsResponse>({
    queryKey: ["/api/system/backups"],
    queryFn: async () => {
      const response = await apiRequest("GET", "/api/system/backups");
      return response.json();
    },
  });

  const runTaskMutation = useMutation({
    mutationFn: async (name: string) => {
      const response = await apiRequest("POST", `/api/system/tasks/${name}/run`);
      return response.json();
    },
    onSuccess: (result: { name: string; durationMs: number }) => {
      toast({
        title: "Task completed",
        description: `${result.name} finished in ${result.durationMs}ms.`,
      });
    },
    onError: () => {
      toast({ title: "Task failed", variant: "destructive" });
    },
  });

  const backupMutation = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("POST", "/api/system/backups");
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/system/backups"] });
      toast({ title: "Backup created" });
    },
    onError: () => {
      toast({ title: "Backup failed", variant: "destructive" });
    },
  });

  return (
    <div className="h-full overflow-auto p-4 md:p-6 space-y-4">
      <SystemTabsHeader active="tasks" />
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Clock3 className="h-5 w-5 text-muted-foreground" />
            <h1 className="hf-page-h1">Tasks</h1>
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
            <span style={{ color: "var(--hf-fg)" }}>{data?.total ?? 0}</span> jobs · manual run
          </p>
          <p className="mt-2 text-sm text-muted-foreground">
            Run release-stabilization maintenance jobs manually.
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
                <TableHead className="h-9">Task</TableHead>
                <TableHead className="h-9">Description</TableHead>
                <TableHead className="h-9 w-24 text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(data?.items ?? []).map((task) => (
                <TableRow key={task.name}>
                  <TableCell className="py-3 font-medium">{task.title}</TableCell>
                  <TableCell className="py-3 text-muted-foreground">{task.description}</TableCell>
                  <TableCell className="py-3 text-right">
                    <Button
                      size="icon"
                      variant="ghost"
                      disabled={runTaskMutation.isPending}
                      onClick={() => runTaskMutation.mutate(task.name)}
                      aria-label={`Run ${task.title}`}
                    >
                      <Play className="h-4 w-4" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card className="rounded-md">
        <CardContent className="p-0">
          <div className="flex items-center justify-between gap-3 border-b p-3">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-muted-foreground" />
              <div
                className="hf-display"
                style={{ fontSize: 13.5, fontWeight: 600, color: "var(--hf-fg)" }}
              >
                Backups
              </div>
              {backups?.total != null && (
                <span className="hf-mono" style={{ fontSize: 11, color: "var(--hf-fg-3)" }}>
                  · {backups.total}
                </span>
              )}
            </div>
            <Button
              size="sm"
              onClick={() => backupMutation.mutate()}
              disabled={backupMutation.isPending}
            >
              Create backup
            </Button>
          </div>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="h-9">Name</TableHead>
                <TableHead className="h-9">Created</TableHead>
                <TableHead className="h-9">Path</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(backups?.items ?? []).length === 0 ? (
                <TableRow>
                  <TableCell colSpan={3} className="py-8 text-center text-muted-foreground">
                    No backups have been created.
                  </TableCell>
                </TableRow>
              ) : (
                backups!.items.map((backup) => (
                  <TableRow key={backup.path}>
                    <TableCell className="py-3 font-medium">{backup.name}</TableCell>
                    <TableCell className="py-3">{formatDate(backup.createdAt)}</TableCell>
                    <TableCell className="py-3 break-all text-muted-foreground">
                      {backup.path}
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
