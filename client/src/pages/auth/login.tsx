import { useAuth } from "@/lib/auth";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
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
import { Lock, User } from "lucide-react";
import { GitHubVersionLink } from "@/components/GitHubVersionLink";

const loginSchema = z.object({
  username: z.string().min(1, "Username is required"),
  password: z.string().min(1, "Password is required"),
});

type LoginForm = z.infer<typeof loginSchema>;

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
    <div
      className="min-h-screen flex flex-col items-center justify-center p-4"
      style={{ background: "var(--hf-bg)" }}
    >
      <div
        className="w-full max-w-md"
        style={{
          background: "var(--hf-bg-1)",
          border: "1px solid var(--hf-bd)",
          borderRadius: 14,
          padding: "32px 28px",
          boxShadow: "0 20px 60px -20px rgba(0,0,0,.8)",
        }}
      >
        <div className="flex flex-col items-center text-center mb-6">
          <div
            className="hf-brand-mark mb-3"
            style={{ width: 44, height: 44, borderRadius: 10, fontSize: 22 }}
            aria-hidden="true"
          >
            Q
          </div>
          <h1
            className="hf-display"
            style={{ fontSize: 22, fontWeight: 600, color: "var(--hf-fg)" }}
          >
            Welcome back
          </h1>
          <p
            className="hf-mono mt-1"
            style={{
              fontSize: 10.5,
              letterSpacing: ".1em",
              textTransform: "uppercase",
              color: "var(--hf-fg-3)",
            }}
          >
            Sign in to your library
          </p>
        </div>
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
            <Button type="submit" className="w-full" disabled={isLoading}>
              {isLoading ? "Signing in…" : "Sign in"}
            </Button>
          </form>
        </Form>
      </div>
      <div className="mt-6 flex items-center justify-center">
        <GitHubVersionLink />
      </div>
    </div>
  );
}
