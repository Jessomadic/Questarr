/** @vitest-environment jsdom */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import CoverBackdrop from "../src/components/CoverBackdrop";

describe("CoverBackdrop", () => {
  it("renders the layered cover treatment", () => {
    const { container } = render(
      <div className="relative">
        <CoverBackdrop title="Strange Antiquities" showGrid />
      </div>
    );

    expect(screen.getByTestId("cover-backdrop-cover")).toBeInTheDocument();
    expect(container.querySelector(".hf-cover-grid-pattern")).toBeInTheDocument();
    expect(container.querySelector(".hf-cover-screen-circle")).toBeInTheDocument();
    expect(container.querySelector(".hf-cover-dark-wedge")).toBeInTheDocument();
  });

  it("can render the wider hero variant", () => {
    render(
      <div className="relative">
        <CoverBackdrop title="Subnautica 2" variant="hero" />
      </div>
    );

    expect(screen.getByTestId("cover-backdrop-hero")).toBeInTheDocument();
  });
});
