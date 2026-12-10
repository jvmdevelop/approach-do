import { useState } from "react";
import { Box, IconButton, Typography } from "@mui/material";
import SettingsOutlinedIcon from "@mui/icons-material/SettingsOutlined";
import { useTranslation } from "react-i18next";
import { BrandLockup } from "../../../shared/ui/brand/BrandLogo";
import { LanguageSelect } from "../../../shared/ui/LanguageSelect";
import { SettingsSheet } from "../../settings/ui/SettingsSheet";

export function AuthHeader() {
  const { t } = useTranslation();
  const [settingsOpen, setSettingsOpen] = useState(false);
  return (
    <>
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 2 }}>
        <Typography component="h1" aria-label="MyDoc" sx={{ m: 0, display: "flex" }}>
          <BrandLockup size={34} />
        </Typography>
        <Box sx={{ display: "flex", gap: 0.5, alignItems: "center" }}>
          <LanguageSelect />
          <IconButton onClick={() => setSettingsOpen(true)} aria-label={t("settings.open")}>
            <SettingsOutlinedIcon />
          </IconButton>
        </Box>
      </Box>
      <SettingsSheet open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </>
  );
}
