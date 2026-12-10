import { useState } from "react";
import { Box } from "@mui/material";
import { AuthForm } from "../../../features/auth/ui/AuthForm";
import { FirstVisitPage } from "../../first-visit/ui/FirstVisitPage";

export function HomePage() {
  const [firstVisit, setFirstVisit] = useState(false);
  if (firstVisit) return <FirstVisitPage onBack={() => setFirstVisit(false)} />;
  return (
    <Box
      component="main"
      sx={{
        minHeight: "100dvh",
        display: "grid",
        placeItems: { xs: "start stretch", sm: "center" },
        bgcolor: "background.default",
        px: { xs: 2.5, sm: 3 },
        py: { xs: 5, sm: 8 },
      }}
    >
      <Box sx={{ width: "min(100%, 400px)", mx: "auto" }}>
        <AuthForm onFirstVisit={() => setFirstVisit(true)} />
      </Box>
    </Box>
  );
}
