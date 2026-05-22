import { useMemo, useState, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, clearSearchCache, authHeaders } from "@/lib/queryClient";
import { refreshIndexerQueries } from "@/lib/indexers-cache";
import { asZodType, compareEnabledPriorityName } from "@/lib/utils";
import { Plus, Edit, Trash2, X, Activity, RefreshCw } from "lucide-react";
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
import { insertIndexerSchema, type Indexer, type InsertIndexer } from "@shared/schema";
import { useToast } from "@/hooks/use-toast";
import { MultiSelect, type MultiSelectOption } from "@/components/ui/multi-select";
import SettingsTabsHeader from "@/components/SettingsTabsHeader";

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

/**
 * Parse a host from an indexer URL for display in the dense table.
 * Falls back to the raw URL if parsing fails (custom protocols, etc.).
 */
function hostFromUrl(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/**
 * Format a "last sync" relative time string from a Date / ISO timestamp.
 * Uses minimal units to fit the dense-table column.
 */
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

/** Mask an API key for display (preserves the last 4 chars). */
function maskKey(key: string | null | undefined): string {
  if (!key) return "—";
  if (key.length <= 4) return "····";
  return `${"·".repeat(Math.min(15, key.length - 4))}${key.slice(-4)}`;
}

/** Single row in the indexers dense table. */
function IndexerRow({
  indexer,
  selected,
  onSelect,
  onTest,
  onToggleEnabled,
  onEdit,
  onDelete,
  onPriorityChange,
  testing,
}: {
  indexer: Indexer;
  selected: boolean;
  onSelect: () => void;
  onTest: () => void;
  onToggleEnabled: (enabled: boolean) => void;
  onEdit: () => void;
  onDelete: () => void;
  onPriorityChange: (priority: number) => void;
  testing: boolean;
}) {
  const host = hostFromUrl(indexer.url);
  const protocolLabel = indexer.protocol === "newznab" ? "Newznab" : "Torznab";
  const statusTone = indexer.enabled ? "ok" : ("" as "" | "ok" | "warn" | "err");
  const statusLabel = indexer.enabled ? "enabled" : "disabled";
  const priorityPct = Math.max(2, Math.min(100, (indexer.priority / 50) * 100));
  const capsCount = indexer.categories?.length ?? 0;
  const initial = (indexer.name || "?").charAt(0).toUpperCase();

  return (
    <tr
      className={selected ? "sel" : undefined}
      onClick={onSelect}
      style={{ cursor: "pointer" }}
      data-testid={`row-indexer-${indexer.id}`}
    >
      <td onClick={(e) => e.stopPropagation()}>
        <div
          aria-hidden="true"
          style={{
            width: 26,
            height: 26,
            borderRadius: 6,
            background: indexer.enabled
              ? "linear-gradient(135deg, var(--hf-elev), var(--hf-elev-2))"
              : "var(--hf-bg-2)",
            border: "1px solid var(--hf-bd-2)",
            display: "grid",
            placeItems: "center",
            fontFamily: "var(--font-display)",
            fontWeight: 700,
            fontSize: 12,
            color: indexer.enabled ? "white" : "var(--hf-fg-3)",
          }}
        >
          {initial}
        </div>
      </td>
      <td>
        <div style={{ fontWeight: 500, fontSize: 13 }}>{indexer.name}</div>
        <div className="hf-mono" style={{ fontSize: 10.5, marginTop: 2, color: "var(--hf-fg-3)" }}>
          {host}
        </div>
      </td>
      <td>
        <span className="hf-pill">{protocolLabel}</span>
      </td>
      <td onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2">
          <span className={`hf-pill ${statusTone}`} data-testid={`status-indexer-${indexer.id}`}>
            <span className="dot" />
            {statusLabel}
          </span>
          <Switch
            checked={indexer.enabled}
            onCheckedChange={onToggleEnabled}
            data-testid={`switch-indexer-enabled-${indexer.id}`}
            aria-label={`Toggle ${indexer.name}`}
          />
        </div>
      </td>
      <td
        className="hf-mono"
        style={{ color: capsCount > 0 ? "var(--hf-fg-2)" : "var(--hf-fg-3)" }}
      >
        {capsCount > 0 ? `${capsCount} caps` : "—"}
      </td>
      <td onClick={(e) => e.stopPropagation()}>
        <PriorityControl
          id={indexer.id}
          priority={indexer.priority}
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
      <td className="hf-mono" style={{ fontSize: 11, color: "var(--hf-fg-3)" }}>
        {formatRelative(indexer.updatedAt as unknown as Date | string)}
      </td>
      <td onClick={(e) => e.stopPropagation()}>
        <div className="flex justify-end gap-1">
          <button
            type="button"
            className="hf-btn sm ghost"
            onClick={onTest}
            disabled={testing}
            aria-label={`Test connection for ${indexer.name}`}
            data-testid={`button-test-indexer-${indexer.id}`}
          >
            <Activity className="h-3 w-3" />
            Test
          </button>
          <button
            type="button"
            className="hf-btn sm ghost icon"
            onClick={onEdit}
            aria-label={`Edit ${indexer.name}`}
            data-testid={`button-edit-indexer-${indexer.id}`}
          >
            <Edit className="h-3 w-3" />
          </button>
          <button
            type="button"
            className="hf-btn sm ghost icon"
            onClick={onDelete}
            aria-label={`Delete ${indexer.name}`}
            data-testid={`button-delete-indexer-${indexer.id}`}
          >
            <Trash2 className="h-3 w-3" />
          </button>
        </div>
      </td>
    </tr>
  );
}

/** Detail panel shown beneath the table when a row is selected. */
function IndexerDetailPanel({
  indexer,
  onEdit,
  onDelete,
  onTest,
  testing,
  onClose,
}: {
  indexer: Indexer;
  onEdit: () => void;
  onDelete: () => void;
  onTest: () => void;
  testing: boolean;
  onClose: () => void;
}) {
  const facts: Array<{ k: string; v: React.ReactNode }> = [
    {
      k: "URL",
      v: <span className="hf-mono break-all">{indexer.url}</span>,
    },
    {
      k: "API key",
      v: (
        <span className="hf-mono" style={{ color: "var(--hf-fg-3)" }}>
          {maskKey(indexer.apiKey)}
        </span>
      ),
    },
    {
      k: "Protocol",
      v: indexer.protocol === "newznab" ? "Newznab" : "Torznab",
    },
    {
      k: "Priority",
      v: `${indexer.priority} · ${indexer.priority >= 20 ? "queried early" : indexer.priority >= 10 ? "mid pack" : "fallback"}`,
    },
    {
      k: "Categories",
      v:
        indexer.categories && indexer.categories.length > 0 ? (
          <span className="hf-mono" style={{ fontSize: 11.5 }}>
            {indexer.categories.join(" · ")}
          </span>
        ) : (
          <span style={{ color: "var(--hf-fg-3)" }}>—</span>
        ),
    },
    {
      k: "RSS",
      v: indexer.rssEnabled ? (
        <span style={{ color: "var(--hf-ok)" }}>enabled</span>
      ) : (
        <span style={{ color: "var(--hf-fg-3)" }}>off</span>
      ),
    },
    {
      k: "Auto search",
      v: indexer.autoSearchEnabled ? (
        <span style={{ color: "var(--hf-ok)" }}>enabled</span>
      ) : (
        <span style={{ color: "var(--hf-fg-3)" }}>off</span>
      ),
    },
    {
      k: "Last updated",
      v: (
        <span className="hf-mono" style={{ fontSize: 11.5 }}>
          {formatRelative(indexer.updatedAt as unknown as Date | string)}
        </span>
      ),
    },
  ];

  return (
    <div className="hf-card" data-testid={`detail-indexer-${indexer.id}`}>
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
          {(indexer.name || "?").charAt(0).toUpperCase()}
        </div>
        <h3>{indexer.name}</h3>
        <span
          className={`hf-pill ${indexer.enabled ? "ok" : ""}`}
          aria-label={indexer.enabled ? "Enabled" : "Disabled"}
        >
          <span className="dot" />
          {indexer.enabled ? "enabled" : "disabled"}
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

export default function IndexersPage() {
  const { toast } = useToast();
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [isProwlarrDialogOpen, setIsProwlarrDialogOpen] = useState(false);
  const [prowlarrUrl, setProwlarrUrl] = useState("");
  const [prowlarrApiKey, setProwlarrApiKey] = useState("");
  const [editingIndexer, setEditingIndexer] = useState<Indexer | null>(null);
  const [testingIndexerId, setTestingIndexerId] = useState<string | null>(null);
  const [availableCategories, setAvailableCategories] = useState<MultiSelectOption[]>([]);
  const [loadingCategories, setLoadingCategories] = useState(false);
  const [selectedIndexerId, setSelectedIndexerId] = useState<string | null>(null);

  const { data: indexers = [], isLoading } = useQuery<Indexer[]>({
    queryKey: ["/api/indexers"],
  });

  const sortedIndexers = useMemo(() => {
    return [...indexers].sort(compareEnabledPriorityName);
  }, [indexers]);

  const selectedIndexer = useMemo(
    () => sortedIndexers.find((ix) => ix.id === selectedIndexerId) ?? null,
    [sortedIndexers, selectedIndexerId]
  );

  const syncProwlarrMutation = useMutation({
    mutationFn: async () => {
      const response = await fetch("/api/indexers/prowlarr/sync", {
        method: "POST",
        headers: authHeaders("POST", { url: prowlarrUrl, apiKey: prowlarrApiKey }),
        body: JSON.stringify({ url: prowlarrUrl, apiKey: prowlarrApiKey }),
        credentials: "include",
      });
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || "Failed to sync from Prowlarr");
      }
      return response.json();
    },
    onSuccess: (data) => {
      void refreshIndexerQueries(queryClient);
      clearSearchCache();
      setIsProwlarrDialogOpen(false);
      toast({
        title: "Sync successful",
        description: data.message,
      });
    },
    onError: (error) => {
      toast({
        title: "Sync failed",
        description: error instanceof Error ? error.message : "Unknown error",
        variant: "destructive",
      });
    },
  });

  const addMutation = useMutation({
    mutationFn: async (data: InsertIndexer) => {
      const response = await fetch("/api/indexers", {
        method: "POST",
        headers: authHeaders("POST", data),
        body: JSON.stringify(data),
        credentials: "include",
      });
      if (!response.ok) throw new Error("Failed to add indexer");
      return response.json();
    },
    onSuccess: () => {
      void refreshIndexerQueries(queryClient);
      clearSearchCache();
      setIsDialogOpen(false);
      setEditingIndexer(null);
      toast({ title: "Indexer added successfully" });
    },
    onError: () => {
      toast({ title: "Failed to add indexer", variant: "destructive" });
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: Partial<InsertIndexer> }) => {
      const response = await fetch(`/api/indexers/${id}`, {
        method: "PATCH",
        headers: authHeaders("PATCH", data),
        body: JSON.stringify(data),
        credentials: "include",
      });
      if (!response.ok) throw new Error("Failed to update indexer");
      return response.json();
    },
    onSuccess: () => {
      void refreshIndexerQueries(queryClient);
      clearSearchCache();
      setIsDialogOpen(false);
      setEditingIndexer(null);
      toast({ title: "Indexer updated successfully" });
    },
    onError: () => {
      toast({ title: "Failed to update indexer", variant: "destructive" });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const response = await fetch(`/api/indexers/${id}`, {
        method: "DELETE",
        headers: authHeaders("DELETE"),
        credentials: "include",
      });
      if (!response.ok) throw new Error("Failed to delete indexer");
    },
    onSuccess: () => {
      void refreshIndexerQueries(queryClient);
      clearSearchCache();
      toast({ title: "Indexer deleted successfully" });
    },
    onError: () => {
      toast({ title: "Failed to delete indexer", variant: "destructive" });
    },
  });

  const toggleEnabledMutation = useMutation({
    mutationFn: async ({ id, enabled }: { id: string; enabled: boolean }) => {
      const response = await fetch(`/api/indexers/${id}`, {
        method: "PATCH",
        headers: authHeaders("PATCH", { enabled }),
        body: JSON.stringify({ enabled }),
        credentials: "include",
      });
      if (!response.ok) throw new Error("Failed to toggle indexer");
      return response.json();
    },
    onSuccess: () => {
      void refreshIndexerQueries(queryClient);
      clearSearchCache();
    },
  });

  const updatePriorityMutation = useMutation({
    mutationFn: async ({ id, priority }: { id: string; priority: number }) => {
      const response = await fetch(`/api/indexers/${id}`, {
        method: "PATCH",
        headers: authHeaders("PATCH", { priority }),
        body: JSON.stringify({ priority }),
        credentials: "include",
      });
      if (!response.ok) throw new Error("Failed to update priority");
      return response.json();
    },
    onSuccess: () => {
      void refreshIndexerQueries(queryClient);
      clearSearchCache();
    },
  });

  const testConnectionMutation = useMutation({
    mutationFn: async (data: { id?: string; formData?: InsertIndexer }) => {
      if (data.id) {
        // Test existing indexer by ID
        const response = await fetch(`/api/indexers/${data.id}/test`, {
          method: "POST",
          headers: authHeaders("POST"),
          credentials: "include",
        });
        if (!response.ok) {
          const error = await response.json();
          throw new Error(error.error || "Failed to test indexer connection");
        }
        return response.json() as Promise<{ success: boolean; message: string }>;
      } else if (data.formData) {
        // Test with form data (new indexer)
        const response = await fetch(`/api/indexers/test`, {
          method: "POST",
          headers: authHeaders("POST", data.formData),
          body: JSON.stringify(data.formData),
          credentials: "include",
        });
        if (!response.ok) {
          const error = await response.json();
          throw new Error(error.error || "Failed to test indexer connection");
        }
        return response.json() as Promise<{ success: boolean; message: string }>;
      } else {
        throw new Error("Either id or formData must be provided");
      }
    },
    onMutate: (data) => {
      setTestingIndexerId(data.id || "new");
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
      setTestingIndexerId(null);
    },
  });

  // When editing, the API key is never sent to the client (redacted server-side),
  // so a blank field means "keep the existing key". Relax client validation for the
  // key here and enforce "required" only when adding (handled in onSubmit).
  const formSchema = useMemo(
    () => asZodType<InsertIndexer>(insertIndexerSchema.partial({ apiKey: true })),
    []
  );

  const form = useForm<InsertIndexer>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      name: "",
      url: "",
      apiKey: "",
      enabled: true,
      priority: 1,
      categories: [],
      rssEnabled: true,
      autoSearchEnabled: true,
    },
  });

  const onSubmit = (data: InsertIndexer) => {
    const apiKey = data.apiKey?.trim() ?? "";
    if (editingIndexer) {
      // Blank key on edit → keep the existing one by omitting it from the patch.
      const { apiKey: _omitted, ...rest } = data;
      const payload: Partial<InsertIndexer> = apiKey ? { ...rest, apiKey } : rest;
      updateMutation.mutate({ id: editingIndexer.id, data: payload });
    } else {
      if (!apiKey) {
        form.setError("apiKey", { type: "manual", message: "API key is required" });
        return;
      }
      addMutation.mutate({ ...data, apiKey });
    }
  };

  const fetchCategories = async (indexerId: string) => {
    setLoadingCategories(true);
    try {
      const response = await fetch(`/api/indexers/${indexerId}/categories`, {
        headers: authHeaders("GET"),
        credentials: "include",
      });
      if (response.ok) {
        const categories = (await response.json()) as { id: string; name: string }[];
        setAvailableCategories(
          categories.map((cat) => ({
            label: `${cat.name} (${cat.id})`,
            value: cat.id,
          }))
        );
      } else {
        toast({
          title: "Failed to fetch categories",
          description: "Using manual input instead",
          variant: "destructive",
        });
        setAvailableCategories([]);
      }
    } catch (error) {
      console.error("Error fetching categories:", error);
      toast({
        title: "Failed to fetch categories",
        description: "Using manual input instead",
        variant: "destructive",
      });
      setAvailableCategories([]);
    } finally {
      setLoadingCategories(false);
    }
  };

  const handleEdit = (indexer: Indexer) => {
    setEditingIndexer(indexer);
    form.reset({
      name: indexer.name,
      protocol: indexer.protocol || "torznab",
      url: indexer.url,
      apiKey: indexer.apiKey,
      enabled: indexer.enabled,
      priority: indexer.priority,
      categories: indexer.categories || [],
      rssEnabled: indexer.rssEnabled,
      autoSearchEnabled: indexer.autoSearchEnabled,
    });
    setIsDialogOpen(true);
    // Fetch available categories from the indexer
    fetchCategories(indexer.id);
  };

  const handleAdd = () => {
    setEditingIndexer(null);
    form.reset({
      name: "",
      protocol: "torznab",
      url: "",
      apiKey: "",
      enabled: true,
      priority: 1,
      categories: [],
      rssEnabled: true,
      autoSearchEnabled: true,
    });
    setAvailableCategories([]);
    setIsDialogOpen(true);
  };

  if (isLoading) {
    return (
      <div className="p-6">
        <div className="flex items-center space-x-2">
          <div className="h-4 w-4 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          <span>Loading indexers...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="h-full overflow-auto p-6">
      <SettingsTabsHeader active="indexers" />
      <div className="flex justify-between items-center mb-6">
        <div>
          <h1 className="hf-page-h1">Indexers</h1>
          <p
            className="hf-mono mt-1"
            style={{
              fontSize: 10.5,
              letterSpacing: ".08em",
              color: "var(--hf-fg-3)",
              textTransform: "uppercase",
            }}
          >
            Torznab · Newznab · Prowlarr
          </p>
          <p className="mt-2 text-sm text-muted-foreground">
            Manage Torznab and Newznab indexers for game discovery.
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            onClick={() => setIsProwlarrDialogOpen(true)}
            data-testid="button-sync-prowlarr"
          >
            <RefreshCw className="h-4 w-4 mr-2" />
            Sync Prowlarr
          </Button>
          <Button onClick={handleAdd} data-testid="button-add-indexer">
            <Plus className="h-4 w-4 mr-2" />
            Add Indexer
          </Button>
        </div>
      </div>

      {sortedIndexers.length > 0 ? (
        <div className="space-y-4 hf-settings-scale">
          <div className="hf-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="hf-tbl" data-testid="table-indexers">
                <thead>
                  <tr>
                    <th style={{ width: 36 }}></th>
                    <th>Name · Host</th>
                    <th style={{ width: 90 }}>Protocol</th>
                    <th style={{ width: 120 }}>Status</th>
                    <th style={{ width: 110 }}>Capabilities</th>
                    <th style={{ width: 110 }}>Priority</th>
                    <th style={{ width: 130 }}>Last sync</th>
                    <th style={{ width: 130 }}></th>
                  </tr>
                </thead>
                <tbody>
                  {sortedIndexers.map((indexer: Indexer) => (
                    <IndexerRow
                      key={indexer.id}
                      indexer={indexer}
                      selected={indexer.id === selectedIndexerId}
                      onSelect={() =>
                        setSelectedIndexerId(indexer.id === selectedIndexerId ? null : indexer.id)
                      }
                      onTest={() => testConnectionMutation.mutate({ id: indexer.id })}
                      onToggleEnabled={(enabled) =>
                        toggleEnabledMutation.mutate({ id: indexer.id, enabled })
                      }
                      onEdit={() => handleEdit(indexer)}
                      onDelete={() => deleteMutation.mutate(indexer.id)}
                      onPriorityChange={(priority) =>
                        updatePriorityMutation.mutate({ id: indexer.id, priority })
                      }
                      testing={testingIndexerId === indexer.id}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {selectedIndexer && (
            <IndexerDetailPanel
              indexer={selectedIndexer}
              onEdit={() => handleEdit(selectedIndexer)}
              onDelete={() => deleteMutation.mutate(selectedIndexer.id)}
              onTest={() => testConnectionMutation.mutate({ id: selectedIndexer.id })}
              testing={testingIndexerId === selectedIndexer.id}
              onClose={() => setSelectedIndexerId(null)}
            />
          )}
        </div>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle className="hf-display text-[15px] font-semibold">
              No indexers configured
            </CardTitle>
            <CardDescription>
              Add your first Torznab indexer to start discovering games. Popular options include
              Jackett, Prowlarr, or direct Torznab-compatible trackers.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button onClick={handleAdd} data-testid="button-add-indexer-empty">
              Add Indexer
            </Button>
          </CardContent>
        </Card>
      )}

      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editingIndexer ? "Edit Indexer" : "Add Indexer"}</DialogTitle>
            <DialogDescription>
              Configure a Torznab (torrent) or Newznab (Usenet) indexer for game discovery and
              downloads.
            </DialogDescription>
          </DialogHeader>
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
              <p className="text-sm text-muted-foreground">Fields marked * are required.</p>
              <FormField
                control={form.control}
                name="name"
                render={({ field }) => (
                  <FormItem>
                    <RequiredFormLabel required>Name</RequiredFormLabel>
                    <FormControl>
                      <Input
                        placeholder="Jackett"
                        required
                        {...field}
                        data-testid="input-indexer-name"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="protocol"
                render={({ field }) => (
                  <FormItem>
                    <RequiredFormLabel required>Protocol</RequiredFormLabel>
                    <Select onValueChange={field.onChange} value={field.value || "torznab"}>
                      <FormControl>
                        <SelectTrigger aria-required="true" data-testid="select-indexer-protocol">
                          <SelectValue placeholder="Select protocol" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="torznab">Torznab (Torrent)</SelectItem>
                        <SelectItem value="newznab">Newznab (Usenet)</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormDescription>
                      Torznab for torrent indexers, Newznab for Usenet indexers
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="url"
                render={({ field }) => (
                  <FormItem>
                    <RequiredFormLabel required>
                      {form.watch("protocol") === "newznab" ? "Newznab URL" : "Torznab URL"}
                    </RequiredFormLabel>
                    <FormControl>
                      <Input
                        placeholder={
                          form.watch("protocol") === "newznab"
                            ? "http://localhost:8080/api"
                            : "http://localhost:9117/api/v2.0/indexers/all/results/torznab/"
                        }
                        required
                        {...field}
                        data-testid="input-indexer-url"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="apiKey"
                render={({ field }) => (
                  <FormItem>
                    <RequiredFormLabel required={!editingIndexer}>API Key</RequiredFormLabel>
                    <FormControl>
                      <Input
                        type="password"
                        placeholder={
                          editingIndexer ? "Leave blank to keep current key" : "Enter API key"
                        }
                        required={!editingIndexer}
                        autoComplete="off"
                        {...field}
                        value={field.value ?? ""}
                        data-testid="input-indexer-apikey"
                      />
                    </FormControl>
                    {editingIndexer && (
                      <FormDescription>
                        Stored key is hidden. Leave this blank to keep it, or enter a new key to
                        replace it.
                      </FormDescription>
                    )}
                    <FormMessage />
                  </FormItem>
                )}
              />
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
                        data-testid="input-indexer-priority"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="categories"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Categories</FormLabel>
                    <FormControl>
                      <MultiSelect
                        options={availableCategories}
                        selected={field.value || []}
                        onChange={field.onChange}
                        placeholder={
                          loadingCategories
                            ? "Loading categories..."
                            : availableCategories.length > 0
                              ? "Select categories..."
                              : "Save indexer first to load categories"
                        }
                        emptyMessage="No categories available"
                        disabled={
                          loadingCategories || (!editingIndexer && availableCategories.length === 0)
                        }
                        data-testid="multi-select-categories"
                      />
                    </FormControl>
                    <FormDescription>
                      {editingIndexer
                        ? "Select the Torznab categories to search. Leave empty to use all available categories."
                        : "Add the indexer first, then edit it to select categories."}
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <div className="flex justify-end space-x-2">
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
                    // When editing without re-entering the key, test the saved
                    // indexer by id (the form has no key to send).
                    if (editingIndexer && !formData.apiKey?.trim()) {
                      testConnectionMutation.mutate({ id: editingIndexer.id });
                    } else {
                      testConnectionMutation.mutate({ formData });
                    }
                  }}
                  disabled={testingIndexerId !== null}
                  data-testid="button-test-connection-dialog"
                >
                  <Activity className="h-4 w-4 mr-2" />
                  {testingIndexerId === "new" ? "Testing..." : "Test Connection"}
                </Button>
                <Button
                  type="submit"
                  disabled={addMutation.isPending || updateMutation.isPending}
                  data-testid="button-save-indexer"
                >
                  {addMutation.isPending || updateMutation.isPending
                    ? "Saving..."
                    : editingIndexer
                      ? "Update"
                      : "Add"}
                </Button>
              </div>
            </form>
          </Form>
        </DialogContent>
      </Dialog>

      <Dialog open={isProwlarrDialogOpen} onOpenChange={setIsProwlarrDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Sync from Prowlarr</DialogTitle>
            <DialogDescription>
              Automatically import all your indexers from Prowlarr. This will add new indexers and
              update existing ones.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <label htmlFor="prowlarr-url" className="text-sm font-medium leading-none">
                Prowlarr URL
              </label>
              <Input
                id="prowlarr-url"
                placeholder="http://localhost:9696"
                value={prowlarrUrl}
                onChange={(e) => setProwlarrUrl(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <label htmlFor="prowlarr-apikey" className="text-sm font-medium leading-none">
                API Key
              </label>
              <Input
                id="prowlarr-apikey"
                type="password"
                placeholder="Enter Prowlarr API Key"
                value={prowlarrApiKey}
                onChange={(e) => setProwlarrApiKey(e.target.value)}
              />
            </div>
            <div className="flex justify-end space-x-2">
              <Button
                variant="outline"
                onClick={() => setIsProwlarrDialogOpen(false)}
                data-testid="button-cancel-prowlarr"
              >
                Cancel
              </Button>
              <Button
                onClick={() => syncProwlarrMutation.mutate()}
                disabled={syncProwlarrMutation.isPending || !prowlarrUrl || !prowlarrApiKey}
                data-testid="button-sync-prowlarr-confirm"
              >
                {syncProwlarrMutation.isPending ? (
                  <>
                    <Activity className="mr-2 h-4 w-4 animate-spin" />
                    Syncing...
                  </>
                ) : (
                  "Sync Indexers"
                )}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
