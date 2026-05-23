import type React from "react";
import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/lib/auth";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import {
  CheckCircle2,
  Circle,
  Database,
  ExternalLink,
  Gamepad2,
  HelpCircle,
  Info,
  Loader2,
  Lock,
  Server,
  User,
} from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

type SetupForm = {
  username: string;
  password: string;
  confirmPassword: string;
  igdbClientId?: string;
  igdbClientSecret?: string;
};

type ProviderSetupStatus = {
  configured: boolean;
  count: number;
  status: "ok" | "unknown";
};

type SetupStatus = {
  hasUsers: boolean;
  igdb?: {
    configured: boolean;
    source?: "env" | "database";
  };
  firstRunProviders?: {
    indexers?: ProviderSetupStatus;
    downloaders?: ProviderSetupStatus;
  };
};

type SetupStepId = "account" | "igdb" | "indexers" | "downloaders" | "library" | "finish";
type CheckState = "ok" | "checking" | "pending" | "warning" | "error";

const STEP_ORDER: SetupStepId[] = [
  "account",
  "igdb",
  "indexers",
  "downloaders",
  "library",
  "finish",
];

interface PresetCard {
  label: string;
  detail: string;
  recommended?: boolean;
}

const INDEXER_PRESETS: PresetCard[] = [
  { label: "Prowlarr", detail: "Bulk source · recommended", recommended: true },
  { label: "Jackett", detail: "Self-hosted · Torznab" },
  { label: "Generic Torznab", detail: "Any Torznab/Newznab URL" },
  { label: "Skip for now", detail: "Configure later in Settings → Indexers" },
];

const DOWNLOADER_PRESETS: PresetCard[] = [
  { label: "qBittorrent", detail: "Torrent · recommended", recommended: true },
  { label: "SABnzbd", detail: "Usenet" },
  { label: "Transmission", detail: "Torrent" },
  { label: "Skip for now", detail: "Configure later in Settings → Downloaders" },
];

function PresetCardGrid({ presets }: Readonly<{ presets: PresetCard[] }>) {
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {presets.map((p) => (
        <div
          key={p.label}
          className="rounded-md p-3"
          style={{
            background: p.recommended ? "var(--hf-accent-soft)" : "var(--hf-bg-2)",
            border: `1px solid ${p.recommended ? "var(--hf-accent-line)" : "var(--hf-bd)"}`,
          }}
        >
          <div className="flex items-center gap-2">
            <span style={{ fontSize: 12.5, fontWeight: 500, color: "var(--hf-fg)" }}>
              {p.label}
            </span>
            {p.recommended && (
              <span
                className="hf-mono"
                style={{
                  fontSize: 9,
                  letterSpacing: ".08em",
                  textTransform: "uppercase",
                  color: "var(--hf-accent)",
                }}
              >
                Recommended
              </span>
            )}
          </div>
          <div style={{ fontSize: 10.5, color: "var(--hf-fg-3)", marginTop: 2 }}>{p.detail}</div>
        </div>
      ))}
    </div>
  );
}

function CheckPill({
  state,
  label,
}: Readonly<{
  state: CheckState;
  label: string;
}>) {
  const stateClass = {
    ok: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
    checking: "border-blue-500/40 bg-blue-500/10 text-blue-300",
    pending: "border-slate-500/40 bg-slate-500/10 text-slate-300",
    warning: "border-amber-500/40 bg-amber-500/10 text-amber-300",
    error: "border-red-500/40 bg-red-500/10 text-red-300",
  }[state];

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold",
        stateClass
      )}
    >
      {state === "checking" ? (
        <Loader2 className="h-3 w-3 animate-spin" />
      ) : state === "ok" ? (
        <CheckCircle2 className="h-3 w-3" />
      ) : (
        <Circle className="h-3 w-3" />
      )}
      {label}
    </span>
  );
}

function ConnectionCard({
  icon,
  title,
  detail,
  state,
  stateLabel,
}: Readonly<{
  icon: React.ReactNode;
  title: string;
  detail: string;
  state: CheckState;
  stateLabel: string;
}>) {
  return (
    <div
      className="rounded-lg border p-4"
      style={{
        background: "var(--hf-bg-1)",
        borderColor: "var(--hf-bd)",
      }}
    >
      <div className="flex items-start gap-3">
        <div
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md"
          style={{ background: "var(--hf-bg-2)", color: "var(--hf-accent)" }}
        >
          {icon}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-sm font-semibold" style={{ color: "var(--hf-fg)" }}>
              {title}
            </h3>
            <CheckPill state={state} label={stateLabel} />
          </div>
          <p className="mt-1 text-xs leading-5" style={{ color: "var(--hf-fg-3)" }}>
            {detail}
          </p>
        </div>
      </div>
    </div>
  );
}

export default function SetupPage() {
  const { checkSetup } = useAuth();
  const { toast } = useToast();
  const [activeStep, setActiveStep] = useState<SetupStepId>("account");
  const [igdbCheck, setIgdbCheck] = useState<{
    state: CheckState;
    message: string;
  }>({ state: "pending", message: "Waiting for credentials" });

  const { data: config, isLoading: isLoadingConfig } = useQuery<SetupStatus>({
    queryKey: ["/api/auth/status"],
    queryFn: () => apiRequest("GET", "/api/auth/status").then((res) => res.json()),
  });

  const isIgdbConfigured = Boolean(config?.igdb?.configured);

  const setupSchema = useMemo(() => {
    return z
      .object({
        username: z.string().min(3, "Username must be at least 3 characters"),
        password: z.string().min(6, "Password must be at least 6 characters"),
        confirmPassword: z.string(),
        igdbClientId: isIgdbConfigured
          ? z.string().optional()
          : z.string().min(1, "IGDB Client ID is required"),
        igdbClientSecret: isIgdbConfigured
          ? z.string().optional()
          : z.string().min(1, "IGDB Client Secret is required"),
      })
      .refine((data) => data.password === data.confirmPassword, {
        message: "Passwords do not match",
        path: ["confirmPassword"],
      });
  }, [isIgdbConfigured]);

  const form = useForm<SetupForm>({
    resolver: zodResolver(setupSchema),
    defaultValues: {
      username: "",
      password: "",
      confirmPassword: "",
      igdbClientId: "",
      igdbClientSecret: "",
    },
  });

  const watched = form.watch();
  const watchedIgdbClientId = watched.igdbClientId?.trim() ?? "";
  const watchedIgdbClientSecret = watched.igdbClientSecret?.trim() ?? "";
  const accountReady =
    watched.username.trim().length >= 3 &&
    watched.password.length >= 6 &&
    watched.password === watched.confirmPassword;
  const igdbFieldsReady =
    isIgdbConfigured || (watchedIgdbClientId.length > 0 && watchedIgdbClientSecret.length > 0);
  const indexerStatus = config?.firstRunProviders?.indexers;
  const downloaderStatus = config?.firstRunProviders?.downloaders;
  const indexerReady = Boolean(indexerStatus?.configured);
  const downloaderReady = Boolean(downloaderStatus?.configured);

  useEffect(() => {
    if (isIgdbConfigured) {
      setIgdbCheck({ state: "ok", message: "Connection OK" });
      return;
    }

    if (!watchedIgdbClientId || !watchedIgdbClientSecret) {
      setIgdbCheck({ state: "pending", message: "Waiting for credentials" });
      return;
    }

    let cancelled = false;
    setIgdbCheck({ state: "checking", message: "Checking IGDB credentials..." });

    const timer = window.setTimeout(async () => {
      try {
        const response = await apiRequest("POST", "/api/auth/setup/check-igdb", {
          igdbClientId: watchedIgdbClientId,
          igdbClientSecret: watchedIgdbClientSecret,
        });
        const body = (await response.json()) as { success?: boolean; message?: string };
        if (cancelled) return;
        setIgdbCheck({
          state: body.success ? "ok" : "error",
          message: body.message ?? (body.success ? "Connection OK" : "Connection failed"),
        });
      } catch (error) {
        if (cancelled) return;
        setIgdbCheck({
          state: "error",
          message: error instanceof Error ? error.message : "Connection failed",
        });
      }
    }, 650);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isIgdbConfigured, watchedIgdbClientId, watchedIgdbClientSecret]);

  const setupMutation = useMutation({
    mutationFn: async (data: SetupForm) => {
      const res = await apiRequest("POST", "/api/auth/setup", {
        username: data.username,
        password: data.password,
        igdbClientId: data.igdbClientId,
        igdbClientSecret: data.igdbClientSecret,
      });
      return res.json();
    },
    onSuccess: async () => {
      await checkSetup();
      toast({ title: "Setup complete! Welcome." });
      window.location.href = "/";
    },
    onError: (error: Error) => {
      toast({
        title: "Setup failed",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const steps = useMemo(
    () => [
      {
        id: "account" as const,
        title: "Admin",
        description: "Create the local administrator account.",
        complete: accountReady,
        state: accountReady ? ("ok" as const) : ("pending" as const),
        stateLabel: accountReady ? "Ready" : "Required",
      },
      {
        id: "igdb" as const,
        title: "IGDB",
        description: "Connect Twitch/IGDB metadata.",
        complete: isIgdbConfigured || igdbCheck.state === "ok",
        state: isIgdbConfigured || igdbCheck.state === "ok" ? ("ok" as const) : igdbCheck.state,
        stateLabel:
          isIgdbConfigured || igdbCheck.state === "ok"
            ? "Connection OK"
            : igdbCheck.state === "checking"
              ? "Checking"
              : "Required",
      },
      {
        id: "indexers" as const,
        title: "Indexers",
        description: "Connect a search source (optional).",
        complete: indexerReady,
        state: indexerReady ? ("ok" as const) : ("pending" as const),
        stateLabel: indexerReady ? "Connection OK" : "Optional",
      },
      {
        id: "downloaders" as const,
        title: "Downloaders",
        description: "Connect a download client (optional).",
        complete: downloaderReady,
        state: downloaderReady ? ("ok" as const) : ("pending" as const),
        stateLabel: downloaderReady ? "Connection OK" : "Optional",
      },
      {
        id: "library" as const,
        title: "Library paths",
        description: "Where imported games live (optional).",
        complete: false,
        state: "pending" as const,
        stateLabel: "Optional",
      },
      {
        id: "finish" as const,
        title: "Done",
        description: "Review and create the account.",
        complete: accountReady && igdbFieldsReady,
        state: accountReady && igdbFieldsReady ? ("ok" as const) : ("pending" as const),
        stateLabel: accountReady && igdbFieldsReady ? "Ready" : "Review",
      },
    ],
    [
      accountReady,
      downloaderReady,
      igdbCheck.state,
      igdbFieldsReady,
      indexerReady,
      isIgdbConfigured,
    ]
  );

  const activeStepIndex = STEP_ORDER.indexOf(activeStep);
  const activeStepInfo = steps.find((step) => step.id === activeStep) ?? steps[0];

  const goNext = async () => {
    if (activeStep === "account") {
      const valid = await form.trigger(["username", "password", "confirmPassword"]);
      if (!valid) return;
    }

    if (activeStep === "igdb" && !isIgdbConfigured) {
      const valid = await form.trigger(["igdbClientId", "igdbClientSecret"]);
      if (!valid) return;
    }

    const nextStep = STEP_ORDER[Math.min(activeStepIndex + 1, STEP_ORDER.length - 1)];
    setActiveStep(nextStep);
  };

  const goBack = () => {
    const previousStep = STEP_ORDER[Math.max(activeStepIndex - 1, 0)];
    setActiveStep(previousStep);
  };

  const onSubmit = (data: SetupForm) => {
    setupMutation.mutate(data);
  };

  return (
    <div className="min-h-screen p-4" style={{ background: "var(--hf-bg)", color: "var(--hf-fg)" }}>
      <div className="mx-auto flex min-h-screen w-full max-w-6xl flex-col justify-center gap-5">
        <Alert className="border-amber-500/50 bg-amber-500/10 text-amber-600 dark:text-amber-400">
          <Info className="h-4 w-4" />
          <AlertTitle>Upgrading from v1.0?</AlertTitle>
          <AlertDescription>
            <div className="mt-2 text-sm space-y-2">
              <p>
                If you are upgrading from an older version (PostgreSQL),{" "}
                <strong>do not create a new account</strong>.
              </p>
              <p>
                You must migrate your data to the new database format first, otherwise your library
                will be empty.
              </p>
              <a
                href="https://github.com/Jessomadic/Questarr/blob/main/docs/MIGRATION.md"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-semibold underline underline-offset-4 hover:text-amber-800 dark:hover:text-amber-300 transition-colors"
              >
                Read Migration Guide <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </AlertDescription>
        </Alert>

        <div
          className="grid overflow-hidden rounded-2xl border lg:grid-cols-[280px_1fr]"
          style={{
            background: "var(--hf-bg-1)",
            borderColor: "var(--hf-bd)",
            boxShadow: "0 22px 70px -28px rgba(0,0,0,.85)",
          }}
        >
          <aside
            className="border-b p-5 lg:border-b-0 lg:border-r"
            style={{ borderColor: "var(--hf-bd)", background: "rgba(255,255,255,.02)" }}
          >
            <div className="mb-6 flex items-center gap-3">
              <div
                className="hf-brand-mark"
                style={{ width: 42, height: 42, borderRadius: 10, fontSize: 22 }}
                aria-hidden="true"
              >
                Q
              </div>
              <div>
                <h1 className="hf-display text-xl font-semibold">First-run setup</h1>
                <p
                  className="hf-mono mt-1 text-[10px] uppercase tracking-[.1em]"
                  style={{ color: "var(--hf-fg-3)" }}
                >
                  Questarr bootstrap
                </p>
              </div>
            </div>

            <div className="space-y-2" aria-label="Setup steps">
              {steps.map((step, index) => {
                const isActive = step.id === activeStep;
                const StepIcon = step.complete ? CheckCircle2 : Circle;

                return (
                  <button
                    key={step.id}
                    type="button"
                    onClick={() => setActiveStep(step.id)}
                    className={cn(
                      "flex w-full items-start gap-3 rounded-lg border px-3 py-3 text-left transition-colors",
                      isActive ? "border-orange-400/60 bg-orange-500/10" : "border-transparent"
                    )}
                  >
                    <span
                      className={cn(
                        "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full",
                        step.complete ? "text-emerald-300" : "text-slate-500"
                      )}
                    >
                      <StepIcon className="h-5 w-5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold">{step.title}</span>
                        <span className="hf-mono text-[10px]" style={{ color: "var(--hf-fg-3)" }}>
                          {String(index + 1).padStart(2, "0")}
                        </span>
                      </span>
                      <span
                        className="mt-1 block text-xs leading-5"
                        style={{ color: "var(--hf-fg-3)" }}
                      >
                        {step.description}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </aside>

          <main className="p-5 sm:p-8">
            <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <p
                  className="hf-mono text-[11px] uppercase tracking-[.12em]"
                  style={{ color: "var(--hf-fg-3)" }}
                >
                  Active step
                </p>
                <h2 className="hf-display mt-1 text-2xl font-semibold">{activeStepInfo.title}</h2>
              </div>
              <CheckPill state={activeStepInfo.state} label={activeStepInfo.stateLabel} />
            </div>

            <Form {...form}>
              <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
                {activeStep === "account" && (
                  <section className="grid gap-4">
                    <FormField
                      control={form.control}
                      name="username"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Username</FormLabel>
                          <div className="relative">
                            <User className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                            <FormControl>
                              <Input className="pl-9" placeholder="Choose a username" {...field} />
                            </FormControl>
                          </div>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <div className="grid gap-4 sm:grid-cols-2">
                      <FormField
                        control={form.control}
                        name="password"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Password</FormLabel>
                            <div className="relative">
                              <Lock className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                              <FormControl>
                                <Input
                                  type="password"
                                  className="pl-9"
                                  placeholder="Choose a password"
                                  {...field}
                                />
                              </FormControl>
                            </div>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <FormField
                        control={form.control}
                        name="confirmPassword"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Confirm Password</FormLabel>
                            <div className="relative">
                              <Lock className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                              <FormControl>
                                <Input
                                  type="password"
                                  className="pl-9"
                                  placeholder="Confirm your password"
                                  {...field}
                                />
                              </FormControl>
                            </div>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>
                  </section>
                )}

                {activeStep === "igdb" && (
                  <section className="space-y-5">
                    <ConnectionCard
                      icon={<Gamepad2 className="h-4 w-4" />}
                      title="IGDB metadata"
                      detail={
                        isIgdbConfigured
                          ? `Credentials are already configured from ${config?.igdb?.source ?? "Questarr"}.`
                          : igdbCheck.message
                      }
                      state={isIgdbConfigured ? "ok" : igdbCheck.state}
                      stateLabel={
                        isIgdbConfigured || igdbCheck.state === "ok"
                          ? "Connection OK"
                          : igdbCheck.message
                      }
                    />

                    {!isIgdbConfigured && (
                      <>
                        <div className="flex items-center gap-2">
                          <h3 className="font-medium flex items-center gap-2">
                            <Gamepad2 className="h-4 w-4" />
                            IGDB Configuration
                          </h3>
                          <Popover>
                            <PopoverTrigger asChild>
                              <Button variant="ghost" size="icon" className="h-6 w-6 rounded-full">
                                <HelpCircle className="h-4 w-4 text-muted-foreground" />
                                <span className="sr-only">How to get credentials</span>
                              </Button>
                            </PopoverTrigger>
                            <PopoverContent className="w-80">
                              <div className="space-y-2 text-sm">
                                <h4 className="font-bold">How to get IGDB credentials:</h4>
                                <ol className="list-decimal list-inside space-y-1 text-muted-foreground">
                                  <li>
                                    Go to the{" "}
                                    <a
                                      href="https://dev.twitch.tv/console"
                                      target="_blank"
                                      rel="noreferrer"
                                      className="text-primary underline"
                                    >
                                      Twitch Developer Portal
                                    </a>
                                  </li>
                                  <li>Register a new application named Questarr.</li>
                                  <li>
                                    Set Redirect URI to{" "}
                                    <code className="bg-muted px-1">http://localhost</code>.
                                  </li>
                                  <li>Select Application Integration as the category.</li>
                                  <li>Copy the Client ID and create a new Client Secret.</li>
                                </ol>
                              </div>
                            </PopoverContent>
                          </Popover>
                        </div>

                        <div className="grid gap-4 sm:grid-cols-2">
                          <FormField
                            control={form.control}
                            name="igdbClientId"
                            render={({ field }) => (
                              <FormItem>
                                <FormLabel>Client ID</FormLabel>
                                <FormControl>
                                  <Input placeholder="IGDB Client ID" {...field} />
                                </FormControl>
                                <FormMessage />
                              </FormItem>
                            )}
                          />

                          <FormField
                            control={form.control}
                            name="igdbClientSecret"
                            render={({ field }) => (
                              <FormItem>
                                <FormLabel>Client Secret</FormLabel>
                                <FormControl>
                                  <Input
                                    type="password"
                                    placeholder="IGDB Client Secret"
                                    {...field}
                                  />
                                </FormControl>
                                <FormMessage />
                                <FormDescription>
                                  <a
                                    href="https://api-docs.igdb.com/#account-creation"
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="underline"
                                  >
                                    How to get IGDB credentials
                                  </a>
                                </FormDescription>
                              </FormItem>
                            )}
                          />
                        </div>
                      </>
                    )}
                  </section>
                )}

                {activeStep === "indexers" && (
                  <section className="space-y-4">
                    <ConnectionCard
                      icon={<Database className="h-4 w-4" />}
                      title="Indexer"
                      detail={
                        indexerReady
                          ? `${indexerStatus?.count ?? 0} enabled indexer${indexerStatus?.count === 1 ? "" : "s"} ready for search.`
                          : "Connect Questarr to where it searches for releases. You can skip this and add one later in Settings → Indexers."
                      }
                      state={indexerReady ? "ok" : "pending"}
                      stateLabel={indexerReady ? "Connection OK" : "Optional"}
                    />
                    <PresetCardGrid presets={INDEXER_PRESETS} />
                    <p className="text-xs leading-5" style={{ color: "var(--hf-fg-3)" }}>
                      Indexer setup needs your admin account first — finish the wizard, then add one
                      from Settings → Indexers.
                    </p>
                  </section>
                )}

                {activeStep === "downloaders" && (
                  <section className="space-y-4">
                    <ConnectionCard
                      icon={<Server className="h-4 w-4" />}
                      title="Downloader"
                      detail={
                        downloaderReady
                          ? `${downloaderStatus?.count ?? 0} enabled downloader${downloaderStatus?.count === 1 ? "" : "s"} ready.`
                          : "Connect a download client (qBittorrent, Transmission, SABnzbd, NZBGet). Skip and add one later in Settings → Downloaders."
                      }
                      state={downloaderReady ? "ok" : "pending"}
                      stateLabel={downloaderReady ? "Connection OK" : "Optional"}
                    />
                    <PresetCardGrid presets={DOWNLOADER_PRESETS} />
                  </section>
                )}

                {activeStep === "library" && (
                  <section className="space-y-4">
                    <ConnectionCard
                      icon={<Database className="h-4 w-4" />}
                      title="Library paths"
                      detail="Where Questarr imports and hardlinks completed games. Defaults work for most setups — fine-tune later in Settings → Media management."
                      state="pending"
                      stateLabel="Optional"
                    />
                    <p className="text-xs leading-5" style={{ color: "var(--hf-fg-3)" }}>
                      Library and quality-profile paths are configured from Settings after first
                      login. Continue to finish.
                    </p>
                  </section>
                )}

                {activeStep === "finish" && (
                  <section className="space-y-4">
                    <ConnectionCard
                      icon={<User className="h-4 w-4" />}
                      title="Admin account"
                      detail={
                        accountReady
                          ? `Ready to create ${watched.username.trim()}.`
                          : "Account details need attention."
                      }
                      state={accountReady ? "ok" : "pending"}
                      stateLabel={accountReady ? "Ready" : "Required"}
                    />
                    <ConnectionCard
                      icon={<Gamepad2 className="h-4 w-4" />}
                      title="IGDB metadata"
                      detail={
                        isIgdbConfigured ? "Existing credentials will be used." : igdbCheck.message
                      }
                      state={isIgdbConfigured ? "ok" : igdbCheck.state}
                      stateLabel={
                        isIgdbConfigured || igdbCheck.state === "ok"
                          ? "Connection OK"
                          : igdbCheck.message
                      }
                    />
                    <p className="text-sm leading-6" style={{ color: "var(--hf-fg-3)" }}>
                      Indexers and downloaders can be finished from Settings after the first login.
                      Questarr will keep this setup focused on the account and metadata connection.
                    </p>
                  </section>
                )}

                <div
                  className="flex items-center justify-between border-t pt-5"
                  style={{ borderColor: "var(--hf-bd)" }}
                >
                  <Button
                    type="button"
                    variant="outline"
                    onClick={goBack}
                    disabled={activeStepIndex === 0 || setupMutation.isPending}
                  >
                    Back
                  </Button>
                  {activeStep === "finish" ? (
                    <Button type="submit" disabled={setupMutation.isPending || isLoadingConfig}>
                      {isLoadingConfig
                        ? "Loading..."
                        : setupMutation.isPending
                          ? "Creating Account..."
                          : "Create Account"}
                    </Button>
                  ) : (
                    <Button type="button" onClick={goNext} disabled={setupMutation.isPending}>
                      Continue
                    </Button>
                  )}
                </div>
              </form>
            </Form>
          </main>
        </div>
      </div>
    </div>
  );
}
