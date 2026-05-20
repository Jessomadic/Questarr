import { describe, expect, it } from "vitest";
import { gradientForTitle } from "../src/lib/cover-gradient";

describe("gradientForTitle", () => {
  it("returns deterministic values for the same title", () => {
    const a = gradientForTitle("Cyber Quest");
    const b = gradientForTitle("Cyber Quest");
    expect(a).toEqual(b);
  });

  it("produces different gradients for different titles", () => {
    const a = gradientForTitle("Cyber Quest");
    const b = gradientForTitle("Mafia IV");
    // At least one of the three components should differ — given the hash
    // mixer, identical output for distinct titles would indicate a bug.
    expect(a).not.toEqual(b);
  });

  it("constrains the angle to the 120-179 degree band", () => {
    const titles = ["", "A", "Long Title with spaces", "X", "Mafia", "Cyber Quest GOTY"];
    for (const t of titles) {
      const { angle } = gradientForTitle(t);
      expect(angle).toBeGreaterThanOrEqual(120);
      expect(angle).toBeLessThan(180);
    }
  });

  it("emits well-formed HSL color strings within the configured saturation/lightness", () => {
    const { from, to } = gradientForTitle("Title");
    // from = hsl(H, 32%, 12%), to = hsl(H', 56%, 38%)
    expect(from).toMatch(/^hsl\(\d+, 32%, 12%\)$/);
    expect(to).toMatch(/^hsl\(\d+, 56%, 38%\)$/);

    const fromHue = Number(/^hsl\((\d+),/.exec(from)?.[1]);
    const toHue = Number(/^hsl\((\d+),/.exec(to)?.[1]);
    expect(fromHue).toBeGreaterThanOrEqual(0);
    expect(fromHue).toBeLessThan(360);
    expect(toHue).toBeGreaterThanOrEqual(0);
    expect(toHue).toBeLessThan(360);
    // The "to" hue is the "from" hue rotated by +24 (modulo 360).
    expect(toHue).toBe((fromHue + 24) % 360);
  });

  it("handles the empty-string title without throwing", () => {
    const g = gradientForTitle("");
    // Empty string → hash is 0 → hue 0, angle 120.
    expect(g.angle).toBe(120);
    expect(g.from).toBe("hsl(0, 32%, 12%)");
    expect(g.to).toBe("hsl(24, 56%, 38%)");
  });
});
