import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Box, Button, ButtonBase, Stack } from "@mui/material";
import FaceOutlinedIcon from "@mui/icons-material/FaceOutlined";
import FingerprintIcon from "@mui/icons-material/Fingerprint";
import { useTranslation } from "react-i18next";
import { BrandMark } from "../../../shared/ui/brand/BrandLogo";
import { attemptsLeft, checkPin, passedBiometric, PIN_LENGTH, useLockSettings } from "../../../shared/lib/appLock";
import { biometricCheck } from "../../../shared/lib/vault";
import { useSession } from "../../../entities/session/model/session";
import { biometricLabelKey, useBiometric } from "../model/useBiometric";
import { PinPad } from "./PinPad";

const RELOCK_AFTER_MS = 2 * 60_000;

export function AppLock({ children }: { children: ReactNode }) {
  const { session, signOut } = useSession();
  const settings = useLockSettings();
  const active = Boolean(session && settings);
  const [locked, setLocked] = useState(active);

  useEffect(() => {
    if (!active) return;
    let hiddenAt = 0;
    function onVisibility() {
      if (document.hidden) hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt > RELOCK_AFTER_MS) setLocked(true);
    }
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [active]);

  return (
    <>
      {children}
      {active && locked && (
        <LockScreen
          biometric={settings?.biometric ?? false}
          onUnlock={() => setLocked(false)}
          onSignOut={() => {
            setLocked(false);
            signOut();
          }}
        />
      )}
    </>
  );
}

type LockScreenProps = { biometric: boolean; onUnlock: () => void; onSignOut: () => void };

function LockScreen({ biometric, onUnlock, onSignOut }: LockScreenProps) {
  const { t } = useTranslation();
  const kind = useBiometric();
  const [value, setValue] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  const [shake, setShake] = useState(0);
  const [busy, setBusy] = useState(false);
  const asked = useRef(false);

  const tryBiometric = useCallback(async () => {
    if (!kind) return;
    setBusy(true);
    const ok = await biometricCheck(t("lock.reason"), t("lock.usePin"));
    setBusy(false);
    if (ok) {
      passedBiometric();
      onUnlock();
    }
  }, [kind, onUnlock, t]);

  useEffect(() => {
    if (biometric && kind && !asked.current) {
      asked.current = true;
      void tryBiometric();
    }
  }, [biometric, kind, tryBiometric]);

  async function change(next: string) {
    setValue(next);
    setError(false);
    if (next.length < PIN_LENGTH) return;
    setBusy(true);
    const result = await checkPin(next).catch(() => "wrong" as const);
    setBusy(false);
    if (result === "ok") {
      onUnlock();
      return;
    }
    if (result === "blocked") {
      onSignOut();
      return;
    }
    setValue("");
    setError(true);
    setShake((count) => count + 1);
    setMessage(t("lock.wrong", { count: attemptsLeft() }));
  }

  const BiometricIcon = kind === "face" ? FaceOutlinedIcon : FingerprintIcon;

  return (
    <Box
      role="dialog"
      aria-modal
      sx={{
        position: "fixed",
        inset: 0,
        zIndex: (theme) => theme.zIndex.modal + 10,
        bgcolor: "background.default",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        overflowY: "auto",
        pt: "calc(24px + env(safe-area-inset-top))",
        pb: "calc(16px + env(safe-area-inset-bottom))",
        px: 2,
      }}
    >
      <Stack sx={{ alignItems: "center", gap: 3, my: "auto" }}>
        <BrandMark size={52} title="" />
        <PinPad
          title={t("lock.title")}
          message={message}
          error={error}
          shake={shake}
          value={value}
          onChange={(next) => void change(next)}
          disabled={busy}
          corner={
            biometric && kind ? (
              <ButtonBase
                onClick={() => void tryBiometric()}
                disabled={busy}
                aria-label={t(biometricLabelKey(kind))}
                sx={{ width: 72, height: 72, borderRadius: "50%", color: "primary.main" }}
              >
                <BiometricIcon sx={{ fontSize: 34 }} />
              </ButtonBase>
            ) : null
          }
        />
        <Button variant="text" onClick={onSignOut}>
          {t("lock.forgot")}
        </Button>
      </Stack>
    </Box>
  );
}
