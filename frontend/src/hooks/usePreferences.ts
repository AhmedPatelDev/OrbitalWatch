import { useCallback, useEffect, useState } from "react";
import type { AppMode, ViewMode } from "../types";

const VIEW_MODE_KEY = "orbitalwatch:viewMode";
const ANIMATIONS_KEY = "orbitalwatch:animationsEnabled";
const APP_MODE_KEY = "orbitalwatch:appMode";

function getInitialViewMode(): ViewMode {
  try {
    const saved = window.localStorage.getItem(VIEW_MODE_KEY);
    if (saved === "2d" || saved === "3d") {
      return saved;
    }
  } catch {
    // ignore storage access errors
  }
  return "3d";
}

function getInitialAppMode(): AppMode {
  try {
    const saved = window.localStorage.getItem(APP_MODE_KEY);
    if (saved === "threats" || saved === "access") {
      return saved;
    }
  } catch {
    // ignore storage access errors
  }
  return "threats";
}

function getInitialAnimationsEnabled(): boolean {
  try {
    const saved = window.localStorage.getItem(ANIMATIONS_KEY);
    if (saved === "true") return true;
    if (saved === "false") return false;
  } catch {
    // ignore storage access errors
  }

  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    return !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }
  return true;
}

export function usePreferences() {
  const [viewMode, setViewMode] = useState<ViewMode>(getInitialViewMode);
  const [appMode, setAppMode] = useState<AppMode>(getInitialAppMode);
  const [animationsEnabled, setAnimationsEnabled] = useState<boolean>(
    getInitialAnimationsEnabled
  );

  useEffect(() => {
    try {
      window.localStorage.setItem(VIEW_MODE_KEY, viewMode);
    } catch {
      // ignore storage write errors
    }
  }, [viewMode]);

  useEffect(() => {
    try {
      window.localStorage.setItem(APP_MODE_KEY, appMode);
    } catch {
      // ignore storage write errors
    }
  }, [appMode]);

  useEffect(() => {
    try {
      window.localStorage.setItem(ANIMATIONS_KEY, String(animationsEnabled));
    } catch {
      // ignore storage write errors
    }
  }, [animationsEnabled]);

  const toggleAnimations = useCallback(() => {
    setAnimationsEnabled((prev) => !prev);
  }, []);

  return {
    viewMode,
    setViewMode,
    appMode,
    setAppMode,
    animationsEnabled,
    toggleAnimations,
  };
}
