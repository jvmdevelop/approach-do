import { useState } from "react";
import { Alert, Box, Button, Card, Dialog, IconButton, Stack, Typography } from "@mui/material";
import ArrowBackRoundedIcon from "@mui/icons-material/ArrowBackRounded";
import { useTranslation } from "react-i18next";
import { api } from "../../../shared/api/gateway";
import type { ClinicId, JournalRecord, Slot } from "../../../shared/api/types";
import { absoluteTime, formatDate, formatIsoDate, formatTime } from "../../../shared/lib/format";
import { invalidate, useResource } from "../../../shared/lib/useResource";
import { errorText } from "../../../shared/ui/states";
import { useBackGesture } from "../../booking/model/useBackGesture";
import { ActionBar } from "../../booking/ui/ActionBar";
import { TimeStep } from "../../booking/ui/TimeStep";

type MoveVisitProps = {
  clinic: ClinicId;
  record: JournalRecord;
  title: string;
  doctor: string;
  onClose: () => void;
  onMoved: () => void;
};

export function MoveVisit({ clinic, record, title, doctor, onClose, onMoved }: MoveVisitProps) {
  const { t, i18n } = useTranslation();
  const [date, setDate] = useState<string | null>(null);
  const [picked, setPicked] = useState<{ date: string; slot: Slot } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const services = record.details.filter((d) => d.detail_status === 1).map((d) => d.service_id);
  const slotsKey = `${clinic}:booking:slots:${record.branch_id}:${services.join(",")}:${record.master_id}`;
  const availability = useResource(`${slotsKey}:${date ?? "first"}`, () =>
    api.availability(clinic, record.branch_id, services, record.master_id, date ?? undefined),
  );
  const from = absoluteTime(record.day, record.timefrom);

  function back() {
    if (saving) return;
    setError(null);
    if (picked) setPicked(null);
    else onClose();
  }

  useBackGesture(true, Boolean(picked) || saving, back);

  async function submit() {
    if (!picked) return;
    setSaving(true);
    setError(null);
    try {
      await api.move(record.id, picked.date, picked.slot.from_time.padStart(5, "0"));
      invalidate(`${clinic}:booking`);
      onMoved();
    } catch (failure) {
      setError(errorText(failure));
      invalidate(`${clinic}:booking:slots`);
      availability.reload();
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      fullScreen
      onClose={back}
      slotProps={{ paper: { sx: { borderRadius: 0, bgcolor: "background.default" } } }}
    >
      <Box
        sx={{
          width: "100%",
          maxWidth: 640,
          mx: "auto",
          px: 2,
          pt: "calc(8px + env(safe-area-inset-top))",
          pb: "calc(16px + env(safe-area-inset-bottom))",
        }}
      >
        <Stack direction="row" spacing={1} sx={{ alignItems: "center", minHeight: 48, mb: 1 }}>
          <IconButton onClick={back} disabled={saving} aria-label={t("common.back")} edge="start">
            <ArrowBackRoundedIcon />
          </IconButton>
          <Typography component="h1" sx={{ fontSize: 18, fontWeight: 700 }}>
            {t("visits.moveTitle")}
          </Typography>
        </Stack>
        <Card sx={{ p: 2, mb: 2 }}>
          <Typography sx={{ fontWeight: 600 }}>{title}</Typography>
          <Typography variant="body2" color="text.secondary">
            {doctor}
          </Typography>
          <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 1.5 }}>
            {t("visits.moveFrom")}
          </Typography>
          <Typography sx={picked ? { color: "text.secondary", textDecoration: "line-through" } : { fontWeight: 600 }}>
            {formatDate(from, i18n.language)}, {formatTime(from, i18n.language)}
          </Typography>
          {picked && (
            <>
              <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 1.5 }}>
                {t("visits.moveTo")}
              </Typography>
              <Typography sx={{ fontWeight: 700, fontSize: 18, color: "primary.main" }}>
                {formatIsoDate(picked.date, i18n.language, { day: "numeric", month: "long", weekday: "short" })},{" "}
                {picked.slot.from_time}
              </Typography>
            </>
          )}
        </Card>
        {error && (
          <Alert severity="error" sx={{ mb: 2 }}>
            {error}
          </Alert>
        )}
        {picked ? (
          <ActionBar sticky={false}>
            <Button fullWidth variant="contained" size="large" loading={saving} onClick={submit}>
              {t("visits.moveConfirm")}
            </Button>
            <Button fullWidth disabled={saving} onClick={back} sx={{ mt: 1 }}>
              {t("booking.otherTime")}
            </Button>
          </ActionBar>
        ) : (
          <TimeStep
            availability={availability}
            current={availability.data}
            date={date}
            slot={null}
            onDate={setDate}
            onSlot={(day, slot) => {
              if (!day) return;
              setError(null);
              setPicked({ date: day, slot });
            }}
          />
        )}
      </Box>
    </Dialog>
  );
}
