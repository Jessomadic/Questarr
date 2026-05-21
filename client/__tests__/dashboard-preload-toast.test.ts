import { describe, expect, it } from "vitest";
import { formatPreloadCompleteDescription } from "../src/components/Dashboard";

describe("formatPreloadCompleteDescription", () => {
  const base = { searched: 0, cached: 0, skipped: 0, failed: 0 };

  it("renders the baseline counts with no skip reasons and no failures", () => {
    expect(formatPreloadCompleteDescription({ ...base, searched: 3, cached: 1 })).toBe(
      "3 searched, 1 already cached, 0 skipped."
    );
  });

  it("rolls skippedUnreleased and skippedNoXrel into the total skipped count", () => {
    const out = formatPreloadCompleteDescription({
      ...base,
      searched: 2,
      cached: 0,
      skipped: 1,
      skippedUnreleased: 3,
      skippedNoXrel: 4,
    });
    // total skipped = 1 + 3 + 4 = 8
    expect(out).toContain("8 skipped");
  });

  it("annotates the skip count with a parenthesized breakdown when reasons exist", () => {
    const out = formatPreloadCompleteDescription({
      ...base,
      skippedUnreleased: 2,
      skippedNoXrel: 5,
    });
    expect(out).toBe("0 searched, 0 already cached, 7 skipped (2 unreleased, 5 not on xREL).");
  });

  it("omits a reason from the breakdown when its count is zero", () => {
    const out = formatPreloadCompleteDescription({
      ...base,
      skippedUnreleased: 2,
      skippedNoXrel: 0,
    });
    expect(out).toBe("0 searched, 0 already cached, 2 skipped (2 unreleased).");
    expect(out).not.toContain("not on xREL");
  });

  it("does not add a breakdown when both reason counts are missing or zero", () => {
    expect(formatPreloadCompleteDescription({ ...base, skipped: 2 })).toBe(
      "0 searched, 0 already cached, 2 skipped."
    );
  });

  it("appends a failure suffix only when failed > 0", () => {
    expect(formatPreloadCompleteDescription({ ...base, failed: 2 })).toBe(
      "0 searched, 0 already cached, 0 skipped, 2 failed."
    );
    expect(formatPreloadCompleteDescription({ ...base, failed: 0 })).not.toContain("failed");
  });

  it("combines a skip breakdown and a failure suffix in the correct order", () => {
    const out = formatPreloadCompleteDescription({
      searched: 5,
      cached: 2,
      skipped: 0,
      skippedUnreleased: 1,
      skippedNoXrel: 1,
      failed: 3,
    });
    expect(out).toBe(
      "5 searched, 2 already cached, 2 skipped (1 unreleased, 1 not on xREL), 3 failed."
    );
  });
});
