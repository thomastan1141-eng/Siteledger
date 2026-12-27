/** @vitest-environment jsdom */
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useInlineSaveFeedback } from "@/components/ui/inline-save-feedback";

describe("useInlineSaveFeedback", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("hides success after 5 seconds", () => {
    const { result } = renderHook(() => useInlineSaveFeedback());
    act(() => result.current.reportSuccess());
    expect(result.current.visual).toBe("success");
    act(() => vi.advanceTimersByTime(5000));
    expect(result.current.visual).toBe("idle");
  });

  it("keeps error until next save cycle", () => {
    const { result } = renderHook(() => useInlineSaveFeedback());
    act(() => result.current.reportError());
    act(() => vi.advanceTimersByTime(10000));
    expect(result.current.visual).toBe("error");
    act(() => result.current.startSaving());
    expect(result.current.visual).toBe("saving");
  });

  it("new save clears prior success timer without leaving idle mid-save", () => {
    const { result } = renderHook(() => useInlineSaveFeedback());
    act(() => result.current.reportSuccess());
    act(() => vi.advanceTimersByTime(2000));
    act(() => result.current.startSaving());
    expect(result.current.visual).toBe("saving");
    act(() => vi.advanceTimersByTime(4000));
    expect(result.current.visual).toBe("saving");
  });
});