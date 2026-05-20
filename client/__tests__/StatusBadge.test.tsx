/** @vitest-environment jsdom */
import React from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import StatusBadge from "../src/components/StatusBadge";

describe("StatusBadge", () => {
  it.each([
    ["wanted", "Wanted", "warn"],
    ["owned", "Owned", "ok"],
    ["completed", "Completed", "ok"],
    ["downloading", "Downloading", "dl"],
  ])("renders the %s status with the %s tone class", (status, label, tone) => {
    render(<StatusBadge status={status} />);
    const badge = screen.getByTestId(`badge-status-${status}`);
    expect(badge).toHaveTextContent(label);
    expect(badge.className).toContain("hf-pill");
    expect(badge.className).toContain(tone);
  });

  it("falls back to the raw status string and a neutral tone for unknown statuses", () => {
    render(<StatusBadge status="archived" />);
    const badge = screen.getByTestId("badge-status-archived");
    // Label is the raw status when there's no config entry.
    expect(badge).toHaveTextContent("archived");
    // None of the known tone classes (`ok`, `warn`, `dl`) should be applied.
    expect(badge.className).toBe("hf-pill ");
  });

  it("appends the lg modifier when size='lg' is requested", () => {
    render(<StatusBadge status="owned" size="lg" />);
    const badge = screen.getByTestId("badge-status-owned");
    expect(badge.className).toContain("lg");
  });

  it("renders the leading dot indicator inside the pill", () => {
    render(<StatusBadge status="downloading" />);
    const badge = screen.getByTestId("badge-status-downloading");
    expect(badge.querySelector(".dot")).not.toBeNull();
  });
});
