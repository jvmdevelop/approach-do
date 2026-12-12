import type { ReactNode } from "react";
import { Box, alpha, type Theme } from "@mui/material";

const STICKY = {
  position: "sticky",
  bottom: 0,
  zIndex: 2,
  mx: -2,
  mt: 2,
  px: 2,
  pt: 3,
  pb: "calc(12px + env(safe-area-inset-bottom))",
  background: (theme: Theme) =>
    `linear-gradient(${alpha(theme.palette.background.default, 0)}, ${theme.palette.background.default} 24px)`,
};

export function ActionBar({ sticky, children }: { sticky: boolean; children: ReactNode }) {
  return <Box sx={sticky ? STICKY : { mt: 2.5 }}>{children}</Box>;
}
