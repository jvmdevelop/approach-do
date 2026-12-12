import { useEffect, type ReactNode } from "react";
import { Box, ButtonBase, Stack, Typography } from "@mui/material";
import BackspaceOutlinedIcon from "@mui/icons-material/BackspaceOutlined";
import { useTranslation } from "react-i18next";
import { PIN_LENGTH } from "../../../shared/lib/appLock";

type PinPadProps = {
  title: string;
  message?: string;
  error?: boolean;
  shake?: number;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  corner?: ReactNode;
};

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];

const keySx = {
  width: 72,
  height: 72,
  borderRadius: "50%",
  fontSize: 28,
  fontWeight: 600,
  color: "text.primary",
  bgcolor: "action.hover",
  "&:active": { bgcolor: "action.selected" },
} as const;

export function PinPad({ title, message, error, shake, value, onChange, disabled, corner }: PinPadProps) {
  const { t } = useTranslation();

  function press(digit: string) {
    if (!disabled && value.length < PIN_LENGTH) onChange(value + digit);
  }

  function erase() {
    if (!disabled) onChange(value.slice(0, -1));
  }

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (/^\d$/.test(event.key)) press(event.key);
      else if (event.key === "Backspace") erase();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <Stack sx={{ alignItems: "center", gap: 2.5 }}>
      <Typography variant="h6" component="h2" sx={{ textAlign: "center" }}>
        {title}
      </Typography>
      <Stack
        key={shake}
        direction="row"
        aria-label={`${value.length} / ${PIN_LENGTH}`}
        sx={{
          gap: 2,
          "@keyframes pin-shake": {
            "0%, 100%": { transform: "translateX(0)" },
            "20%, 60%": { transform: "translateX(-8px)" },
            "40%, 80%": { transform: "translateX(8px)" },
          },
          animation: error ? "pin-shake 360ms ease-in-out" : "none",
        }}
      >
        {Array.from({ length: PIN_LENGTH }, (_, i) => (
          <Box
            key={i}
            sx={{
              width: 14,
              height: 14,
              borderRadius: "50%",
              border: 2,
              borderColor: error ? "error.main" : i < value.length ? "primary.main" : "divider",
              bgcolor: error ? "error.main" : i < value.length ? "primary.main" : "transparent",
              transition: "background-color .12s, border-color .12s",
            }}
          />
        ))}
      </Stack>
      <Typography
        variant="body2"
        color={error ? "error" : "text.secondary"}
        sx={{ minHeight: 20, textAlign: "center", px: 2 }}
      >
        {message}
      </Typography>
      <Box sx={{ display: "grid", gridTemplateColumns: "repeat(3, 72px)", gap: 2.25, justifyContent: "center" }}>
        {KEYS.map((digit) => (
          <ButtonBase key={digit} onClick={() => press(digit)} disabled={disabled} sx={keySx}>
            {digit}
          </ButtonBase>
        ))}
        <Box sx={{ width: 72, height: 72, display: "grid", placeItems: "center" }}>{corner}</Box>
        <ButtonBase onClick={() => press("0")} disabled={disabled} sx={keySx}>
          0
        </ButtonBase>
        <ButtonBase
          onClick={erase}
          disabled={disabled || value.length === 0}
          aria-label={t("lock.erase")}
          sx={{ ...keySx, bgcolor: "transparent", fontSize: 24, "&.Mui-disabled": { opacity: 0.35 } }}
        >
          <BackspaceOutlinedIcon />
        </ButtonBase>
      </Box>
    </Stack>
  );
}
