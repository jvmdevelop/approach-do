import { useState } from "react";
import { Box, List, ListItem, ListItemButton, ListItemText, Switch, Typography } from "@mui/material";
import { useTranslation } from "react-i18next";
import { clearLock, setBiometric, useLockSettings } from "../../../shared/lib/appLock";
import { biometricCheck, vaultPlace } from "../../../shared/lib/vault";
import { biometricLabelKey, useBiometric } from "../model/useBiometric";
import { PinSetupSheet } from "./PinSetupSheet";

const ABOUT = { keychain: "lock.aboutKeychain", keystore: "lock.aboutKeystore", browser: "lock.aboutBrowser" } as const;

export function LockSettings() {
  const { t } = useTranslation();
  const settings = useLockSettings();
  const kind = useBiometric();
  const [setupOpen, setSetupOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  async function toggleBiometric(next: boolean) {
    if (!next) {
      setBiometric(false);
      return;
    }
    setBusy(true);
    const ok = await biometricCheck(t("lock.reason"), t("lock.notNow"));
    setBusy(false);
    if (ok) setBiometric(true);
  }

  return (
    <>
      <Typography variant="overline" color="text.secondary" component="h3" sx={{ display: "block", mt: 2.5 }}>
        {t("lock.section")}
      </Typography>
      <List disablePadding sx={{ mt: 0.25, mx: -1 }}>
        <ListItem
          disablePadding
          secondaryAction={
            <Switch
              edge="end"
              checked={Boolean(settings)}
              onChange={(_, next) => (next ? setSetupOpen(true) : void clearLock())}
              slotProps={{ input: { "aria-label": t("lock.setting") } }}
            />
          }
        >
          <ListItemButton onClick={() => setSetupOpen(true)} sx={{ borderRadius: 3, py: 1 }}>
            <ListItemText
              primary={t("lock.setting")}
              secondary={settings ? t("lock.change") : t("lock.settingHint")}
              slotProps={{ primary: { sx: { fontWeight: 500 } } }}
            />
          </ListItemButton>
        </ListItem>
        {settings && kind && (
          <ListItem
            secondaryAction={
              <Switch
                edge="end"
                disabled={busy}
                checked={settings.biometric}
                onChange={(_, next) => void toggleBiometric(next)}
                slotProps={{ input: { "aria-label": t(biometricLabelKey(kind)) } }}
              />
            }
            sx={{ px: 1, py: 1 }}
          >
            <ListItemText primary={t("lock.bioSwitch", { method: t(biometricLabelKey(kind)) })} />
          </ListItem>
        )}
      </List>
      <Box sx={{ mt: 0.5 }}>
        <Typography variant="body2" color="text.secondary">
          {t(ABOUT[vaultPlace])}
          {kind ? ` ${t("lock.aboutBiometric")}` : ""}
        </Typography>
      </Box>
      <PinSetupSheet open={setupOpen} onClose={() => setSetupOpen(false)} />
    </>
  );
}
