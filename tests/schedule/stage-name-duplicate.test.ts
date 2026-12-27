import { describe, expect, it } from "vitest";
import { suggestNumberedStageName } from "@/lib/stage-name-duplicate";

describe("suggestNumberedStageName", () => {
  it("picks the smallest free suffix", () => {
    const existing = ["Plumbing work", "Plumbing work (1)", "Plumbing work (2)"];
    expect(suggestNumberedStageName("Plumbing work", existing)).toBe(
      "Plumbing work (3)",
    );
  });

  it("reuses a missing lower number", () => {
    const existing = ["Plumbing work", "Plumbing work (2)"];
    expect(suggestNumberedStageName("Plumbing work", existing)).toBe(
      "Plumbing work (1)",
    );
  });

  it("preserves existing base casing", () => {
    const existing = ["Plumbing work"];
    expect(suggestNumberedStageName("plumbing work", existing)).toBe(
      "Plumbing work (1)",
    );
  });

  it("handles numbered input", () => {
    const existing = ["Plumbing work", "Plumbing work (2)"];
    expect(suggestNumberedStageName("Plumbing work (1)", existing)).toBe(
      "Plumbing work (1)",
    );
  });
});