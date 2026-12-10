import type { ReactNode } from "react";
import { Box } from "@mui/material";

const STICKY = {
  position: "sticky",
  bottom: 0,
  zIndex: 2,
  mx: -2,
  mt: 2,
  px: 2,
  pt: 1.5,
  pb: "calc(12px + env(safe-area-inset-bottom))",
  bgcolor: "background.default",
  borderTop: 1,
  borderColor: "divider",
};

export function ActionBar({ sticky, children }: { sticky: boolean; children: ReactNode }) {
  return <Box sx={sticky ? STICKY : { mt: 2.5 }}>{children}</Box>;
}
