import {
  Box,
  Drawer,
  IconButton,
  List,
  ListItemButton,
  ListItemText,
  Stack,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from "@mui/material";
import CheckRoundedIcon from "@mui/icons-material/CheckRounded";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import DarkModeOutlinedIcon from "@mui/icons-material/DarkModeOutlined";
import LightModeOutlinedIcon from "@mui/icons-material/LightModeOutlined";
import SettingsBrightnessOutlinedIcon from "@mui/icons-material/SettingsBrightnessOutlined";
import { useTranslation } from "react-i18next";
import {
  getLanguagePreference,
  languageOptions,
  setLanguagePreference,
  systemLanguage,
  type LanguagePreference,
} from "../../../shared/i18n/config";
import { useThemePreference, type ThemePreference } from "../../../app/providers/AppTheme";
import { useSession } from "../../../entities/session/model/session";
import { LockSettings } from "../../app-lock/ui/LockSettings";
import { PrivacySheet } from "../../privacy/ui/PrivacySheet";
import ShieldOutlinedIcon from "@mui/icons-material/ShieldOutlined";
import ChevronRightRoundedIcon from "@mui/icons-material/ChevronRightRounded";
import { useEffect, useRef, useState } from "react";

export function SettingsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const theme = useThemePreference();
  const { session } = useSession();
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    window.history.pushState({ settings: true }, "");
    const onPop = () => closeRef.current();
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [open]);

  function close() {
    window.history.back();
  }
  const language = getLanguagePreference();
  const systemLabel = languageOptions.find((item) => item.code === systemLanguage())?.label;
  const languages: { value: LanguagePreference; label: string; hint?: string }[] = [
    { value: "system", label: t("settings.systemLanguage"), hint: systemLabel },
    ...languageOptions.map((item) => ({ value: item.code, label: item.label })),
  ];

  return (
    <Drawer
      anchor="bottom"
      open={open}
      onClose={close}
      slotProps={{
        paper: {
          sx: {
            borderRadius: "20px 20px 0 0",
            maxWidth: 560,
            mx: "auto",
            maxHeight: "calc(100dvh - 72px - env(safe-area-inset-top))",
            pb: "calc(16px + env(safe-area-inset-bottom))",
          },
        },
      }}
    >
      <Box sx={{ width: 40, height: 4, borderRadius: 2, bgcolor: "divider", mx: "auto", mt: 1.25 }} />
      <Box sx={{ px: 2.5, pt: 1.5 }}>
        <Stack direction="row" sx={{ alignItems: "center", justifyContent: "space-between" }}>
          <Typography variant="h6" component="h2">
            {t("settings.title")}
          </Typography>
          <IconButton edge="end" onClick={close} aria-label={t("common.close")}>
            <CloseRoundedIcon />
          </IconButton>
        </Stack>

        <Typography variant="overline" color="text.secondary" component="h3" sx={{ display: "block", mt: 2 }}>
          {t("settings.theme")}
        </Typography>
        <ToggleButtonGroup
          exclusive
          fullWidth
          value={theme.preference}
          onChange={(_, value: ThemePreference | null) => value && theme.setPreference(value)}
          sx={{ mt: 0.5 }}
        >
          <ToggleButton value="system">
            <Stack sx={{ alignItems: "center", gap: 0.25, py: 0.25 }}>
              <SettingsBrightnessOutlinedIcon fontSize="small" />
              <span>{t("settings.themeSystem")}</span>
            </Stack>
          </ToggleButton>
          <ToggleButton value="light">
            <Stack sx={{ alignItems: "center", gap: 0.25, py: 0.25 }}>
              <LightModeOutlinedIcon fontSize="small" />
              <span>{t("settings.themeLight")}</span>
            </Stack>
          </ToggleButton>
          <ToggleButton value="dark">
            <Stack sx={{ alignItems: "center", gap: 0.25, py: 0.25 }}>
              <DarkModeOutlinedIcon fontSize="small" />
              <span>{t("settings.themeDark")}</span>
            </Stack>
          </ToggleButton>
        </ToggleButtonGroup>

        <Typography variant="overline" color="text.secondary" component="h3" sx={{ display: "block", mt: 2.5 }}>
          {t("settings.language")}
        </Typography>
        <List disablePadding sx={{ mt: 0.25, mx: -1 }}>
          {languages.map((item) => {
            const selected = item.value === language;
            return (
              <ListItemButton
                key={item.value}
                selected={selected}
                onClick={() => setLanguagePreference(item.value)}
                sx={{ borderRadius: 3, py: 1 }}
              >
                <ListItemText
                  primary={item.label}
                  secondary={item.hint}
                  slotProps={{ primary: { sx: { fontWeight: selected ? 650 : 500 } } }}
                />
                {selected && <CheckRoundedIcon color="primary" fontSize="small" />}
              </ListItemButton>
            );
          })}
        </List>
        {session && <LockSettings />}
        <List disablePadding sx={{ mt: 2, mx: -1 }}>
          <ListItemButton onClick={() => setPrivacyOpen(true)} sx={{ borderRadius: 3, py: 1, gap: 1.5 }}>
            <ShieldOutlinedIcon color="primary" fontSize="small" />
            <ListItemText primary={t("privacy.title")} />
            <ChevronRightRoundedIcon color="action" fontSize="small" />
          </ListItemButton>
        </List>
      </Box>
      <PrivacySheet open={privacyOpen} onClose={() => setPrivacyOpen(false)} />
    </Drawer>
  );
}
