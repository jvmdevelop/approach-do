import { useEffect, useState } from "react";
import { Box, Button, Drawer, Stack, Typography } from "@mui/material";
import { useTranslation } from "react-i18next";
import { isWeakPin, PIN_LENGTH, setBiometric, setPin } from "../../../shared/lib/appLock";
import { biometricCheck } from "../../../shared/lib/vault";
import { biometricLabelKey, useBiometric } from "../model/useBiometric";
import { PinPad } from "./PinPad";

type Step = "create" | "repeat" | "biometric";

export function PinSetupSheet({ open, onClose, offer }: { open: boolean; onClose: () => void; offer?: boolean }) {
  const { t } = useTranslation();
  const kind = useBiometric();
  const [step, setStep] = useState<Step>("create");
  const [first, setFirst] = useState("");
  const [value, setValue] = useState("");
  const [error, setError] = useState<"mismatch" | "weak" | null>(null);
  const [shake, setShake] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setStep("create");
    setFirst("");
    setValue("");
    setError(null);
  }, [open]);

  async function change(next: string) {
    setValue(next);
    setError(null);
    if (next.length < PIN_LENGTH) return;
    if (step === "create" && isWeakPin(next)) {
      setValue("");
      setError("weak");
      setShake((count) => count + 1);
      return;
    }
    if (step === "create") {
      setFirst(next);
      setValue("");
      setStep("repeat");
      return;
    }
    if (next !== first) {
      setValue("");
      setFirst("");
      setError("mismatch");
      setShake((count) => count + 1);
      setStep("create");
      return;
    }
    setBusy(true);
    try {
      await setPin(next);
      if (kind) setStep("biometric");
      else onClose();
    } catch {
      setValue("");
      setStep("create");
    } finally {
      setBusy(false);
    }
  }

  async function enableBiometric() {
    setBusy(true);
    const ok = await biometricCheck(t("lock.reason"), t("lock.notNow"));
    setBusy(false);
    if (ok) setBiometric(true);
    onClose();
  }

  return (
    <Drawer
      anchor="bottom"
      open={open}
      onClose={busy ? undefined : onClose}
      slotProps={{
        paper: {
          sx: {
            borderRadius: "20px 20px 0 0",
            maxWidth: 560,
            mx: "auto",
            pb: "calc(20px + env(safe-area-inset-bottom))",
          },
        },
      }}
    >
      <Box sx={{ width: 40, height: 4, borderRadius: 2, bgcolor: "divider", mx: "auto", mt: 1.25, mb: 2.5 }} />
      {step === "biometric" && kind ? (
        <Stack sx={{ px: 2.5, gap: 1.5, alignItems: "stretch" }}>
          <Typography variant="h6" component="h2">
            {t("lock.bioOffer", { method: t(biometricLabelKey(kind)) })}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {t("lock.aboutBiometric")}
          </Typography>
          <Button variant="contained" size="large" disabled={busy} onClick={() => void enableBiometric()}>
            {t("lock.enable")}
          </Button>
          <Button variant="text" disabled={busy} onClick={onClose}>
            {t("lock.notNow")}
          </Button>
        </Stack>
      ) : (
        <PinPad
          title={t(step === "create" ? "lock.create" : "lock.repeat")}
          message={error ? t(`lock.${error}`) : undefined}
          error={Boolean(error)}
          shake={shake}
          value={value}
          onChange={(next) => void change(next)}
          disabled={busy}
        />
      )}
      {offer && step !== "biometric" && (
        <Stack sx={{ px: 2.5, mt: 1, gap: 0.5 }}>
          <Typography variant="body2" color="text.secondary" sx={{ textAlign: "center" }}>
            {t("lock.offerHint")}
          </Typography>
          <Button variant="text" disabled={busy} onClick={onClose}>
            {t("lock.notNow")}
          </Button>
        </Stack>
      )}
    </Drawer>
  );
}
