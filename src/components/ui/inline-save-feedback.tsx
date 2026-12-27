"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { cn } from "@/lib/utils";

export type InlineSaveFeedbackVisual =
  | "idle"
  | "no_changes"
  | "saving"
  | "success"
  | "error";

const FEEDBACK_COPY: Record<
  Exclude<InlineSaveFeedbackVisual, "idle">,
  string
> = {
  no_changes: "No changes to save.",
  saving: "Saving...",
  success: "Saved successfully.",
  error: "Failed to save. Please try again.",
};

const AUTO_HIDE_MS = 5000;

export type InlineSaveFeedbackController = {
  visual: InlineSaveFeedbackVisual;
  startSaving: () => void;
  reportNoChanges: () => void;
  reportSuccess: () => void;
  reportError: () => void;
  reset: () => void;
};

export function useInlineSaveFeedback(): InlineSaveFeedbackController {
  const [visual, setVisual] = useState<InlineSaveFeedbackVisual>("idle");
  const generationRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const bumpGeneration = useCallback(() => {
    generationRef.current += 1;
    clearTimer();
    return generationRef.current;
  }, [clearTimer]);

  const scheduleHide = useCallback(
    (generation: number) => {
      clearTimer();
      timerRef.current = setTimeout(() => {
        if (generation !== generationRef.current) return;
        setVisual("idle");
      }, AUTO_HIDE_MS);
    },
    [clearTimer],
  );

  const startSaving = useCallback(() => {
    bumpGeneration();
    setVisual("saving");
  }, [bumpGeneration]);

  const reportNoChanges = useCallback(() => {
    const gen = bumpGeneration();
    setVisual("no_changes");
    scheduleHide(gen);
  }, [bumpGeneration, scheduleHide]);

  const reportSuccess = useCallback(() => {
    const gen = bumpGeneration();
    setVisual("success");
    scheduleHide(gen);
  }, [bumpGeneration, scheduleHide]);

  const reportError = useCallback(() => {
    bumpGeneration();
    setVisual("error");
  }, [bumpGeneration]);

  const reset = useCallback(() => {
    bumpGeneration();
    setVisual("idle");
  }, [bumpGeneration]);

  useEffect(() => () => clearTimer(), [clearTimer]);

  return {
    visual,
    startSaving,
    reportNoChanges,
    reportSuccess,
    reportError,
    reset,
  };
}

const InlineSaveFeedbackScope = createContext<InlineSaveFeedbackVisual>("idle");

export function InlineSaveFeedback({
  visual,
  children,
  className,
}: {
  visual: InlineSaveFeedbackVisual;
  children: ReactNode;
  className?: string;
}) {
  const line =
    visual === "idle"
      ? "\u00a0"
      : FEEDBACK_COPY[visual as keyof typeof FEEDBACK_COPY];

  return (
    <InlineSaveFeedbackScope.Provider value={visual}>
      <div className={cn("sl-inline-save", className)}>
        <div className="sl-inline-save__control">{children}</div>
        <p
          className="sl-inline-save-feedback"
          data-state={visual}
          aria-live="polite"
        >
          {line}
        </p>
      </div>
    </InlineSaveFeedbackScope.Provider>
  );
}

export function useInlineSaveFeedbackVisual() {
  return useContext(InlineSaveFeedbackScope);
}