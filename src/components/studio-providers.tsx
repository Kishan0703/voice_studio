"use client";

import {
  FluentProvider,
  SSRProvider,
  webDarkTheme,
  webLightTheme,
} from "@fluentui/react-components";
import { createContext, useContext, useMemo, useState } from "react";

type ThemeMode = "light" | "dark";

interface ThemeContextValue {
  readonly mode: ThemeMode;
  readonly toggle: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function StudioProviders({ children }: { readonly children: React.ReactNode }) {
  const [mode, setMode] = useState<ThemeMode>("light");
  const value = useMemo<ThemeContextValue>(
    () => ({
      mode,
      toggle: () => setMode((current) => (current === "light" ? "dark" : "light")),
    }),
    [mode],
  );

  return (
    <SSRProvider>
      <ThemeContext.Provider value={value}>
        <FluentProvider theme={mode === "light" ? webLightTheme : webDarkTheme}>
          {children}
        </FluentProvider>
      </ThemeContext.Provider>
    </SSRProvider>
  );
}

export function useStudioTheme(): ThemeContextValue {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error("useStudioTheme must be used inside StudioProviders");
  }
  return context;
}
