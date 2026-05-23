import { useAuth } from "@/lib/auth";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Lock, User, ArrowRight } from "lucide-react";

const loginSchema = z.object({
  username: z.string().min(1, "Username is required"),
  password: z.string().min(1, "Password is required"),
});

type LoginForm = z.infer<typeof loginSchema>;

const SERVICE_BADGES = ["IGDB", "Prowlarr", "qBittorrent", "xREL.to"];

export default function LoginPage() {
  const { login, isLoading } = useAuth();
  const form = useForm<LoginForm>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      username: "",
      password: "",
    },
  });

  const onSubmit = async (data: LoginForm) => {
    await login(data);
  };

  return (
    <div className="min-h-screen flex" style={{ background: "var(--hf-bg)" }}>
      {/* Left — cinematic hero */}
      <div
        className="relative hidden md:flex flex-col justify-end overflow-hidden"
        style={{
          flex: "1 1 60%",
          background: "linear-gradient(150deg, #1a0d14 0%, #5e1228 100%)",
        }}
      >
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              "radial-gradient(circle at 30% 40%, rgba(0,0,0,0) 0%, rgba(10,12,18,.82) 100%)",
          }}
        />
        <div className="relative p-12 lg:p-16 max-w-2xl">
          <div
            className="hf-mono mb-5"
            style={{
              fontSize: 11,
              letterSpacing: ".22em",
              color: "rgba(255,255,255,.5)",
              textTransform: "uppercase",
            }}
          >
            Questarr · v1.3.0
          </div>
          <h1
            className="hf-display text-white"
            style={{
              fontSize: 52,
              fontWeight: 600,
              lineHeight: 1.02,
              letterSpacing: "-.025em",
              margin: 0,
            }}
          >
            Your game library, actually under control.
          </h1>
          <p
            className="mt-5 max-w-lg"
            style={{ fontSize: 14.5, lineHeight: 1.6, color: "rgba(255,255,255,.72)" }}
          >
            Discover, track and grab PC games across indexers and downloaders. IGDB metadata, Steam
            wishlist sync, xREL.to &amp; RSS feeds — all in one box.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-2">
            {SERVICE_BADGES.map((b) => (
              <span
                key={b}
                className="hf-mono inline-flex items-center gap-2"
                style={{
                  fontSize: 11,
                  letterSpacing: ".06em",
                  color: "rgba(255,255,255,.6)",
                  textTransform: "uppercase",
                }}
              >
                <span
                  style={{
                    width: 5,
                    height: 5,
                    borderRadius: "50%",
                    background: "var(--hf-accent)",
                  }}
                />
                {b}
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* Right — sign-in panel */}
      <div
        className="flex flex-col justify-center px-8 sm:px-12 w-full"
        style={{
          flex: "1 1 40%",
          maxWidth: 460,
          background: "var(--hf-bg-1)",
          borderLeft: "1px solid var(--hf-bd)",
        }}
      >
        <div className="flex items-center gap-3 mb-8">
          <div
            className="hf-brand-mark"
            style={{ width: 36, height: 36, borderRadius: 9, fontSize: 18 }}
            aria-hidden="true"
          >
            Q
          </div>
          <div>
            <div
              className="hf-display"
              style={{ fontSize: 16, fontWeight: 600, color: "var(--hf-fg)" }}
            >
              Questarr
            </div>
            <div className="hf-mono" style={{ fontSize: 10, color: "var(--hf-fg-3)" }}>
              home server
            </div>
          </div>
        </div>

        <h2 className="hf-display" style={{ fontSize: 24, fontWeight: 600, color: "var(--hf-fg)" }}>
          Sign in
        </h2>
        <p className="mt-1 mb-6 text-sm" style={{ color: "var(--hf-fg-3)" }}>
          First time?{" "}
          <Link href="/setup">
            <span style={{ color: "var(--hf-accent)", cursor: "pointer" }}>
              Start the setup wizard →
            </span>
          </Link>
        </p>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <FormField
              control={form.control}
              name="username"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Username</FormLabel>
                  <FormControl>
                    <div className="relative">
                      <User className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                      <Input className="pl-9" placeholder="Enter your username" {...field} />
                    </div>
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="password"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Password</FormLabel>
                  <FormControl>
                    <div className="relative">
                      <Lock className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                      <Input
                        type="password"
                        className="pl-9"
                        autoComplete="current-password"
                        placeholder="Enter your password"
                        {...field}
                      />
                    </div>
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <Button type="submit" className="w-full gap-2" disabled={isLoading}>
              {isLoading ? "Signing in…" : "Sign in"}
              {!isLoading && <ArrowRight className="h-4 w-4" />}
            </Button>
          </form>
        </Form>
      </div>
    </div>
  );
}
