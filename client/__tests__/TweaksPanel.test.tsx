/** @vitest-environment jsdom */
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import TweaksPanel from "../src/components/TweaksPanel";

describe("TweaksPanel", () => {
  beforeEach(() => {
    window.localStorage.clear();
    delete document.documentElement.dataset.accent;
  });

  it("defaults to orange and persists selected accents", () => {
    render(<TweaksPanel />);

    expect(document.documentElement.dataset.accent).toBe("orange");
    fireEvent.click(screen.getByRole("button", { name: /open appearance tweaks/i }));
    fireEvent.click(screen.getByRole("button", { name: /use teal accent/i }));

    expect(document.documentElement.dataset.accent).toBe("teal");
    expect(window.localStorage.getItem("questarr:accent")).toBe("teal");
    expect(screen.getByRole("button", { name: /use teal accent/i })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
  });

  it("restores a saved accent when mounted", () => {
    window.localStorage.setItem("questarr:accent", "violet");

    render(<TweaksPanel />);

    expect(document.documentElement.dataset.accent).toBe("violet");
  });
});
