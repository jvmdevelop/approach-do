import { useState } from "react";
import { Box, Button, ButtonBase, Card, LinearProgress, Stack, Typography, alpha, useTheme } from "@mui/material";
import EventAvailableRoundedIcon from "@mui/icons-material/EventAvailableRounded";
import SwapHorizRoundedIcon from "@mui/icons-material/SwapHorizRounded";
import EventBusyRoundedIcon from "@mui/icons-material/EventBusyRounded";
import { useTranslation } from "react-i18next";
import { api } from "../../../shared/api/gateway";
import type { Pulse, PulseEvent, Tally } from "../../../shared/api/types";
import { almatyToday, formatIsoDate, formatMoney, formatTime, isoDay } from "../../../shared/lib/format";
import { dayOfMonth, durationLabel, weekdayShort } from "../../../shared/lib/calendar";
import { useResource } from "../../../shared/lib/useResource";
import { ErrorState, LoadingList } from "../../../shared/ui/states";
import { useActiveSession } from "../../../entities/session/model/session";
import { DateNavigator } from "../../../widgets/date-navigator/DateNavigator";
import { BranchFilter } from "./BranchFilter";
import { AiSummary } from "../../../features/ai/ui/AiSummary";
import { useAiEnabled } from "../../../features/ai/ui/useAiEnabled";
import { dayFromIso, loadPercent, usePulse, type Filters } from "./usePulse";

const EVENTS_SHOWN = 6;

export function PulsePage({
  day,
  onDayChange,
  branchId,
  onBranchChange,
  onOpenDoctors,
}: Filters & { onOpenDoctors: () => void }) {
  const { t } = useTranslation();
  const pulse = usePulse(day, branchId);
  const ai = useAiEnabled();
  const iso = isoDay(day);

  return (
    <>
      <DateNavigator day={day} onChange={onDayChange} />
      <BranchFilter value={branchId} onChange={onBranchChange} />
      <Box sx={{ mt: 2 }}>
        {pulse.error && !pulse.data ? (
          <ErrorState error={pulse.error} onRetry={pulse.reload} />
        ) : !pulse.data ? (
          <LoadingList rows={4} height={88} />
        ) : (
          <Stack spacing={1.5}>
            {ai && (
              <AiSummary
                key={`${iso}:${branchId ?? "all"}`}
                title={t("ai.pulseTitle")}
                action={t("ai.pulseAction")}
                note={t("ai.pulseNote")}
                load={() => api.aiPulse(iso, branchId)}
              />
            )}
            <Counts totals={pulse.data.totals} />
            <Revenue totals={pulse.data.totals} />
            <Load pulse={pulse.data} onOpen={onOpenDoctors} />
            <Week pulse={pulse.data} selected={day} onSelect={onDayChange} />
            <Events events={pulse.data.events} />
            <AppImpact />
            <Typography variant="caption" color="text.secondary" sx={{ px: 0.5 }}>
              {t("manager.privacy")}
            </Typography>
          </Stack>
        )}
      </Box>
    </>
  );
}

function Section({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <Card sx={{ p: 2 }}>
      <Stack direction="row" sx={{ alignItems: "center", justifyContent: "space-between", mb: 1.25, gap: 1 }}>
        <Typography sx={{ fontWeight: 700, fontSize: 15.5 }}>{title}</Typography>
        {action}
      </Stack>
      {children}
    </Card>
  );
}

function Counts({ totals }: { totals: Tally }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const items = [
    { label: t("manager.records"), value: totals.records, color: theme.palette.text.primary },
    { label: t("manager.arrived"), value: totals.arrived, color: theme.palette.success.main },
    { label: t("manager.missedShort"), value: totals.missed, color: theme.palette.error.main },
    { label: t("manager.cancelled"), value: totals.cancelled, color: theme.palette.warning.main },
  ];
  return (
    <Box sx={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 1 }}>
      {items.map((item) => (
        <Card key={item.label} sx={{ p: 1.25, minWidth: 0 }}>
          <Typography sx={{ fontWeight: 750, fontSize: 22, color: item.color, lineHeight: 1.2 }}>
            {item.value}
          </Typography>
          <Typography variant="caption" color="text.secondary" noWrap sx={{ display: "block" }}>
            {item.label}
          </Typography>
        </Card>
      ))}
    </Box>
  );
}

function Revenue({ totals }: { totals: Tally }) {
  const { t, i18n } = useTranslation();
  return (
    <Section title={t("manager.revenue")}>
      <Typography sx={{ fontWeight: 750, fontSize: 26, letterSpacing: "-.02em" }}>
        {formatMoney(totals.revenue, i18n.language)}
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>
        {t("manager.revenueHint", { sum: formatMoney(totals.planned, i18n.language) })}
      </Typography>
    </Section>
  );
}

function Load({ pulse, onOpen }: { pulse: Pulse; onOpen: () => void }) {
  const { t, i18n } = useTranslation();
  const percent = loadPercent(pulse.totals.booked, pulse.shift);
  return (
    <Section
      title={t("manager.load")}
      action={
        <Button size="small" onClick={onOpen}>
          {t("nav.doctors")}
        </Button>
      }
    >
      {pulse.shift > 0 ? (
        <>
          <Stack direction="row" sx={{ alignItems: "baseline", gap: 1 }}>
            <Typography sx={{ fontWeight: 750, fontSize: 26 }}>{percent}%</Typography>
            <Typography variant="body2" color="text.secondary">
              {t("manager.loadHint", {
                booked: durationLabel(pulse.totals.booked, i18n.language),
                shift: durationLabel(pulse.shift, i18n.language),
              })}
            </Typography>
          </Stack>
          <LinearProgress variant="determinate" value={percent} sx={{ mt: 1, height: 8, borderRadius: 4 }} />
          <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
            {t("manager.freeSlots", { count: pulse.free_slots })}
          </Typography>
        </>
      ) : (
        <Typography variant="body2" color="text.secondary">
          {t("manager.noShifts")}
        </Typography>
      )}
    </Section>
  );
}

function Week({ pulse, selected, onSelect }: { pulse: Pulse; selected: number; onSelect: (day: number) => void }) {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const today = almatyToday();
  const max = Math.max(1, ...pulse.week.map((d) => d.tally.records));
  const past = pulse.week
    .map((d) => ({ ...d, ts: dayFromIso(d.day) }))
    .filter((d) => d.ts <= Math.min(selected, today));
  const came = past.slice(-7).reduce((sum, d) => sum + d.tally.arrived, 0);
  const missed = past.slice(-7).reduce((sum, d) => sum + d.tally.missed, 0);
  const rate = came + missed > 0 ? Math.round((missed / (came + missed)) * 100) : 0;
  return (
    <Section title={t("manager.week")}>
      <Box
        sx={{ display: "grid", gridTemplateColumns: `repeat(${pulse.week.length}, 1fr)`, gap: 0.5, alignItems: "end" }}
      >
        {pulse.week.map((d) => {
          const ts = dayFromIso(d.day);
          const height = (count: number) => `${(count / max) * 100}%`;
          const active = ts === selected;
          const rest = d.tally.records - d.tally.arrived - d.tally.missed;
          return (
            <ButtonBase
              key={d.day}
              onClick={() => onSelect(ts)}
              aria-label={`${formatIsoDate(d.day, i18n.language)}: ${d.tally.records}`}
              sx={{
                flexDirection: "column",
                borderRadius: 1.5,
                py: 0.5,
                bgcolor: active ? alpha(theme.palette.primary.main, 0.12) : "transparent",
              }}
            >
              <Typography sx={{ fontSize: 10.5, fontWeight: 700, color: "text.secondary", minHeight: 14 }}>
                {d.tally.records || ""}
              </Typography>
              <Box
                sx={{ height: 72, width: "70%", display: "flex", flexDirection: "column", justifyContent: "flex-end" }}
              >
                <Box
                  sx={{
                    height: height(rest),
                    bgcolor: alpha(theme.palette.primary.main, ts > today ? 0.35 : 0.7),
                    borderRadius: "3px 3px 0 0",
                  }}
                />
                <Box sx={{ height: height(d.tally.missed), bgcolor: "error.main" }} />
                <Box sx={{ height: height(d.tally.arrived), bgcolor: "success.main" }} />
              </Box>
              <Typography
                sx={{ fontSize: 10, mt: 0.5, color: ts === today ? "primary.main" : "text.secondary", fontWeight: 650 }}
              >
                {weekdayShort(ts, i18n.language)}
              </Typography>
              <Typography sx={{ fontSize: 11, fontWeight: active ? 800 : 600 }}>{dayOfMonth(ts)}</Typography>
            </ButtonBase>
          );
        })}
      </Box>
      <Stack direction="row" sx={{ gap: 1.5, mt: 1.25, flexWrap: "wrap" }}>
        <Legend color={theme.palette.success.main} label={t("manager.arrived")} />
        <Legend color={theme.palette.error.main} label={t("manager.missed")} />
        <Legend color={alpha(theme.palette.primary.main, 0.7)} label={t("manager.waiting")} />
      </Stack>
      <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
        {t("manager.noShowRate", { rate })}. {t("manager.weekHint")}
      </Typography>
    </Section>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <Stack direction="row" sx={{ alignItems: "center", gap: 0.75 }}>
      <Box sx={{ width: 10, height: 10, borderRadius: "3px", bgcolor: color }} />
      <Typography variant="caption" color="text.secondary">
        {label}
      </Typography>
    </Stack>
  );
}

const EVENT_ICON = {
  created: <EventAvailableRoundedIcon fontSize="small" color="success" />,
  moved: <SwapHorizRoundedIcon fontSize="small" color="primary" />,
  cancelled: <EventBusyRoundedIcon fontSize="small" color="error" />,
};

function Events({ events }: { events: PulseEvent[] }) {
  const { t, i18n } = useTranslation();
  const [all, setAll] = useState(false);
  const shown = all ? events : events.slice(0, EVENTS_SHOWN);
  const label = { created: t("manager.created"), moved: t("manager.moved"), cancelled: t("manager.cancelledEvent") };
  return (
    <Section title={t("manager.events")}>
      {events.length === 0 ? (
        <Typography variant="body2" color="text.secondary">
          {t("manager.eventsEmpty")}
        </Typography>
      ) : (
        <Stack spacing={1.25}>
          {shown.map((event, index) => {
            const when =
              event.visit_day && event.visit_time
                ? `${formatIsoDate(event.visit_day, i18n.language)}, ${event.visit_time}`
                : null;
            const detail = when
              ? event.doctor
                ? t("manager.eventTo", { doctor: event.doctor, when })
                : t("manager.eventWhen", { when })
              : event.doctor;
            return (
              <Stack key={`${event.at}-${index}`} direction="row" sx={{ gap: 1.25, alignItems: "flex-start" }}>
                <Box sx={{ pt: 0.25 }}>{EVENT_ICON[event.kind]}</Box>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography sx={{ fontWeight: 650, fontSize: 14 }}>{label[event.kind]}</Typography>
                  {detail && (
                    <Typography variant="body2" color="text.secondary">
                      {detail}
                    </Typography>
                  )}
                </Box>
                <Typography variant="caption" color="text.secondary" sx={{ pt: 0.25 }}>
                  {formatTime(event.at, i18n.language)}
                </Typography>
              </Stack>
            );
          })}
          {events.length > EVENTS_SHOWN && (
            <Button size="small" onClick={() => setAll((value) => !value)} sx={{ alignSelf: "flex-start" }}>
              {all ? t("manager.collapse") : `${t("manager.showAll")} (${events.length})`}
            </Button>
          )}
        </Stack>
      )}
    </Section>
  );
}

function AppImpact() {
  const { t } = useTranslation();
  const { session } = useActiveSession();
  const stats = useResource(`${session.clinic.id}:app-stats`, api.appStats);
  if (!stats.data) return null;
  const s = stats.data;
  const rows = [
    { label: t("manager.appConfirmed"), value: s.confirmed },
    { label: t("manager.appRefilled"), value: s.refilled },
    { label: t("manager.appWaiting"), value: s.waiting },
    { label: t("manager.appProtocols"), value: s.protocols },
    { label: t("manager.appSent"), value: s.sent },
    { label: t("manager.appAccounts"), value: s.accounts },
    ...(s.requests > 0 ? [{ label: t("manager.appRequests"), value: s.requests }] : []),
  ];
  return (
    <Section title={t("manager.app", { days: s.days })}>
      <Stack spacing={1}>
        {rows.map((row) => (
          <Stack key={row.label} direction="row" sx={{ justifyContent: "space-between", gap: 2 }}>
            <Typography variant="body2" color="text.secondary">
              {row.label}
            </Typography>
            <Typography sx={{ fontWeight: 700, fontSize: 14.5 }}>{row.value}</Typography>
          </Stack>
        ))}
      </Stack>
    </Section>
  );
}
