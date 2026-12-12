import { useState } from "react";
import {
  Box,
  Card,
  CardActionArea,
  Chip,
  Drawer,
  LinearProgress,
  Stack,
  Typography,
  alpha,
  useTheme,
} from "@mui/material";
import SyncAltRoundedIcon from "@mui/icons-material/SyncAltRounded";
import { useTranslation } from "react-i18next";
import type { PulseDoctor } from "../../../shared/api/types";
import { absoluteTime, formatTime } from "../../../shared/lib/format";
import { durationLabel } from "../../../shared/lib/calendar";
import { EmptyState, ErrorState, LoadingList } from "../../../shared/ui/states";
import { DateNavigator } from "../../../widgets/date-navigator/DateNavigator";
import { BranchFilter } from "./BranchFilter";
import { loadPercent, usePulse, type Filters } from "./usePulse";

export function DoctorsPage({ day, onDayChange, branchId, onBranchChange }: Filters) {
  const { t } = useTranslation();
  const pulse = usePulse(day, branchId);
  const [open, setOpen] = useState<PulseDoctor | null>(null);
  const doctors = [...(pulse.data?.doctors ?? [])].sort(
    (a, b) =>
      loadPercent(b.tally.booked, b.shift) - loadPercent(a.tally.booked, a.shift) || b.tally.records - a.tally.records,
  );

  return (
    <>
      <DateNavigator day={day} onChange={onDayChange} />
      <BranchFilter value={branchId} onChange={onBranchChange} />
      <Box sx={{ mt: 2 }}>
        {pulse.error && !pulse.data ? (
          <ErrorState error={pulse.error} onRetry={pulse.reload} />
        ) : !pulse.data ? (
          <LoadingList rows={3} height={96} />
        ) : doctors.length === 0 ? (
          <EmptyState text={t("manager.doctorsEmpty")} />
        ) : (
          <Stack spacing={1.25}>
            {doctors.map((doctor) => (
              <DoctorCard key={doctor.id} doctor={doctor} onOpen={() => setOpen(doctor)} />
            ))}
          </Stack>
        )}
      </Box>
      <DoctorSheet doctor={open} day={day} onClose={() => setOpen(null)} />
    </>
  );
}

function DoctorCard({ doctor, onOpen }: { doctor: PulseDoctor; onOpen: () => void }) {
  const { t } = useTranslation();
  const percent = loadPercent(doctor.tally.booked, doctor.shift);
  const color = percent >= 85 ? "error" : percent >= 50 ? "primary" : "success";
  return (
    <Card>
      <CardActionArea onClick={onOpen} sx={{ p: 1.75 }}>
        <Stack direction="row" sx={{ justifyContent: "space-between", gap: 1, alignItems: "flex-start" }}>
          <Box sx={{ minWidth: 0 }}>
            <Typography sx={{ fontWeight: 650, fontSize: 15, lineHeight: 1.3 }}>
              {doctor.name ?? `#${doctor.id}`}
            </Typography>
            {doctor.position && (
              <Typography variant="body2" color="text.secondary">
                {doctor.position}
              </Typography>
            )}
          </Box>
          <Typography sx={{ fontWeight: 750, fontSize: 17, flex: "none" }}>
            {doctor.shift > 0 ? `${percent}%` : "-"}
          </Typography>
        </Stack>
        {doctor.shift > 0 ? (
          <LinearProgress
            variant="determinate"
            value={percent}
            color={color}
            sx={{ mt: 1.25, height: 6, borderRadius: 3 }}
            aria-label={t("manager.loadPercent", { percent })}
          />
        ) : (
          <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 1 }}>
            {t("manager.noShift")}
          </Typography>
        )}
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
          {t("manager.records")}: {doctor.tally.records} · {t("manager.arrived")}: {doctor.tally.arrived} ·{" "}
          {t("manager.missed")}: {doctor.tally.missed}
        </Typography>
        {doctor.shift > 0 && (
          <Typography variant="body2" color={doctor.next_free ? "text.secondary" : "error.main"} sx={{ mt: 0.25 }}>
            {doctor.next_free ? t("manager.nextFree", { time: doctor.next_free }) : t("manager.noFree")}
          </Typography>
        )}
        {doctor.linked.length > 0 && (
          <Chip
            size="small"
            icon={<SyncAltRoundedIcon />}
            label={t("manager.alsoIn", { clinics: doctor.linked.join(", ") })}
            sx={{ mt: 1, maxWidth: "100%" }}
          />
        )}
      </CardActionArea>
    </Card>
  );
}

function DoctorSheet({ doctor, day, onClose }: { doctor: PulseDoctor | null; day: number; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const time = (seconds: number) => formatTime(absoluteTime(day, seconds), i18n.language);
  return (
    <Drawer
      anchor="bottom"
      open={doctor !== null}
      onClose={onClose}
      slotProps={{
        paper: {
          sx: {
            borderRadius: "20px 20px 0 0",
            maxWidth: 560,
            mx: "auto",
            maxHeight: "min(78dvh, calc(100dvh - 140px - env(safe-area-inset-top)))",
            display: "flex",
            flexDirection: "column",
          },
        },
      }}
    >
      <Box sx={{ width: 40, height: 4, borderRadius: 2, bgcolor: "divider", mx: "auto", mt: 1.25, flex: "none" }} />
      {doctor && (
        <Box sx={{ px: 2.5, pt: 1.5, pb: "calc(20px + env(safe-area-inset-bottom))", overflowY: "auto" }}>
          <Typography sx={{ fontWeight: 700, fontSize: 17 }}>{doctor.name ?? `#${doctor.id}`}</Typography>
          <Typography variant="body2" color="text.secondary">
            {[
              doctor.position,
              doctor.hours ? `${time(doctor.hours[0])}-${time(doctor.hours[1])}` : t("manager.noShift"),
              doctor.shift > 0 ? durationLabel(doctor.tally.booked, i18n.language) : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </Typography>
          <Stack spacing={1} sx={{ mt: 2 }}>
            {doctor.timeline.length === 0 && (
              <Typography variant="body2" color="text.secondary">
                {t("doctor.noAppointments")}
              </Typography>
            )}
            {doctor.timeline.map((slot) => (
              <Stack key={`${slot.from}-${slot.clinic ?? ""}`} direction="row" sx={{ gap: 1.5, alignItems: "center" }}>
                <Typography sx={{ width: 92, flex: "none", fontSize: 13.5, fontWeight: 650 }}>
                  {time(slot.from)}-{time(slot.to)}
                </Typography>
                {slot.clinic ? (
                  <Box
                    sx={{
                      flex: 1,
                      px: 1.25,
                      py: 0.75,
                      borderRadius: 2,
                      bgcolor: alpha(theme.palette.text.primary, 0.05),
                    }}
                  >
                    <Typography variant="body2">{t("manager.elsewhere", { clinic: slot.clinic })}</Typography>
                  </Box>
                ) : (
                  <Chip
                    size="small"
                    label={t(slot.request ? "status.request" : `status.${slot.status ?? 1}`)}
                    color={slot.status === 2 ? "success" : slot.status === 3 ? "error" : "default"}
                    variant={slot.status === 2 || slot.status === 3 ? "filled" : "outlined"}
                  />
                )}
              </Stack>
            ))}
          </Stack>
          {doctor.shift > 0 && (
            <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
              {t("manager.freeSlots", { count: doctor.free_slots })}
            </Typography>
          )}
          {doctor.linked.length > 0 && (
            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
              {t("manager.alsoIn", { clinics: doctor.linked.join(", ") })}
            </Typography>
          )}
        </Box>
      )}
    </Drawer>
  );
}
