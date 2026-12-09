import { useMemo } from "react";
import { Box, ButtonBase, Stack, Typography } from "@mui/material";
import { useTranslation } from "react-i18next";
import { myDoc } from "../../../shared/api/mydoc";
import { addDays, almatyToday, formatTime, isoDay } from "../../../shared/lib/format";
import { useResource } from "../../../shared/lib/useResource";
import { EmptyState, ErrorState, LoadingList, SectionTitle } from "../../../shared/ui/states";
import { useActiveSession } from "../../../entities/session/model/session";
import { usePatient, useServiceNames } from "../../../entities/clinic/model/directory";
import { VisitCard } from "../../../entities/visit/ui/VisitCard";
import type { JournalRecord } from "../../../shared/api/types";

function weekdayShort(ts: number, language: string) {
  const locale = language === "kz" ? "kk-KZ" : language === "en" ? "en-GB" : "ru-RU";
  return new Intl.DateTimeFormat(locale, { timeZone: "Asia/Almaty", weekday: "short" }).format(ts * 1000);
}

function dayNumber(ts: number) {
  return new Intl.DateTimeFormat("ru-RU", { timeZone: "Asia/Almaty", day: "numeric" }).format(ts * 1000);
}

export function SchedulePage({ day, onDayChange, onOpenPatient }: { day: number; onDayChange: (day: number) => void; onOpenPatient: (patientId: number) => void }) {
  const { t, i18n } = useTranslation();
  const { session } = useActiveSession();
  const clinic = session.clinic.id;
  const today = almatyToday();
  const days = useMemo(() => Array.from({ length: 14 }, (_, i) => addDays(today, i - 1)), [today]);
  const journal = useResource(`${clinic}:journal:master:${session.personId}:${day}`, () => myDoc.journal(clinic, { master_id: session.personId, day: isoDay(day), rec_status: 1 }));
  const work = useResource(`${clinic}:worktime:${session.personId}:${day}`, () => myDoc.workTime(clinic, session.personId, day));
  const records = (journal.data ?? []).filter((r) => r.rec_status === 1).sort((a, b) => a.timefrom - b.timefrom);
  const hours = (work.data ?? []).filter((w) => w.day === day || isoDay(w.day) === isoDay(day));

  return <>
    <Stack direction="row" spacing={1} sx={{ overflowX: "auto", mx: -2, px: 2, pb: .5, scrollbarWidth: "none" }}>
      {days.map((d) => {
        const selected = d === day;
        return <ButtonBase key={d} onClick={() => onDayChange(d)} sx={{ flex: "none", width: 52, py: 1, borderRadius: 3, flexDirection: "column", bgcolor: selected ? "primary.main" : "background.paper", color: selected ? "#fff" : "text.primary", border: 1, borderColor: selected ? "primary.main" : "divider" }}>
          <Typography sx={{ fontSize: 11, opacity: .8, textTransform: "capitalize" }}>{weekdayShort(d, i18n.language)}</Typography>
          <Typography sx={{ fontSize: 18, fontWeight: 700 }}>{dayNumber(d)}</Typography>
          <Box sx={{ width: 4, height: 4, borderRadius: "50%", bgcolor: d === today ? (selected ? "#fff" : "primary.main") : "transparent" }} />
        </ButtonBase>;
      })}
    </Stack>

    <SectionTitle aside={journal.data && <Typography variant="body2" color="text.secondary">{t("doctor.patients", { count: records.length })}</Typography>}>
      {hours.length > 0 ? t("doctor.workHours", { from: formatTime(hours[0].time_from, i18n.language), to: formatTime(hours[hours.length - 1].time_to, i18n.language) }) : work.data ? t("doctor.dayOff") : " "}
    </SectionTitle>

    {journal.error && !journal.data ? <ErrorState error={journal.error} onRetry={journal.reload} />
      : !journal.data ? <LoadingList />
      : records.length === 0 ? <EmptyState text={t("doctor.noAppointments")} />
      : <Stack spacing={1.25}>{records.map((record) => <ScheduleRow key={record.id} record={record} onOpen={() => onOpenPatient(record.patient_id)} />)}</Stack>}
  </>;
}

function ScheduleRow({ record, onOpen }: { record: JournalRecord; onOpen: () => void }) {
  const { t } = useTranslation();
  const { session } = useActiveSession();
  const patient = usePatient(session.clinic.id, record.patient_id);
  const services = useServiceNames(session.clinic.id, record.branch_id);
  const serviceText = record.details.map((d) => services.get(d.service_id)).filter(Boolean).join(", ");
  return <Box>
    <VisitCard record={record} lead="time" onClick={onOpen}
      title={patient.data?.fio ?? t("doctor.loadingPatient", { id: record.patient_id })}
      meta={serviceText || undefined} />
  </Box>;
}
