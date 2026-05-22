import { useMemo, useState, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, authHeaders } from "@/lib/queryClient";
import { asZodType, compareEnabledPriorityName } from "@/lib/utils";
import { Plus, Edit, Trash2, X, Activity } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  FormDescription,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { RequiredFormLabel } from "@/components/ui/required-form-label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { insertDownloaderSchema, type Downloader, type InsertDownloader } from "@shared/schema";
import { useToast } from "@/hooks/use-toast";
import { getDownloadTypeColor } from "@/lib/downloads-utils";
import SettingsTabsHeader from "@/components/SettingsTabsHeader";

const downloaderTypes = [
  { value: "transmission", label: "Transmission", protocol: "torrent" },
  { value: "rtorrent", label: "rTorrent", protocol: "torrent" },
  { value: "qbittorrent", label: "qBittorrent", protocol: "torrent" },
  { value: "sabnzbd", label: "SABnzbd", protocol: "usenet" },
  { value: "nzbget", label: "NZBGet", protocol: "usenet" },
] as const;

/**
 * Check if a downloader type is for Usenet
 */
function isUsenetDownloader(type: string): boolean {
  return ["sabnzbd", "nzbget"].includes(type);
}

function PriorityControl({
  id,
  priority,
  onSave,
}: {
  id: string;
  priority: number;
  onSave: (id: string, priority: number) => void;
}) {
  const [value, setValue] = useState(priority);

  useEffect(() => {
    setValue(priority);
  }, [priority]);

  const save = (next: number) => {
    const clamped = Math.max(1, Math.min(100, next));
    if (clamped !== priority) onSave(id, clamped);
    setValue(clamped);
  };

  return (
    <div className="flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold">
      <span className="text-muted-foreground">Priority</span>
      <button
        type="button"
        className="text-muted-foreground hover:text-foreground w-3.5 text-center leading-none"
        onClick={() => save(value - 1)}
        aria-label="Decrease priority"
      >
        −
      </button>
      <input
        type="number"
        min={1}
        max={100}
        value={value}
        onChange={(e) => setValue(parseInt(e.target.value) || 1)}
        onBlur={(e) => save(parseInt(e.target.value) || 1)}
        onKeyDown={(e) => e.key === "Enter" && save(value)}
        className="w-7 bg-transparent text-center outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
        aria-label="Priority value"
      />
      <button
        type="button"
        className="text-muted-foreground hover:text-foreground w-3.5 text-center leading-none"
        onClick={() => save(value + 1)}
        aria-label="Increase priority"
      >
        +
      </button>
    </div>
  );
}

/** Parse a host from a URL for display; falls back to the raw value. */
function hostFromUrl(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/** Relative time formatter shared with the indexers table. */
function formatRelative(value: Date | string | null | undefined): string {
  if (!value) return "—";
  const time = typeof value === "string" ? new Date(value).getTime() : value.getTime();
  if (!Number.isFinite(time)) return "—";
  const diffSec = Math.max(0, Math.floor((Date.now() - time) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d ago`;
}

const DOWNLOADER_TYPE_LABELS: Record<string, string> = {
  qbittorrent: "qBittorrent",
  transmission: "Transmission",
  rtorrent: "rTorrent",
  sabnzbd: "SABnzbd",
  nzbget: "NZBGet",
};

function DownloaderRow({
  downloader,
  selected,
  onSelect,
  onTest,
  onToggleEnabled,
  onEdit,
  onDelete,
  onPriorityChange,
  testing,
}: {
  downloader: Downloader;
  selected: boolean;
  onSelect: () => void;
  onTest: () => void;
  onToggleEnabled: (enabled: boolean) => void;
  onEdit: () => void;
  onDelete: () => void;
  onPriorityChange: (priority: number) => void;
  testing: boolean;
}) {
  const host = hostFromUrl(downloader.url);
  const typeLabel = DOWNLOADER_TYPE_LABELS[downloader.type] ?? downloader.type;
  const isUsenet = isUsenetDownloader(downloader.type);
  const statusTone = downloader.enabled ? "ok" : "";
  const priorityPct = Math.max(2, Math.min(100, (downloader.priority / 50) * 100));
  const initial = (downloader.name || "?").charAt(0).toUpperCase();

  return (
    <tr
      className={selected ? "sel" : undefined}
      onClick={onSelect}
      style={{ cursor: "pointer" }}
      data-testid={`row-downloader-${downloader.id}`}
    >
      <td onClick={(e) => e.stopPropagation()}>
        <div
          aria-hidden="true"
          style={{
            width: 26,
            height: 26,
            borderRadius: 6,
            background: downloader.enabled
              ? "linear-gradient(135deg, var(--hf-elev), var(--hf-elev-2))"
              : "var(--hf-bg-2)",
            border: "1px solid var(--hf-bd-2)",
            display: "grid",
            placeItems: "center",
            fontFamily: "var(--font-display)",
            fontWeight: 700,
            fontSize: 12,
            color: downloader.enabled ? "white" : "var(--hf-fg-3)",
          }}
        >
          {initial}
        </div>
      </td>
      <td>
        <div style={{ fontWeight: 500, fontSize: 13 }}>{downloader.name}</div>
        <div className="hf-mono" style={{ fontSize: 10.5, marginTop: 2, color: "var(--hf-fg-3)" }}>
          {host}
        </div>
      </td>
      <td>
        <div className="flex flex-col gap-1">
          <span className="hf-pill">{typeLabel}</span>
          <span
            className={`text-[10px] uppercase tracking-wider ${getDownloadTypeColor(isUsenet ? "usenet" : "torrent")}`}
          >
            {isUsenet ? "Usenet" : "Torrent"}
          </span>
        </div>
      </td>
      <td onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2">
          <span
            className={`hf-pill ${statusTone}`}
            data-testid={`status-downloader-${downloader.id}`}
          >
            <span className="dot" />
            {downloader.enabled ? "enabled" : "disabled"}
          </span>
          <Switch
            checked={downloader.enabled}
            onCheckedChange={onToggleEnabled}
            data-testid={`switch-downloader-enabled-${downloader.id}`}
            aria-label={`Toggle ${downloader.name}`}
          />
        </div>
      </td>
      <td className="hf-mono" style={{ fontSize: 11.5, color: "var(--hf-fg-2)" }}>
        {downloader.category || <span style={{ color: "var(--hf-fg-3)" }}>—</span>}
      </td>
      <td onClick={(e) => e.stopPropagation()}>
        <PriorityControl
          id={downloader.id}
          priority={downloader.priority}
          onSave={(_id, priority) => onPriorityChange(priority)}
        />
        <div className="mt-1.5" style={{ width: 80 }}>
          <div
            style={{
              height: 4,
              background: "var(--hf-bg-2)",
              borderRadius: 2,
              overflow: "hidden",
            }}
          >
            <div
              style={{
                width: `${priorityPct}%`,
                height: "100%",
                background: "var(--hf-accent)",
              }}
            />
          </div>
        </div>
      </td>
      <td onClick={(e) => e.stopPropagation()}>
        <div className="flex justify-end gap-1">
          <button
            type="button"
            className="hf-btn sm ghost"
            onClick={onTest}
            disabled={testing}
            aria-label={`Test connection for ${downloader.name}`}
            data-testid={`button-test-downloader-${downloader.id}`}
          >
            <Activity className="h-3 w-3" />
            Test
          </button>
          <button
            type="button"
            className="hf-btn sm ghost icon"
            onClick={onEdit}
            aria-label={`Edit ${downloader.name}`}
            data-testid={`button-edit-downloader-${downloader.id}`}
          >
            <Edit className="h-3 w-3" />
          </button>
          <button
            type="button"
            className="hf-btn sm ghost icon"
            onClick={onDelete}
            aria-label={`Delete ${downloader.name}`}
            data-testid={`button-delete-downloader-${downloader.id}`}
          >
            <Trash2 className="h-3 w-3" />
          </button>
        </div>
      </td>
    </tr>
  );
}

function DownloaderDetailPanel({
  downloader,
  onEdit,
  onDelete,
  onTest,
  testing,
  onClose,
}: {
  downloader: Downloader;
  onEdit: () => void;
  onDelete: () => void;
  onTest: () => void;
  testing: boolean;
  onClose: () => void;
}) {
  const isUsenet = isUsenetDownloader(downloader.type);
  const typeLabel = DOWNLOADER_TYPE_LABELS[downloader.type] ?? downloader.type;

  const facts: Array<{ k: string; v: React.ReactNode }> = [
    {
      k: "URL",
      v: <span className="hf-mono break-all">{downloader.url}</span>,
    },
    {
      k: "Type",
      v: `${typeLabel} · ${isUsenet ? "Usenet" : "Torrent"}`,
    },
    {
      k: "Priority",
      v: `${downloader.priority} · ${downloader.priority >= 20 ? "first choice" : downloader.priority >= 10 ? "mid pack" : "fallback"}`,
    },
    {
      k: "Category",
      v: downloader.category || <span style={{ color: "var(--hf-fg-3)" }}>—</span>,
    },
    ...(downloader.label ? [{ k: "Label", v: downloader.label }] : []),
    ...(!isUsenet && downloader.downloadPath
      ? [
          {
            k: "Download path",
            v: <span className="hf-mono break-all">{downloader.downloadPath}</span>,
          },
        ]
      : []),
    {
      k: "Authentication",
      v: downloader.username ? (
        <span style={{ color: "var(--hf-ok)" }}>
          credentialed (<span className="hf-mono">{downloader.username}</span>)
        </span>
      ) : (
        <span style={{ color: "var(--hf-fg-3)" }}>none</span>
      ),
    },
    {
      k: "TLS",
      v: downloader.useSsl ? (
        <span style={{ color: "var(--hf-ok)" }}>SSL enabled</span>
      ) : (
        <span style={{ color: "var(--hf-fg-3)" }}>plain</span>
      ),
    },
    {
      k: "Last updated",
      v: (
        <span className="hf-mono" style={{ fontSize: 11.5 }}>
          {formatRelative(downloader.updatedAt as unknown as Date | string)}
        </span>
      ),
    },
  ];

  return (
    <div className="hf-card" data-testid={`detail-downloader-${downloader.id}`}>
      <div className="hf-card-h">
        <div
          aria-hidden="true"
          style={{
            width: 24,
            height: 24,
            borderRadius: 5,
            background: "linear-gradient(135deg, var(--hf-elev), var(--hf-elev-2))",
            display: "grid",
            placeItems: "center",
            fontFamily: "var(--font-display)",
            fontWeight: 700,
            fontSize: 11,
            color: "white",
            border: "1px solid var(--hf-bd-2)",
          }}
        >
          {(downloader.name || "?").charAt(0).toUpperCase()}
        </div>
        <h3>{downloader.name}</h3>
        <span
          className={`hf-pill ${downloader.enabled ? "ok" : ""}`}
          aria-label={downloader.enabled ? "Enabled" : "Disabled"}
        >
          <span className="dot" />
          {downloader.enabled ? "enabled" : "disabled"}
        </span>
        <span className="hf-spacer" />
        <button type="button" className="hf-btn sm ghost" onClick={onTest} disabled={testing}>
          <Activity className="h-3 w-3" />
          Test
        </button>
        <button type="button" className="hf-btn sm ghost" onClick={onEdit}>
          <Edit className="h-3 w-3" />
          Edit
        </button>
        <button type="button" className="hf-btn sm ghost" onClick={onDelete}>
          <Trash2 className="h-3 w-3" />
          Delete
        </button>
        <button
          type="button"
          className="hf-btn sm ghost icon"
          onClick={onClose}
          aria-label="Close detail panel"
        >
          <X className="h-3 w-3" />
        </button>
      </div>
      <div
        className="p-4"
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
          gap: "14px 24px",
        }}
      >
        {facts.map((r) => (
          <div key={r.k}>
            <div
              className="hf-mono"
              style={{
                fontSize: 10,
                letterSpacing: ".1em",
                textTransform: "uppercase",
                marginBottom: 3,
                color: "var(--hf-fg-3)",
              }}
            >
              {r.k}
            </div>
            <div style={{ fontSize: 12.5, color: "var(--hf-fg)" }}>{r.v}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function DownloadersPage() {
  const { toast } = useToast();
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingDownloader, setEditingDownloader] = useState<Downloader | null>(null);
  const [testingDownloaderId, setTestingDownloaderId] = useState<string | null>(null);
  const [selectedDownloaderId, setSelectedDownloaderId] = useState<string | null>(null);

  const { data: downloaders = [], isLoading } = useQuery<Downloader[]>({
    queryKey: ["/api/downloaders"],
  });

  const sortedActiveDownloaders = useMemo(() => {
    return [...downloaders].sort(compareEnabledPriorityName);
  }, [downloaders]);

  const selectedDownloader = useMemo(
    () => sortedActiveDownloaders.find((d) => d.id === selectedDownloaderId) ?? null,
    [sortedActiveDownloaders, selectedDownloaderId]
  );

  const addMutation = useMutation({
    mutationFn: async (data: InsertDownloader) => {
      const response = await fetch("/api/downloaders", {
        method: "POST",
        headers: authHeaders("POST", data),
        body: JSON.stringify(data),
        credentials: "include",
      });
      if (!response.ok) throw new Error("Failed to add downloader");
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/downloaders"] });
      setIsDialogOpen(false);
      setEditingDownloader(null);
      toast({ title: "Downloader added successfully" });
    },
    onError: () => {
      toast({ title: "Failed to add downloader", variant: "destructive" });
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: Partial<InsertDownloader> }) => {
      const response = await fetch(`/api/downloaders/${id}`, {
        method: "PATCH",
        headers: authHeaders("PATCH", data),
        body: JSON.stringify(data),
        credentials: "include",
      });
      if (!response.ok) throw new Error("Failed to update downloader");
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/downloaders"] });
      setIsDialogOpen(false);
      setEditingDownloader(null);
      toast({ title: "Downloader updated successfully" });
    },
    onError: () => {
      toast({ title: "Failed to update downloader", variant: "destructive" });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const response = await fetch(`/api/downloaders/${id}`, {
        method: "DELETE",
        headers: authHeaders("DELETE"),
        credentials: "include",
      });
      if (!response.ok) throw new Error("Failed to delete downloader");
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/downloaders"] });
      toast({ title: "Downloader deleted successfully" });
    },
    onError: () => {
      toast({ title: "Failed to delete downloader", variant: "destructive" });
    },
  });

  const toggleEnabledMutation = useMutation({
    mutationFn: async ({ id, enabled }: { id: string; enabled: boolean }) => {
      const response = await fetch(`/api/downloaders/${id}`, {
        method: "PATCH",
        headers: authHeaders("PATCH", { enabled }),
        body: JSON.stringify({ enabled }),
        credentials: "include",
      });
      if (!response.ok) throw new Error("Failed to toggle downloader");
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/downloaders"] });
    },
  });

  const updatePriorityMutation = useMutation({
    mutationFn: async ({ id, priority }: { id: string; priority: number }) => {
      const response = await fetch(`/api/downloaders/${id}`, {
        method: "PATCH",
        headers: authHeaders("PATCH", { priority }),
        body: JSON.stringify({ priority }),
        credentials: "include",
      });
      if (!response.ok) throw new Error("Failed to update priority");
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/downloaders"] });
    },
  });

  const testConnectionMutation = useMutation({
    mutationFn: async (data: { id?: string; formData?: InsertDownloader }) => {
      if (data.id) {
        // Test existing downloader by ID
        const response = await fetch(`/api/downloaders/${data.id}/test`, {
          method: "POST",
          headers: authHeaders("POST"),
          credentials: "include",
        });
        if (!response.ok) {
          const error = await response.json();
          throw new Error(error.error || "Failed to test downloader connection");
        }
        return response.json() as Promise<{ success: boolean; message: string }>;
      } else if (data.formData) {
        // Test with form data (new downloader)
        const response = await fetch(`/api/downloaders/test`, {
          method: "POST",
          headers: authHeaders("POST", data.formData),
          body: JSON.stringify(data.formData),
          credentials: "include",
        });
        if (!response.ok) {
          const error = await response.json();
          throw new Error(error.error || "Failed to test downloader connection");
        }
        return response.json() as Promise<{ success: boolean; message: string }>;
      } else {
        throw new Error("Either id or formData must be provided");
      }
    },
    onMutate: (data) => {
      setTestingDownloaderId(data.id || "new");
    },
    onSuccess: (data) => {
      if (data.success) {
        toast({ title: "Connection successful", description: data.message });
      } else {
        toast({ title: "Connection failed", description: data.message, variant: "destructive" });
      }
    },
    onError: (error) => {
      toast({
        title: "Test failed",
        description: error instanceof Error ? error.message : "Unknown error",
        variant: "destructive",
      });
    },
    onSettled: () => {
      setTestingDownloaderId(null);
    },
  });

  const form = useForm<InsertDownloader>({
    resolver: zodResolver(asZodType<InsertDownloader>(insertDownloaderSchema)),
    defaultValues: {
      name: "",
      type: "transmission",
      url: "",
      port: undefined,
      useSsl: false,
      urlPath: "",
      username: "",
      password: "",
      enabled: true,
      priority: 1,
      downloadPath: "",
      category: "games",
      addStopped: false,
      removeCompleted: false,
      allowSelfSignedCertificate: false,
      postImportCategory: "",
      settings: "",
    },
  });

  const onSubmit = (data: InsertDownloader) => {
    if (editingDownloader) {
      updateMutation.mutate({ id: editingDownloader.id, data });
    } else {
      addMutation.mutate(data);
    }
  };

  const handleEdit = (downloader: Downloader) => {
    setEditingDownloader(downloader);
    form.reset({
      name: downloader.name,
      type: downloader.type,
      url: downloader.url,
      port: downloader.port ?? undefined,
      useSsl: downloader.useSsl ?? false,
      urlPath: downloader.urlPath ?? "",
      username: downloader.username ?? "",
      password: downloader.password ?? "",
      enabled: downloader.enabled,
      priority: downloader.priority,
      downloadPath: downloader.downloadPath ?? "",
      category: downloader.category ?? "games",
      addStopped: downloader.addStopped ?? false,
      removeCompleted: downloader.removeCompleted ?? false,
      allowSelfSignedCertificate: downloader.allowSelfSignedCertificate ?? false,
      postImportCategory: downloader.postImportCategory ?? "",
      settings: downloader.settings ?? "",
    });
    setIsDialogOpen(true);
  };

  const handleAdd = () => {
    setEditingDownloader(null);
    form.reset({
      name: "",
      type: "transmission",
      url: "",
      port: undefined,
      useSsl: false,
      urlPath: "",
      username: "",
      password: "",
      enabled: true,
      priority: 1,
      downloadPath: "",
      category: "games",
      addStopped: false,
      removeCompleted: false,
      allowSelfSignedCertificate: false,
      postImportCategory: "",
      settings: "",
    });
    setIsDialogOpen(true);
  };

  if (isLoading) {
    return (
      <div className="p-6">
        <div className="flex items-center space-x-2">
          <div className="h-4 w-4 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          <span>Loading downloaders...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="h-full overflow-auto p-6">
      <SettingsTabsHeader active="downloaders" />
      <div className="flex justify-between items-center mb-6">
        <div>
          <h1 className="hf-page-h1">Downloaders</h1>
          <p
            className="hf-mono mt-1"
            style={{
              fontSize: 10.5,
              letterSpacing: ".08em",
              color: "var(--hf-fg-3)",
              textTransform: "uppercase",
            }}
          >
            qBittorrent · Transmission · rTorrent · SABnzbd · NZBGet
          </p>
          <p className="mt-2 text-sm text-muted-foreground">
            Manage download clients for automated downloads. Downloads are sent to enabled clients
            in priority order (lowest number first), with automatic fallback if a client fails.
          </p>
        </div>
        <Button onClick={handleAdd} data-testid="button-add-downloader">
          <Plus className="h-4 w-4 mr-2" />
          Add Downloader
        </Button>
      </div>

      {sortedActiveDownloaders.length > 0 ? (
        <div className="space-y-4 hf-settings-scale">
          <div className="hf-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="hf-tbl" data-testid="table-downloaders">
                <thead>
                  <tr>
                    <th style={{ width: 36 }}></th>
                    <th>Name · Host</th>
                    <th style={{ width: 100 }}>Type</th>
                    <th style={{ width: 120 }}>Status</th>
                    <th style={{ width: 130 }}>Category</th>
                    <th style={{ width: 110 }}>Priority</th>
                    <th style={{ width: 130 }}></th>
                  </tr>
                </thead>
                <tbody>
                  {sortedActiveDownloaders.map((downloader: Downloader) => (
                    <DownloaderRow
                      key={downloader.id}
                      downloader={downloader}
                      selected={downloader.id === selectedDownloaderId}
                      onSelect={() =>
                        setSelectedDownloaderId(
                          downloader.id === selectedDownloaderId ? null : downloader.id
                        )
                      }
                      onTest={() => testConnectionMutation.mutate({ id: downloader.id })}
                      onToggleEnabled={(enabled) =>
                        toggleEnabledMutation.mutate({ id: downloader.id, enabled })
                      }
                      onEdit={() => handleEdit(downloader)}
                      onDelete={() => deleteMutation.mutate(downloader.id)}
                      onPriorityChange={(priority) =>
                        updatePriorityMutation.mutate({ id: downloader.id, priority })
                      }
                      testing={testingDownloaderId === downloader.id}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {selectedDownloader && (
            <DownloaderDetailPanel
              downloader={selectedDownloader}
              onEdit={() => handleEdit(selectedDownloader)}
              onDelete={() => deleteMutation.mutate(selectedDownloader.id)}
              onTest={() => testConnectionMutation.mutate({ id: selectedDownloader.id })}
              testing={testingDownloaderId === selectedDownloader.id}
              onClose={() => setSelectedDownloaderId(null)}
            />
          )}
        </div>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle className="hf-display text-[15px] font-semibold">
              No downloaders configured
            </CardTitle>
            <CardDescription>
              Add your first downloader client to enable automated downloads. Supported clients
              include Transmission, rTorrent, qBittorrent, SABnzbd, and NZBGet.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button onClick={handleAdd} data-testid="button-add-downloader-empty">
              Add Downloader
            </Button>
          </CardContent>
        </Card>
      )}

      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="sm:max-w-md max-h-[90vh] flex flex-col">
          <DialogHeader>
            <DialogTitle>{editingDownloader ? "Edit Downloader" : "Add Downloader"}</DialogTitle>
            <DialogDescription>
              Configure a torrent or Usenet client for automated game downloads.
            </DialogDescription>
          </DialogHeader>
          <Form {...form}>
            <form
              onSubmit={form.handleSubmit(onSubmit)}
              className="flex flex-col gap-4 overflow-hidden"
            >
              <div className="overflow-y-auto px-1 space-y-3 max-h-[calc(90vh-12rem)]">
                <p className="text-sm text-muted-foreground">Fields marked * are required.</p>
                <FormField
                  control={form.control}
                  name="name"
                  render={({ field }) => (
                    <FormItem>
                      <RequiredFormLabel required>Name</RequiredFormLabel>
                      <FormControl>
                        <Input
                          placeholder={
                            downloaderTypes.find((t) => t.value === form.watch("type"))?.label ??
                            "Downloader"
                          }
                          required
                          {...field}
                          data-testid="input-downloader-name"
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="type"
                  render={({ field }) => (
                    <FormItem>
                      <RequiredFormLabel required>Type</RequiredFormLabel>
                      <Select onValueChange={field.onChange} value={field.value}>
                        <FormControl>
                          <SelectTrigger aria-required="true" data-testid="select-downloader-type">
                            <SelectValue placeholder="Select client type" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {downloaderTypes.map((type) => (
                            <SelectItem key={type.value} value={type.value}>
                              {type.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="url"
                  render={({ field }) => (
                    <FormItem>
                      <RequiredFormLabel required>Host</RequiredFormLabel>
                      <FormControl>
                        <Input
                          placeholder="http://localhost or https://192.168.1.100"
                          required
                          {...field}
                          data-testid="input-downloader-url"
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <>
                  <FormField
                    control={form.control}
                    name="port"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Port</FormLabel>
                        <FormControl>
                          <Input
                            type="number"
                            placeholder={
                              form.watch("type") === "qbittorrent"
                                ? "8080"
                                : form.watch("type") === "transmission"
                                  ? "9091"
                                  : form.watch("type") === "sabnzbd"
                                    ? "8080"
                                    : form.watch("type") === "nzbget"
                                      ? "6789"
                                      : "80 or 443"
                            }
                            {...field}
                            value={field.value || ""}
                            onChange={(e) =>
                              field.onChange(e.target.value ? parseInt(e.target.value) : undefined)
                            }
                            data-testid="input-downloader-port"
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="useSsl"
                    render={({ field }) => (
                      <FormItem className="flex flex-row items-center justify-between rounded-lg border p-2">
                        <div className="space-y-0">
                          <FormLabel className="text-sm">Use SSL</FormLabel>
                          <FormDescription className="text-xs">
                            {form.watch("type") === "qbittorrent"
                              ? "See Options → Web UI → 'Use HTTPS instead of HTTP' in qBittorrent"
                              : form.watch("type") === "transmission"
                                ? "Enable HTTPS (see Settings → Web in Transmission)"
                                : form.watch("type") === "sabnzbd"
                                  ? "Enable HTTPS in SABnzbd (Config → General)"
                                  : form.watch("type") === "nzbget"
                                    ? "Enable HTTPS in NZBGet (Settings → Security)"
                                    : "Enable HTTPS"}
                          </FormDescription>
                        </div>
                        <FormControl>
                          <Checkbox
                            checked={!!field.value}
                            onCheckedChange={field.onChange}
                            data-testid="checkbox-downloader-usessl"
                          />
                        </FormControl>
                      </FormItem>
                    )}
                  />
                </>
                <FormField
                  control={form.control}
                  name="urlPath"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>URL Path (Optional)</FormLabel>
                      <FormControl>
                        <Input
                          placeholder={
                            form.watch("type") === "rtorrent"
                              ? "RPC2"
                              : form.watch("type") === "sabnzbd"
                                ? "sabnzbd"
                                : ""
                          }
                          {...field}
                          value={field.value || ""}
                          data-testid="input-downloader-urlpath"
                        />
                      </FormControl>
                      <FormDescription className="text-xs">
                        Base path or endpoint (e.g. "/sabnzbd" for reverse proxy)
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="username"
                  render={({ field }) => (
                    <FormItem>
                      <RequiredFormLabel required={form.watch("type") === "sabnzbd"}>
                        {form.watch("type") === "sabnzbd"
                          ? "API Key"
                          : form.watch("type") === "qbittorrent" ||
                              form.watch("type") === "transmission" ||
                              form.watch("type") === "nzbget"
                            ? "Username"
                            : "Username (Optional)"}
                      </RequiredFormLabel>
                      <FormControl>
                        <Input
                          placeholder={
                            form.watch("type") === "sabnzbd"
                              ? "Enter SABnzbd API key"
                              : "Enter username"
                          }
                          required={form.watch("type") === "sabnzbd"}
                          {...field}
                          value={field.value || ""}
                          data-testid="input-downloader-username"
                        />
                      </FormControl>
                      {form.watch("type") === "sabnzbd" && (
                        <FormDescription className="text-xs">
                          Required. Found in SABnzbd Config → General → API Key.
                        </FormDescription>
                      )}
                      {(form.watch("type") === "qbittorrent" ||
                        form.watch("type") === "transmission" ||
                        form.watch("type") === "nzbget") && (
                        <FormDescription className="text-xs">
                          Only required if this client&apos;s web UI uses authentication.
                        </FormDescription>
                      )}
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="password"
                  render={({ field }) => (
                    <FormItem>
                      <RequiredFormLabel>
                        {form.watch("type") === "qbittorrent" ||
                        form.watch("type") === "transmission" ||
                        form.watch("type") === "nzbget"
                          ? "Password"
                          : "Password (Optional)"}
                      </RequiredFormLabel>
                      <FormControl>
                        <Input
                          type="password"
                          placeholder="Enter password"
                          {...field}
                          value={field.value || ""}
                          data-testid="input-downloader-password"
                        />
                      </FormControl>
                      {(form.watch("type") === "qbittorrent" ||
                        form.watch("type") === "transmission" ||
                        form.watch("type") === "nzbget") && (
                        <FormDescription className="text-xs">
                          Only required if this client&apos;s web UI uses authentication.
                        </FormDescription>
                      )}
                      <FormMessage />
                    </FormItem>
                  )}
                />
                {!isUsenetDownloader(form.watch("type")) && (
                  <FormField
                    control={form.control}
                    name="downloadPath"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Download Path (Optional)</FormLabel>
                        <FormControl>
                          <Input
                            placeholder="/home/downloads/games"
                            {...field}
                            value={field.value || ""}
                            data-testid="input-downloader-path"
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                )}
                <FormField
                  control={form.control}
                  name="category"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Category</FormLabel>
                      <FormControl>
                        <Input
                          placeholder="games"
                          {...field}
                          value={field.value || ""}
                          data-testid="input-downloader-category"
                        />
                      </FormControl>
                      <FormDescription className="text-xs">
                        {form.watch("type") === "qbittorrent"
                          ? "Adding a category avoids conflicts with unrelated downloads"
                          : form.watch("type") === "transmission"
                            ? "Creates a subdirectory in the output directory. Label for downloads in downloader"
                            : form.watch("type") === "sabnzbd" || form.watch("type") === "nzbget"
                              ? "Category for NZBs in downloader (path is managed by category settings)"
                              : "Label for downloads in downloader"}
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                {form.watch("type") === "qbittorrent" && (
                  <FormField
                    control={form.control}
                    name="addStopped"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Initial State</FormLabel>
                        <Select
                          onValueChange={(value) => {
                            if (value === "stopped") {
                              field.onChange(true);
                              // Store "stopped" in settings
                              const currentSettings = form.getValues("settings") || "{}";
                              const settings = JSON.parse(currentSettings);
                              settings.initialState = "stopped";
                              form.setValue("settings", JSON.stringify(settings));
                            } else if (value === "force-started") {
                              field.onChange(false);
                              // Store "force-started" in settings
                              const currentSettings = form.getValues("settings") || "{}";
                              const settings = JSON.parse(currentSettings);
                              settings.initialState = "force-started";
                              form.setValue("settings", JSON.stringify(settings));
                            } else {
                              // "started" - default
                              field.onChange(false);
                              // Remove initialState from settings
                              const currentSettings = form.getValues("settings") || "{}";
                              const settings = JSON.parse(currentSettings);
                              delete settings.initialState;
                              form.setValue("settings", JSON.stringify(settings));
                            }
                          }}
                          value={(() => {
                            try {
                              const settings = JSON.parse(form.watch("settings") || "{}");
                              return settings.initialState || (field.value ? "stopped" : "started");
                            } catch {
                              return field.value ? "stopped" : "started";
                            }
                          })()}
                        >
                          <FormControl>
                            <SelectTrigger data-testid="select-initial-state">
                              <SelectValue placeholder="Select initial state" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="started">Started</SelectItem>
                            <SelectItem value="force-started">Force started</SelectItem>
                            <SelectItem value="stopped">Stopped</SelectItem>
                          </SelectContent>
                        </Select>
                        <FormDescription className="text-xs">
                          Forced downloads do not abide by seed restrictions
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                )}
                <FormField
                  control={form.control}
                  name="priority"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Priority</FormLabel>
                      <FormControl>
                        <Input
                          type="number"
                          min="1"
                          max="100"
                          {...field}
                          onChange={(e) => field.onChange(parseInt(e.target.value) || 1)}
                          data-testid="input-downloader-priority"
                        />
                      </FormControl>
                      <FormDescription className="text-xs">
                        Lower = higher priority. Auto-fallback if fails.
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                {(form.watch("type") === "rtorrent" || form.watch("type") === "transmission") && (
                  <div className="space-y-2 rounded-lg border p-3 bg-muted/30">
                    <h3 className="text-sm font-semibold mb-2">Advanced Settings</h3>
                    {form.watch("type") === "transmission" && (
                      <FormField
                        control={form.control}
                        name="useSsl"
                        render={({ field }) => (
                          <FormItem className="flex flex-row items-center justify-between rounded-lg border p-2 bg-background">
                            <div className="space-y-0">
                              <FormLabel className="text-sm">Use SSL</FormLabel>
                              <FormDescription className="text-xs">
                                Enable HTTPS (see Settings → Web in Transmission)
                              </FormDescription>
                            </div>
                            <FormControl>
                              <Checkbox
                                checked={!!field.value}
                                onCheckedChange={field.onChange}
                                data-testid="checkbox-downloader-usessl"
                              />
                            </FormControl>
                          </FormItem>
                        )}
                      />
                    )}
                    {form.watch("useSsl") && (
                      <FormField
                        control={form.control}
                        name="allowSelfSignedCertificate"
                        render={({ field }) => (
                          <FormItem className="flex flex-row items-center justify-between rounded-lg border p-2 bg-background">
                            <div className="space-y-0">
                              <FormLabel className="text-sm">
                                Allow Self-Signed Certificate
                              </FormLabel>
                              <FormDescription className="text-xs">
                                Only enable for downloaders you control on your LAN.
                              </FormDescription>
                            </div>
                            <FormControl>
                              <Checkbox
                                checked={!!field.value}
                                onCheckedChange={field.onChange}
                                data-testid="checkbox-downloader-self-signed"
                              />
                            </FormControl>
                          </FormItem>
                        )}
                      />
                    )}
                    {form.watch("type") === "rtorrent" && (
                      <>
                        <FormField
                          control={form.control}
                          name="addStopped"
                          render={({ field }) => (
                            <FormItem className="flex flex-row items-center justify-between rounded-lg border p-2 bg-background">
                              <div className="space-y-0">
                                <FormLabel className="text-sm">Add Stopped</FormLabel>
                                <FormDescription className="text-xs">
                                  Add downloads in paused state
                                </FormDescription>
                              </div>
                              <FormControl>
                                <Checkbox
                                  checked={!!field.value}
                                  onCheckedChange={field.onChange}
                                  data-testid="checkbox-downloader-addstopped"
                                />
                              </FormControl>
                            </FormItem>
                          )}
                        />
                        <FormField
                          control={form.control}
                          name="removeCompleted"
                          render={({ field }) => (
                            <FormItem className="flex flex-row items-center justify-between rounded-lg border p-2 bg-background">
                              <div className="space-y-0">
                                <FormLabel className="text-sm">Remove Completed</FormLabel>
                                <FormDescription className="text-xs">
                                  Remove downloads from downloader after completion
                                </FormDescription>
                              </div>
                              <FormControl>
                                <Checkbox
                                  checked={!!field.value}
                                  onCheckedChange={field.onChange}
                                  data-testid="checkbox-downloader-removecompleted"
                                />
                              </FormControl>
                            </FormItem>
                          )}
                        />
                        <FormField
                          control={form.control}
                          name="postImportCategory"
                          render={({ field }) => (
                            <FormItem>
                              <FormLabel>Post-Import Category (Optional)</FormLabel>
                              <FormControl>
                                <Input
                                  placeholder="completed-games"
                                  {...field}
                                  value={field.value || ""}
                                  data-testid="input-downloader-postimportcategory"
                                />
                              </FormControl>
                              <FormDescription className="text-xs">
                                Category after download completes
                              </FormDescription>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                      </>
                    )}
                  </div>
                )}
              </div>
              <div className="flex justify-end space-x-2 pt-2 border-t">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setIsDialogOpen(false)}
                  data-testid="button-cancel"
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={async () => {
                    const isValid = await form.trigger();
                    if (!isValid) {
                      return;
                    }

                    const formData = form.getValues();
                    testConnectionMutation.mutate({ formData });
                  }}
                  disabled={testingDownloaderId !== null}
                  data-testid="button-test-connection-dialog"
                >
                  <Activity className="h-4 w-4 mr-2" />
                  {testingDownloaderId === "new" ? "Testing..." : "Test Connection"}
                </Button>
                <Button
                  type="submit"
                  disabled={addMutation.isPending || updateMutation.isPending}
                  data-testid="button-save-downloader"
                >
                  {addMutation.isPending || updateMutation.isPending
                    ? "Saving..."
                    : editingDownloader
                      ? "Update"
                      : "Add"}
                </Button>
              </div>
            </form>
          </Form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
