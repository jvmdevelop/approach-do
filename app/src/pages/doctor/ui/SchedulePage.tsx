import { useEffect, useState } from "react";
import { Alert, Box, Card, CardActionArea, Stack, Typography, alpha, useTheme } from "@mui/material";
import SyncAltRoundedIcon from "@mui/icons-material/SyncAltRounded";
import { useTranslation } from "react-i18next";
import { api } from "../../../shared/api/gateway";
import type { BusyElsewhere, JournalRecord } from "../../../shared/api/types";
import { absoluteTime, almatyToday, formatTime, isoDay } from "../../../shared/lib/format";
import { durationLabel } from "../../../shared/lib/calendar";
import { useResource } from "../../../shared/lib/useResource";
import { EmptyState, ErrorState, LoadingList } from "../../../shared/ui/states";
import { useActiveSession } from "../../../entities/session/model/session";
import { usePatient, useServiceNames } from "../../../entities/clinic/model/directory";
import { VisitStatus } from "../../../entities/visit/ui/VisitCard";
import { DateNavigator } from "../../../widgets/date-navigator/DateNavigator";

const MIN_GAP = 15 * 60;

type Item =
  | { kind: "visit"; from: number; to: number; record: JournalRecord }
  | { kind: "elsewhere"; from: number; to: number; clinic: string }
  | { kind: "free"; from: number; to: number }
  | { kind: "now"; from: number };

function buildTimeline(
  day: number,
  records: JournalRecord[],
  elsewhere: BusyElsewhere[],
  shifts: { from: number; to: number }[],
  now: number | null,
): Item[] {
  const visits: Exclude<Item, { kind: "now" }>[] = [
    ...records.map((record) => ({
      kind: "visit" as const,
      record,
      from: absoluteTime(record.day, record.timefrom),
      to: absoluteTime(record.day, record.timeto),
    })),
    ...elsewhere.map((busy) => ({
      kind: "elsewhere" as const,
      clinic: busy.clinic,
      from: absoluteTime(day, busy.timefrom),
      to: absoluteTime(day, busy.timeto),
    })),
  ].sort((a, b) => a.from - b.from);
  const items: Item[] = [];
  const addFree = (from: number, to: number) => {
    for (const shift of shifts) {
      const start = Math.max(from, shift.from);
      const finish = Math.min(to, shift.to);
      if (finish - start >= MIN_GAP) items.push({ kind: "free", from: start, to: finish });
    }
  };
  let cursor = -Infinity;
  for (const visit of visits) {
    addFree(cursor, visit.from);
    items.push(visit);
    cursor = Math.max(cursor, visit.to);
  }
  addFree(cursor, Infinity);
  const start = shifts[0]?.from ?? visits[0]?.from;
  const end = shifts[shifts.length - 1]?.to ?? visits[visits.length - 1]?.to;
  if (now !== null && start !== undefined && end !== undefined && now >= start && now <= end) {
    const index = items.findIndex((item) => item.from > now);
    items.splice(index === -1 ? items.length : index, 0, { kind: "now", from: now });
  }
  return items;
}

function useNow() {
  const [now, setNow] = useState(() => Date.now() / 1000);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now() / 1000), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

export function SchedulePage({
  day,
  onDayChange,
  onOpenPatient,
}: {
  day: number;
  onDayChange: (day: number) => void;
  onOpenPatient: (patientId: number) => void;
}) {
  const { t, i18n } = useTranslation();
  const { session } = useActiveSession();
  const clinic = session.clinic.id;
  const now = useNow();
  const schedule = useResource(`${clinic}:schedule:${session.personId}:${day}`, () => api.schedule(isoDay(day)));
  const journal = { ...schedule, data: schedule.data?.records };

  const records = (schedule.data?.records ?? []).filter((r) => r.rec_status === 1);
  const shifts = (schedule.data?.worktime ?? [])
    .filter((w) => isoDay(w.day) === isoDay(day))
    .map((w) => ({ from: absoluteTime(day, w.time_from), to: absoluteTime(day, w.time_to) }))
    .sort((a, b) => a.from - b.from);
  const hours = shifts.length ? { from: shifts[0].from, to: shifts[shifts.length - 1].to } : null;
  const elsewhere = schedule.data?.elsewhere ?? [];
  const linked = schedule.data?.linked ?? [];
  const timeline = buildTimeline(day, records, elsewhere, shifts, day === almatyToday() ? now : null);
  const freeSeconds = timeline.reduce((sum, item) => sum + (item.kind === "free" ? item.to - item.from : 0), 0);

  return (
    <>
      <DateNavigator day={day} onChange={onDayChange} />

      <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1.4fr 1fr", gap: 1, mt: 2.5 }}>
        <Stat label={t("doctor.statPatients")} value={journal.data ? String(records.length) : "-"} />
        <Stat
          label={t("doctor.statHours")}
          value={
            hours
              ? `${formatTime(hours.from, i18n.language)}-${formatTime(hours.to, i18n.language)}`
              : schedule.data
                ? t("doctor.dayOff")
                : "-"
          }
          small
        />
        <Stat
          label={t("doctor.statFree")}
          value={hours && journal.data ? durationLabel(freeSeconds, i18n.language) : "-"}
        />
      </Box>

      {linked.length > 0 && (
        <Alert severity="info" icon={<SyncAltRoundedIcon fontSize="small" />} sx={{ mt: 1.5, borderRadius: 3 }}>
          {t("doctor.linked", {
            clinics: linked.join(", "),
            minutes: Math.round((schedule.data?.travel ?? 1800) / 60),
          })}
        </Alert>
      )}

      <Box sx={{ mt: 2.5 }}>
        {journal.error && !journal.data ? (
          <ErrorState error={journal.error} onRetry={journal.reload} />
        ) : !journal.data ? (
          <LoadingList rows={3} height={72} />
        ) : records.length === 0 && elsewhere.length === 0 && !hours ? (
          <EmptyState text={t("doctor.noAppointments")} />
        ) : (
          <Stack spacing={1}>
            {timeline.map((item) => (
              <TimelineRow key={`${item.kind}-${item.from}`} item={item} onOpen={onOpenPatient} />
            ))}
          </Stack>
        )}
      </Box>
    </>
  );
}

function Stat({ label, value, small = false }: { label: string; value: string; small?: boolean }) {
  return (
    <Card sx={{ p: 1.5, minWidth: 0 }}>
      <Typography variant="caption" color="text.secondary" noWrap sx={{ display: "block" }}>
        {label}
      </Typography>
      <Typography noWrap sx={{ fontWeight: 700, fontSize: small ? 14.5 : 17, mt: 0.4, letterSpacing: "-.01em" }}>
        {value}
      </Typography>
    </Card>
  );
}

function TimeLabel({ from, to }: { from: number; to?: number }) {
  const { i18n } = useTranslation();
  return (
    <Box sx={{ width: 46, flex: "none", textAlign: "right", pt: 1.25 }}>
      <Typography sx={{ fontSize: 13.5, fontWeight: 700, lineHeight: 1.2 }}>
        {formatTime(from, i18n.language)}
      </Typography>
      {to !== undefined && (
        <Typography sx={{ fontSize: 11.5, color: "text.secondary" }}>{formatTime(to, i18n.language)}</Typography>
      )}
    </Box>
  );
}

function TimelineRow({ item, onOpen }: { item: Item; onOpen: (patientId: number) => void }) {
  const { t, i18n } = useTranslation();
  const theme = useTheme();

  if (item.kind === "now") {
    return (
      <Stack direction="row" sx={{ alignItems: "center", gap: 1.5, py: 0.25 }} aria-label={t("doctor.now")}>
        <Typography sx={{ width: 46, textAlign: "right", fontSize: 11.5, fontWeight: 700, color: "error.main" }}>
          {formatTime(item.from, i18n.language)}
        </Typography>
        <Box
          sx={{
            flex: 1,
            height: 2,
            bgcolor: "error.main",
            borderRadius: 1,
            position: "relative",
            "&::before": {
              content: '""',
              position: "absolute",
              left: -4,
              top: -3.5,
              width: 9,
              height: 9,
              borderRadius: "50%",
              bgcolor: "error.main",
            },
          }}
        />
      </Stack>
    );
  }

  if (item.kind === "free") {
    return (
      <Stack direction="row" sx={{ gap: 1.5 }}>
        <TimeLabel from={item.from} />
        <Box
          sx={{
            flex: 1,
            minWidth: 0,
            border: "1.5px dashed",
            borderColor: "divider",
            borderRadius: 3,
            px: 1.75,
            py: 1.25,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 1,
          }}
        >
          <Typography sx={{ fontSize: 13.5, fontWeight: 600, color: "text.secondary" }}>{t("doctor.free")}</Typography>
          <Typography noWrap sx={{ fontSize: 13, color: "text.secondary" }}>
            {t("doctor.until", { time: formatTime(item.to, i18n.language) })} ·{" "}
            {durationLabel(item.to - item.from, i18n.language)}
          </Typography>
        </Box>
      </Stack>
    );
  }

  if (item.kind === "elsewhere") {
    return (
      <Stack direction="row" sx={{ gap: 1.5 }}>
        <TimeLabel from={item.from} to={item.to} />
        <Box
          sx={{
            flex: 1,
            minWidth: 0,
            borderRadius: 3,
            px: 1.75,
            py: 1.25,
            bgcolor: alpha(theme.palette.text.primary, 0.05),
            backgroundImage: `repeating-linear-gradient(135deg, transparent 0 8px, ${alpha(theme.palette.text.primary, 0.04)} 8px 16px)`,
          }}
        >
          <Typography sx={{ fontWeight: 650, fontSize: 14.5, lineHeight: 1.3 }}>{item.clinic}</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>
            {t("doctor.elsewhere")}
          </Typography>
        </Box>
      </Stack>
    );
  }

  const accent =
    item.record.status === 2
      ? theme.palette.success.main
      : item.record.status === 3
        ? theme.palette.error.main
        : theme.palette.primary.main;
  return (
    <Stack direction="row" sx={{ gap: 1.5 }}>
      <TimeLabel from={item.from} to={item.to} />
      <Card
        sx={{
          flex: 1,
          minWidth: 0,
          position: "relative",
          overflow: "hidden",
          "&::before": {
            content: '""',
            position: "absolute",
            left: 0,
            top: 0,
            bottom: 0,
            width: 4,
            bgcolor: accent,
            zIndex: 1,
          },
        }}
      >
        <CardActionArea
          onClick={() => onOpen(item.record.patient_id)}
          sx={{ pl: 2, pr: 1.75, py: 1.25, bgcolor: alpha(accent, 0.05) }}
        >
          <AppointmentContent record={item.record} />
        </CardActionArea>
      </Card>
    </Stack>
  );
}

function AppointmentContent({ record }: { record: JournalRecord }) {
  const { t } = useTranslation();
  const { session } = useActiveSession();
  const patient = usePatient(session.clinic.id, record.patient_id);
  const services = useServiceNames(session.clinic.id, record.branch_id);
  const serviceText = record.details
    .map((d) => services.get(d.service_id))
    .filter(Boolean)
    .join(", ");
  return (
    <>
      <Stack direction="row" sx={{ alignItems: "flex-start", justifyContent: "space-between", gap: 1 }}>
        <Typography sx={{ fontWeight: 650, fontSize: 15, lineHeight: 1.3 }}>
          {patient.data?.fio ?? t("doctor.loadingPatient", { id: record.patient_id })}
        </Typography>
        <VisitStatus record={record} />
      </Stack>
      {serviceText && (
        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>
          {serviceText}
        </Typography>
      )}
    </>
  );
}
