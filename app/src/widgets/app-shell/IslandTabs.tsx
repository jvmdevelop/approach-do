import type { ReactNode } from "react";
import { Box, ButtonBase, Typography, alpha } from "@mui/material";

const PADDING = 6;
const MOVE = "320ms cubic-bezier(.3, 1.25, .5, 1)";

type IslandTabsProps<K extends string> = {
  tabs: { key: K; label: string; icon: ReactNode }[];
  active: K;
  onChange: (key: K) => void;
};

export function IslandTabs<K extends string>({ tabs, active, onChange }: IslandTabsProps<K>) {
  const index = Math.max(
    tabs.findIndex((tab) => tab.key === active),
    0,
  );

  return (
    <>
      <Box
        aria-hidden
        sx={{
          position: "fixed",
          left: 0,
          right: 0,
          bottom: 0,
          height: "calc(56px + env(safe-area-inset-bottom))",
          pointerEvents: "none",
          background: (theme) =>
            `linear-gradient(${alpha(theme.palette.background.default, 0)}, ${theme.palette.background.default} 75%)`,
          zIndex: 9,
        }}
      />
      <Box
        component="nav"
        sx={{
          position: "fixed",
          left: 16,
          right: 16,
          bottom: "calc(12px + env(safe-area-inset-bottom))",
          maxWidth: tabs.length * 120,
          mx: "auto",
          p: `${PADDING}px`,
          display: "flex",
          bgcolor: "background.paper",
          border: 1,
          borderColor: "divider",
          borderRadius: "34px",
          boxShadow: (theme) =>
            theme.palette.mode === "dark" ? "0 8px 28px rgba(0,0,0,.5)" : "0 8px 28px rgba(16,24,40,.16)",
          zIndex: 10,
        }}
      >
        <Box
          aria-hidden
          sx={{
            position: "absolute",
            top: PADDING,
            bottom: PADDING,
            left: PADDING,
            width: `calc((100% - ${PADDING * 2}px) / ${tabs.length})`,
            borderRadius: "28px",
            bgcolor: (theme) => alpha(theme.palette.primary.main, theme.palette.mode === "dark" ? 0.2 : 0.12),
            transform: `translateX(${index * 100}%)`,
            transition: `transform ${MOVE}`,
          }}
        />
        {tabs.map((tab, i) => (
          <ButtonBase
            key={tab.key}
            onClick={() => onChange(tab.key)}
            aria-current={i === index ? "page" : undefined}
            sx={{
              position: "relative",
              flex: "1 1 0",
              minWidth: 0,
              height: 56,
              flexDirection: "column",
              gap: 0.25,
              borderRadius: "28px",
              color: i === index ? "primary.main" : "text.secondary",
              transition: "color .2s",
              "&.Mui-focusVisible": { outline: "2px solid", outlineColor: "primary.main", outlineOffset: -2 },
            }}
          >
            {tab.icon}
            <Typography noWrap component="span" sx={{ fontSize: 11.5, fontWeight: 600, maxWidth: "100%" }}>
              {tab.label}
            </Typography>
          </ButtonBase>
        ))}
      </Box>
    </>
  );
}
