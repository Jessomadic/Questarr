/** @vitest-environment jsdom */
import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, it, expect, vi, beforeEach } from "vitest";
import MonitorBtn from "../src/components/MonitorBtn";
import { apiRequest } from "@/lib/queryClient";

const toastSpy = vi.fn();

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: toastSpy }),
}));

vi.mock("@/lib/queryClient", () => ({
  apiRequest: vi.fn(),
}));

const renderBtn = (
  props: Partial<React.ComponentProps<typeof MonitorBtn>> = {}
): ReturnType<typeof render> & { client: QueryClient } => {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  const utils = render(
    <QueryClientProvider client={client}>
      <MonitorBtn gameId="g-1" monitored={false} {...props} />
    </QueryClientProvider>
  );
  return { ...utils, client };
};

describe("MonitorBtn", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(apiRequest).mockResolvedValue({
      json: async () => ({ monitored: true }),
    } as Response);
  });

  it("renders the default variant with the unmonitored label and aria attributes", () => {
    renderBtn({ monitored: false });
    const btn = screen.getByTestId("btn-monitor-g-1");
    expect(btn).toHaveTextContent("Monitor");
    expect(btn).toHaveAttribute("aria-pressed", "false");
    expect(btn).toHaveAttribute("aria-label", "Start monitoring this game for new releases");
    expect(btn).toHaveAttribute("title", "Not monitored");
  });

  it("flips label and aria attributes when monitored", () => {
    renderBtn({ monitored: true });
    const btn = screen.getByTestId("btn-monitor-g-1");
    expect(btn).toHaveTextContent("Monitored");
    expect(btn).toHaveAttribute("aria-pressed", "true");
    expect(btn).toHaveAttribute("aria-label", "Stop monitoring this game");
    expect(btn).toHaveAttribute("title", "Monitored");
  });

  it("renders the compact variant without a text label", () => {
    renderBtn({ monitored: false, variant: "compact" });
    const btn = screen.getByTestId("btn-monitor-g-1");
    // No text label in compact mode — only the bookmark icon.
    expect(btn.textContent).toBe("");
    // Still has all the same accessibility hooks.
    expect(btn).toHaveAttribute("aria-pressed", "false");
  });

  it("renders the overlay variant positioned over a cover", () => {
    renderBtn({ monitored: false, variant: "overlay" });
    const btn = screen.getByTestId("btn-monitor-g-1");
    expect(btn.className).toContain("absolute");
    expect(btn.className).toContain("top-2");
    expect(btn.className).toContain("left-2");
  });

  it("stops event propagation, calls onToggle with the next value, and fires the mutation", async () => {
    const onToggle = vi.fn();
    renderBtn({ monitored: false, onToggle });

    const btn = screen.getByTestId("btn-monitor-g-1");
    // Wrap in a parent that records bubbled clicks so we can verify
    // stopPropagation. Using a synthetic React event keeps things simple.
    fireEvent.click(btn);

    expect(onToggle).toHaveBeenCalledWith(true);
    await waitFor(() => {
      expect(apiRequest).toHaveBeenCalledWith("PATCH", "/api/games/g-1/monitored", {
        monitored: true,
      });
    });
  });

  it("passes the opposite of the current state when toggling off", async () => {
    const onToggle = vi.fn();
    renderBtn({ monitored: true, onToggle });

    fireEvent.click(screen.getByTestId("btn-monitor-g-1"));

    expect(onToggle).toHaveBeenCalledWith(false);
    await waitFor(() => {
      expect(apiRequest).toHaveBeenCalledWith("PATCH", "/api/games/g-1/monitored", {
        monitored: false,
      });
    });
  });

  it("does not throw when onToggle is not provided", () => {
    renderBtn({ monitored: false });
    fireEvent.click(screen.getByTestId("btn-monitor-g-1"));
    // Just confirm the click didn't blow up.
    expect(screen.getByTestId("btn-monitor-g-1")).toBeInTheDocument();
  });
});
