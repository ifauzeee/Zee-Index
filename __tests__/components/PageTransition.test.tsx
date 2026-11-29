import { describe, expect, it } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import PageTransition from "@/components/ui/PageTransition";

/**
 * Uses the real framer-motion package on purpose: the rest of the suite mocks it.
 * This is the only test that proves the installed version still resolves our
 * variant objects and animates them (the surface the v11 -> v14 bump touches).
 */
describe("PageTransition with real framer-motion", () => {
  it("applies the hidden variant on mount and lands on the visible variant", async () => {
    const { container } = render(
      <PageTransition>
        <span>isi halaman</span>
      </PageTransition>,
    );

    expect(screen.getByText("isi halaman")).toBeInTheDocument();

    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper).not.toBeNull();
    // hidden: { opacity: 0, y: 12 } — proves the variant name resolved and
    // its values reached the DOM instead of being dropped as invalid.
    expect(wrapper.getAttribute("style")).toContain("opacity: 0");

    await waitFor(
      () => {
        expect(wrapper.getAttribute("style")).toContain("opacity: 1");
      },
      { timeout: 3000 },
    );
  });
});
