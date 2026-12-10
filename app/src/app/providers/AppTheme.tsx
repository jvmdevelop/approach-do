import "@fontsource-variable/inter";
import { createContext, useContext, useEffect, useMemo, useState, type PropsWithChildren } from "react";
import { CssBaseline, ThemeProvider, alpha, createTheme, useMediaQuery, type PaletteMode } from "@mui/material";

export type ThemePreference = "system" | "light" | "dark";

const STORAGE_KEY = "mydoc.theme";

const tokens = {
  light: {
    primary: "#0b72d9",
    primaryDark: "#0757ae",
    tint: "#e8f1fc",
    bg: "#f4f6fa",
    paper: "#ffffff",
    ink: "#101828",
    muted: "#667085",
    line: "#e4e9f0",
    track: "#eef1f6",
    thumb: "#ffffff",
    shadow: "0 1px 2px rgba(16,24,40,.04)",
  },
  dark: {
    primary: "#4c9bf0",
    primaryDark: "#2f80dc",
    tint: "#15304f",
    bg: "#0b111c",
    paper: "#141c2b",
    ink: "#e7ecf3",
    muted: "#94a2b8",
    line: "#243046",
    track: "#1b2537",
    thumb: "#2a3650",
    shadow: "none",
  },
};

function createAppTheme(mode: PaletteMode) {
  const c = tokens[mode];
  return createTheme({
    palette: {
      mode,
      primary: { main: c.primary, dark: c.primaryDark, light: c.tint, contrastText: "#fff" },
      success: { main: mode === "dark" ? "#3ccf7b" : "#12a150" },
      warning: { main: mode === "dark" ? "#f0a935" : "#dc8a06" },
      error: { main: mode === "dark" ? "#ff6b6f" : "#e5484d" },
      info: { main: mode === "dark" ? "#56b6f7" : "#0288d1" },
      background: { default: c.bg, paper: c.paper },
      divider: c.line,
      text: { primary: c.ink, secondary: c.muted },
    },
    shape: { borderRadius: 4 },
    typography: {
      fontFamily: '"Inter Variable", "Inter", "Segoe UI", system-ui, sans-serif',
      h4: { fontWeight: 700, letterSpacing: "-.03em" },
      h5: { fontWeight: 700, letterSpacing: "-.025em" },
      h6: { fontWeight: 650, letterSpacing: "-.02em" },
      body1: { fontSize: 15, lineHeight: 1.45 },
      body2: { fontSize: 13.5, lineHeight: 1.45 },
      button: { fontWeight: 600, letterSpacing: 0, textTransform: "none" },
      overline: { fontWeight: 700, letterSpacing: ".06em", fontSize: 11.5 },
    },
    components: {
      MuiCssBaseline: { styleOverrides: { body: { WebkitTapHighlightColor: "transparent" } } },
      MuiCard: {
        defaultProps: { elevation: 0 },
        styleOverrides: {
          root: { borderRadius: 16, border: `1px solid ${c.line}`, boxShadow: c.shadow, backgroundImage: "none" },
        },
      },
      MuiPaper: { styleOverrides: { root: { backgroundImage: "none" }, rounded: { borderRadius: 16 } } },
      MuiButton: {
        defaultProps: { disableElevation: true },
        styleOverrides: { root: { borderRadius: 12, boxShadow: "none" }, sizeLarge: { minHeight: 50, fontSize: 15.5 } },
      },
      MuiOutlinedInput: {
        styleOverrides: { root: { borderRadius: 12, background: c.paper }, notchedOutline: { borderColor: c.line } },
      },
      MuiChip: { styleOverrides: { root: { borderRadius: 8, fontWeight: 600 } } },
      MuiToggleButtonGroup: { styleOverrides: { root: { background: c.track, borderRadius: 12, padding: 3, gap: 3 } } },
      MuiToggleButton: {
        styleOverrides: {
          root: {
            border: "none !important",
            borderRadius: "10px !important",
            color: c.muted,
            fontWeight: 600,
            textTransform: "none",
            "&.Mui-selected": {
              background: c.thumb,
              color: c.ink,
              boxShadow: mode === "dark" ? "none" : "0 1px 3px rgba(16,24,40,.12)",
            },
            "&.Mui-selected:hover": { background: c.thumb },
          },
        },
      },
      MuiDialog: { styleOverrides: { paper: { borderRadius: 20 } } },
      MuiMenu: {
        styleOverrides: {
          paper: {
            borderRadius: 14,
            border: mode === "dark" ? `1px solid ${c.line}` : "none",
            boxShadow: "0 12px 32px rgba(16,24,40,.18)",
          },
        },
      },
      MuiAlert: { styleOverrides: { root: { borderRadius: 12 } } },
      MuiSkeleton: { styleOverrides: { rounded: { borderRadius: 16 } } },
      MuiBottomNavigation: { styleOverrides: { root: { background: "transparent" } } },
      MuiBottomNavigationAction: {
        styleOverrides: {
          root: {
            minWidth: 0,
            color: c.muted,
            gap: 2,
            paddingTop: 8,
            "& .MuiSvgIcon-root": {
              width: 56,
              height: 30,
              padding: "4px 16px",
              borderRadius: 15,
              transition: "background .2s",
            },
            "&.Mui-selected": { color: c.primary },
            "&.Mui-selected .MuiSvgIcon-root": { background: alpha(c.primary, mode === "dark" ? 0.2 : 0.12) },
          },
          label: { fontSize: 11.5, fontWeight: 600, "&.Mui-selected": { fontSize: 11.5 } },
        },
      },
    },
  });
}

type ThemeContextValue = {
  preference: ThemePreference;
  mode: PaletteMode;
  setPreference: (value: ThemePreference) => void;
};

const ThemePreferenceContext = createContext<ThemeContextValue | null>(null);

function readPreference(): ThemePreference {
  const saved = localStorage.getItem(STORAGE_KEY);
  return saved === "light" || saved === "dark" ? saved : "system";
}

export function AppTheme({ children }: PropsWithChildren) {
  const prefersDark = useMediaQuery("(prefers-color-scheme: dark)", { noSsr: true });
  const [preference, setPreferenceState] = useState<ThemePreference>(readPreference);
  const mode: PaletteMode = preference === "system" ? (prefersDark ? "dark" : "light") : preference;
  const theme = useMemo(() => createAppTheme(mode), [mode]);

  useEffect(() => {
    const root = document.documentElement;
    root.style.colorScheme = mode;
    root.style.setProperty("--mydoc-bg", tokens[mode].bg);
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", tokens[mode].paper);
  }, [mode]);

  const value = useMemo<ThemeContextValue>(
    () => ({
      preference,
      mode,
      setPreference: (next) => {
        if (next === "system") localStorage.removeItem(STORAGE_KEY);
        else localStorage.setItem(STORAGE_KEY, next);
        setPreferenceState(next);
      },
    }),
    [preference, mode],
  );

  return (
    <ThemePreferenceContext.Provider value={value}>
      <ThemeProvider theme={theme}>
        <CssBaseline enableColorScheme />
        {children}
      </ThemeProvider>
    </ThemePreferenceContext.Provider>
  );
}

export function useThemePreference() {
  const value = useContext(ThemePreferenceContext);
  if (!value) throw new Error("useThemePreference outside AppTheme");
  return value;
}
