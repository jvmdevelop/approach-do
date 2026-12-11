import { useState } from "react";
import { Box, IconButton, Typography } from "@mui/material";
import SettingsOutlinedIcon from "@mui/icons-material/SettingsOutlined";
import { useTranslation } from "react-i18next";
import { SettingsSheet } from "../../settings/ui/SettingsSheet";

export function AuthHeader() {
  const { t } = useTranslation();
  const [settingsOpen, setSettingsOpen] = useState(false);
  return (
    <>
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 2 }}>
        <Typography component="h1" variant="h5" sx={{ fontWeight: 650, letterSpacing: "-.035em" }}>
          {t("auth.title")}
        </Typography>
        <IconButton edge="end" onClick={() => setSettingsOpen(true)} aria-label={t("settings.open")}>
          <SettingsOutlinedIcon />
        </IconButton>
      </Box>
      <SettingsSheet open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </>
  );
}
