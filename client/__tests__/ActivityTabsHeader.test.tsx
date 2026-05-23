/** @vitest-environment jsdom */
import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import ActivityTabsHeader from "../src/components/ActivityTabsHeader";

const navigate = vi.fn();
vi.mock("wouter", () => ({
  useLocation: () => ["/activity/queue", (...args: unknown[]) => navigate(...args)],
}));

describe("ActivityTabsHeader", () => {
  it("renders the three activity tabs and marks the active one", () => {
    navigate.mockReset();
    render(<ActivityTabsHeader active="queue" />);

    expect(screen.getByTestId("tab-activity-queue")).toHaveAttribute("aria-selected", "true");
    expect(screen.getByTestId("tab-activity-history")).toHaveAttribute("aria-selected", "false");
    expect(screen.getByTestId("tab-activity-blocklist")).toHaveAttribute("aria-selected", "false");

    // Active tab carries the .active modifier in addition to .hf-tab.
    expect(screen.getByTestId("tab-activity-queue").className).toContain("active");
    expect(screen.getByTestId("tab-activity-history").className).not.toContain("active");
  });

  it("exposes the row as a tablist with the right aria-label", () => {
    navigate.mockReset();
    render(<ActivityTabsHeader active="queue" />);

    const list = screen.getByRole("tablist");
    expect(list).toHaveAttribute("aria-label", "Activity sections");
    expect(screen.getAllByRole("tab")).toHaveLength(3);
  });

  it("renders count chips only for tabs with a positive count", () => {
    navigate.mockReset();
    render(<ActivityTabsHeader active="queue" counts={{ queue: 3, history: 0, blocklist: 7 }} />);

    expect(screen.getByTestId("tab-activity-queue").querySelector(".ct")?.textContent).toBe("3");
    expect(screen.getByTestId("tab-activity-history").querySelector(".ct")).toBeNull();
    expect(screen.getByTestId("tab-activity-blocklist").querySelector(".ct")?.textContent).toBe(
      "7"
    );
  });

  it("navigates to the right URL when each tab is clicked", () => {
    navigate.mockReset();
    render(<ActivityTabsHeader active="queue" />);

    fireEvent.click(screen.getByTestId("tab-activity-queue"));
    expect(navigate).toHaveBeenLastCalledWith("/activity/queue");

    fireEvent.click(screen.getByTestId("tab-activity-history"));
    expect(navigate).toHaveBeenLastCalledWith("/activity/history");

    fireEvent.click(screen.getByTestId("tab-activity-blocklist"));
    expect(navigate).toHaveBeenLastCalledWith("/activity/blocklist");

    expect(navigate).toHaveBeenCalledTimes(3);
  });

  it("supports rendering with the other tabs marked active", () => {
    navigate.mockReset();
    const { rerender } = render(<ActivityTabsHeader active="history" />);
    expect(screen.getByTestId("tab-activity-history")).toHaveAttribute("aria-selected", "true");

    rerender(<ActivityTabsHeader active="blocklist" />);
    expect(screen.getByTestId("tab-activity-blocklist")).toHaveAttribute("aria-selected", "true");
  });
});
