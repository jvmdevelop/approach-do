import { Box, Button, CircularProgress, Skeleton, Stack, Typography } from "@mui/material";
import ErrorOutlineRoundedIcon from "@mui/icons-material/ErrorOutlineRounded";
import InboxOutlinedIcon from "@mui/icons-material/InboxOutlined";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ApiFailure } from "../api/types";
import i18n from "../i18n/config";

export function errorText(error: unknown) {
  if (error instanceof ApiFailure) {
    const message = i18n.t(`errors.${error.code}`, { defaultValue: i18n.t("errors.generic") });
    return error.details && i18n.language === "ru" ? `${message}: ${error.details}` : message;
  }
  return i18n.t("errors.generic");
}

export function LoadingList({ rows = 3, height = 76 }: { rows?: number; height?: number }) {
  return (
    <Stack spacing={1.5}>
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} variant="rounded" height={height} sx={{ borderRadius: 3 }} />
      ))}
    </Stack>
  );
}

export function Spinner() {
  return (
    <Box sx={{ display: "grid", placeItems: "center", py: 6 }}>
      <CircularProgress size={28} />
    </Box>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const { t } = useTranslation();
  return (
    <Stack spacing={1.5} sx={{ alignItems: "center", py: 5, px: 2, textAlign: "center" }}>
      <ErrorOutlineRoundedIcon color="error" />
      <Typography sx={{ fontWeight: 600 }}>{t("common.loadError")}</Typography>
      <Typography variant="body2" color="text.secondary">
        {errorText(error)}
      </Typography>
      {onRetry && (
        <Button onClick={onRetry} variant="outlined" size="small">
          {t("common.retry")}
        </Button>
      )}
    </Stack>
  );
}

export function EmptyState({ text, action }: { text: string; action?: ReactNode }) {
  return (
    <Stack spacing={1.5} sx={{ alignItems: "center", py: 6, px: 2, textAlign: "center", color: "text.secondary" }}>
      <InboxOutlinedIcon sx={{ fontSize: 36, opacity: 0.6 }} />
      <Typography variant="body2">{text}</Typography>
      {action}
    </Stack>
  );
}

export function SectionTitle({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <Stack direction="row" sx={{ alignItems: "baseline", justifyContent: "space-between", mt: 3, mb: 1.25 }}>
      <Typography component="h2" sx={{ fontSize: 15, fontWeight: 700, letterSpacing: "-.01em" }}>
        {children}
      </Typography>
      {aside}
    </Stack>
  );
}
