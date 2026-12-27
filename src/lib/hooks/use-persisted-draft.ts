"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { SiteSaveUiState } from "@/components/ui/site-save-button";

export type UsePersistedDraftOptions<T> = {
  enabled?: boolean;
  isEqual?: (a: T, b: T) => boolean;
  debounceMs?: number;
  autoSaveIntervalMs?: number;
  /**
   * `interval`: legacy timer from mount (Purchases).
   * `firstDirty`: one deadline at first edit; further edits do not extend it.
   */
  autoSaveMode?: "interval" | "firstDirty";
  save: (draft: T) => Promise<void>;
  onManualSaveSuccess?: () => void;
  onManualSaveError?: () => void;
};

export function usePersistedDraft<T>(options: UsePersistedDraftOptions<T>) {
  const {
    enabled = true,
    debounceMs = 500,
    autoSaveIntervalMs = 60_000,
    autoSaveMode = "interval",
    save,
    onManualSaveSuccess,
    onManualSaveError,
    isEqual = (a, b) => JSON.stringify(a) === JSON.stringify(b),
  } = options;

  const baselineRef = useRef<T | null>(null);
  const draftRef = useRef<T | null>(null);
  const dirtyRef = useRef(false);
  const savingRef = useRef(false);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoSaveDeadlineRef = useRef<number | null>(null);
  const [saveUiState, setSaveUiState] = useState<SiteSaveUiState>("saved");

  const lastErrorRef = useRef(false);

  const saveRef = useRef(save);
  saveRef.current = save;
  const onManualSaveSuccessRef = useRef(onManualSaveSuccess);
  onManualSaveSuccessRef.current = onManualSaveSuccess;
  const onManualSaveErrorRef = useRef(onManualSaveError);
  onManualSaveErrorRef.current = onManualSaveError;

  const syncUi = useCallback(() => {
    if (savingRef.current) {
      setSaveUiState("saving");
      return;
    }
    if (dirtyRef.current) {
      setSaveUiState(lastErrorRef.current ? "error" : "dirty");
      return;
    }
    setSaveUiState("saved");
  }, []);

  const setBaseline = useCallback(
    (next: T) => {
      baselineRef.current = next;
      draftRef.current = next;
      dirtyRef.current = false;
      autoSaveDeadlineRef.current = null;
      lastErrorRef.current = false;
      setSaveUiState("saved");
    },
    [],
  );

  const updateDraft = useCallback(
    (mutate: (prev: T) => T) => {
      if (!enabled || draftRef.current === null) return;
      const next = mutate(draftRef.current);
      draftRef.current = next;
      const dirty = baselineRef.current
        ? !isEqual(next, baselineRef.current)
        : true;
      dirtyRef.current = dirty;
      if (dirty) {
        lastErrorRef.current = false;
        setSaveUiState("dirty");
        if (
          autoSaveMode === "firstDirty" &&
          autoSaveDeadlineRef.current == null
        ) {
          autoSaveDeadlineRef.current = Date.now() + autoSaveIntervalMs;
        }
      } else {
        autoSaveDeadlineRef.current = null;
        setSaveUiState("saved");
      }
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = setTimeout(() => {
        debounceTimerRef.current = null;
      }, debounceMs);
    },
    [autoSaveIntervalMs, autoSaveMode, debounceMs, enabled, isEqual],
  );

  const flushSave = useCallback(
    async (manual: boolean) => {
      if (!enabled || !draftRef.current || savingRef.current) return;
      if (!dirtyRef.current) return;
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      const payload = draftRef.current;
      const baselineAtStart = baselineRef.current;
      savingRef.current = true;
      setSaveUiState("saving");
      try {
        await saveRef.current(payload);
        if (draftRef.current === payload) {
          baselineRef.current = payload;
          dirtyRef.current = false;
          autoSaveDeadlineRef.current = null;
        } else {
          dirtyRef.current = baselineRef.current
            ? !isEqual(draftRef.current, baselineRef.current)
            : true;
        }
        savingRef.current = false;
        if (dirtyRef.current) {
          setSaveUiState(lastErrorRef.current ? "error" : "dirty");
        } else {
          lastErrorRef.current = false;
          setSaveUiState("saved");
          if (manual) onManualSaveSuccessRef.current?.();
        }
      } catch {
        savingRef.current = false;
        dirtyRef.current = true;
        lastErrorRef.current = true;
        setSaveUiState("error");
        if (manual) onManualSaveErrorRef.current?.();
        draftRef.current = payload;
        baselineRef.current = baselineAtStart;
      }
    },
    [enabled, isEqual],
  );

  const flushSaveRef = useRef(flushSave);
  flushSaveRef.current = flushSave;

  useEffect(() => {
    if (!enabled || autoSaveMode !== "interval" || !autoSaveIntervalMs) return;
    const id = window.setInterval(() => {
      void flushSaveRef.current(false);
    }, autoSaveIntervalMs);
    return () => window.clearInterval(id);
  }, [autoSaveIntervalMs, autoSaveMode, enabled]);

  useEffect(() => {
    if (!enabled || autoSaveMode !== "firstDirty") return;
    const tick = window.setInterval(() => {
      const deadline = autoSaveDeadlineRef.current;
      if (!deadline || !dirtyRef.current || savingRef.current) return;
      if (Date.now() < deadline) return;
      autoSaveDeadlineRef.current = null;
      void flushSaveRef.current(false);
    }, 1000);
    return () => window.clearInterval(tick);
  }, [autoSaveMode, enabled]);

  useEffect(() => {
    if (!enabled) return;
    return () => {
      if (dirtyRef.current) void flushSaveRef.current(false);
    };
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    const onVis = () => {
      if (document.visibilityState === "hidden" && dirtyRef.current) {
        void flushSaveRef.current(false);
      }
    };
    window.addEventListener("visibilitychange", onVis);
    return () => window.removeEventListener("visibilitychange", onVis);
  }, [enabled]);

  const manualSave = useCallback(async () => {
    autoSaveDeadlineRef.current = null;
    await flushSave(true);
  }, [flushSave]);

  return {
    saveUiState,
    setBaseline,
    updateDraft,
    draftRef,
    isDirty: () => dirtyRef.current,
    manualSave,
    flushPending: () => flushSave(false),
    syncUi,
  };
}