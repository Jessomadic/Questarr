/** @vitest-environment jsdom */
import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { useMonitoredMutation } from "../src/hooks/use-monitored-mutation";
import { apiRequest } from "@/lib/queryClient";

const toastSpy = vi.fn();

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: toastSpy }),
}));

vi.mock("@/lib/queryClient", () => ({
  apiRequest: vi.fn(),
}));

function Harness() {
  const mutation = useMonitoredMutation();
  return (
    <>
      <button
        data-testid="btn-enable"
        onClick={() => mutation.mutate({ gameId: "g-1", monitored: true })}
      >
        enable
      </button>
      <button
        data-testid="btn-disable"
        onClick={() => mutation.mutate({ gameId: "g-1", monitored: false })}
      >
        disable
      </button>
    </>
  );
}

const renderWithClient = (ui: React.ReactElement) => {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
};

describe("useMonitoredMutation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("PATCHes the monitored endpoint and shows the enabled toast on success", async () => {
    vi.mocked(apiRequest).mockResolvedValue({
      json: async () => ({ monitored: true }),
    } as Response);

    renderWithClient(<Harness />);
    fireEvent.click(screen.getByTestId("btn-enable"));

    await waitFor(() => {
      expect(apiRequest).toHaveBeenCalledWith("PATCH", "/api/games/g-1/monitored", {
        monitored: true,
      });
      expect(toastSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          description: expect.stringMatching(/Monitoring enabled/),
        })
      );
    });
  });

  it("shows the paused toast when monitoring is turned off", async () => {
    vi.mocked(apiRequest).mockResolvedValue({
      json: async () => ({ monitored: false }),
    } as Response);

    renderWithClient(<Harness />);
    fireEvent.click(screen.getByTestId("btn-disable"));

    await waitFor(() => {
      expect(toastSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          description: expect.stringMatching(/Monitoring paused/),
        })
      );
    });
  });

  it("emits a destructive error toast when the API call fails", async () => {
    vi.mocked(apiRequest).mockRejectedValue(new Error("network down"));

    renderWithClient(<Harness />);
    fireEvent.click(screen.getByTestId("btn-enable"));

    await waitFor(() => {
      expect(toastSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          description: "Failed to update monitor state",
          variant: "destructive",
        })
      );
    });
  });
});
