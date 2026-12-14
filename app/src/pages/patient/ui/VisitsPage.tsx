import { useEffect, useState } from "react";
import {
  Alert,
  Avatar,
  Box,
  Button,
  ButtonBase,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  IconButton,
  Menu,
  MenuItem,
  Snackbar,
  Stack,
  Typography,
} from "@mui/material";
import CheckRoundedIcon from "@mui/icons-material/CheckRounded";
import AddRoundedIcon from "@mui/icons-material/AddRounded";
import ChevronRightRoundedIcon from "@mui/icons-material/ChevronRightRounded";
import EditCalendarOutlinedIcon from "@mui/icons-material/EditCalendarOutlined";
import EventBusyOutlinedIcon from "@mui/icons-material/EventBusyOutlined";
import EventRepeatOutlinedIcon from "@mui/icons-material/EventRepeatOutlined";
import EventAvailableOutlinedIcon from "@mui/icons-material/EventAvailableOutlined";
import DirectionsOutlinedIcon from "@mui/icons-material/DirectionsOutlined";
import ReplayRoundedIcon from "@mui/icons-material/ReplayRounded";
import HistoryToggleOffRoundedIcon from "@mui/icons-material/HistoryToggleOffRounded";
import MoreHorizRoundedIcon from "@mui/icons-material/MoreHorizRounded";
import { useTranslation } from "react-i18next";
import { api } from "../../../shared/api/gateway";
import { gatewayLink } from "../../../shared/api/transport";
import { openExternal } from "../../../shared/lib/openExternal";
import type { JournalRecord } from "../../../shared/api/types";
import {
  absoluteTime,
  firstName,
  formatDate,
  formatIsoDate,
  formatMoney,
  formatTime,
  initials,
  isoDay,
  relativeDay,
  shortName,
} from "../../../shared/lib/format";
import { followUpDate } from "../../../shared/lib/protocol";
import { setReminders } from "../../../shared/lib/reminders";
import { invalidate, useResource } from "../../../shared/lib/useResource";
import { ErrorState, LoadingList, SectionTitle, errorText } from "../../../shared/ui/states";
import { useActiveSession } from "../../../entities/session/model/session";
import { useBranches, useServiceNames, useStaff } from "../../../entities/clinic/model/directory";
import type { BookingPreset } from "../../../features/booking/ui/BookingWizard";
import { MoveVisit } from "../../../features/reschedule/ui/MoveVisit";
import { useOffers } from "../../../features/waitlist/model/useOffers";
import { OfferCard } from "../../../features/waitlist/ui/OfferCard";
import { VisitCard, VisitStatus, visitTotal } from "../../../entities/visit/ui/VisitCard";

const CONFIRM_WINDOW = 3 * 86400;
const GLASS = { color: "#fff", minHeight: 44, lineHeight: 1.2, bgcolor: "rgba(255,255,255,.14)" };

type VisitsPageProps = { onBook: () => void; onBookAgain: (preset: BookingPreset) => void };

function canMove(record: JournalRecord) {
  return (
    absoluteTime(record.day, record.timefrom) > Date.now() / 1000 && record.details.some((d) => d.detail_status === 1)
  );
}

function presetOf(record: JournalRecord): BookingPreset | null {
  const detail = record.details.find((d) => d.detail_status === 1) ?? record.details[0];
  return detail ? { serviceId: detail.service_id, staffId: record.master_id } : null;
}

export function VisitsPage({ onBook, onBookAgain }: VisitsPageProps) {
  const { t, i18n } = useTranslation();
  const { session } = useActiveSession();
  const clinic = session.clinic.id;
  const journal = useResource(`${clinic}:journal:patient:${session.personId}`, api.visits);
  const seeings = useResource(`${clinic}:seeings:patient:${session.personId}`, api.seeings);
  const waiting = Boolean(
    journal.data?.some((r) => r.waiting && r.rec_status === 1 && absoluteTime(r.day, r.timefrom) > Date.now() / 1000),
  );
  const { offers, reload: reloadOffers } = useOffers(`${clinic}:offers:${session.personId}`, waiting);
  const services = useServiceNames(clinic, session.branchId);
  const people = useStaff(clinic);
  const staff = new Map([...people].map(([id, user]) => [id, user.fullname]));
  const branches = useBranches(clinic);
  const place = (r: JournalRecord) => {
    const branch = branches.data?.find((b) => b.id === (r.branch_id || session.branchId));
    return [session.clinic.name, branch?.name].filter(Boolean).join(", ");
  };
  const [toCancel, setToCancel] = useState<JournalRecord | null>(null);
  const [toMove, setToMove] = useState<JournalRecord | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const title = (r: JournalRecord) =>
    r.details
      .map((d) => services.get(d.service_id))
      .filter(Boolean)
      .join(", ") || t("common.doctor");
  const doctor = (r: JournalRecord) => staff.get(r.master_id) ?? "";
  const visitActions = (r: JournalRecord) => [
    ...(canMove(r)
      ? [
          {
            label: t("visits.move"),
            icon: <EditCalendarOutlinedIcon fontSize="small" />,
            onClick: () => setToMove(r),
          },
        ]
      : []),
    {
      label: t(r.waiting ? "waitlist.stop" : "waitlist.start"),
      icon: <HistoryToggleOffRoundedIcon fontSize="small" />,
      onClick: () => void toggleWaiting(r),
    },
    {
      label: t("visits.cancelVisit"),
      icon: <EventBusyOutlinedIcon fontSize="small" />,
      danger: true,
      onClick: () => setToCancel(r),
    },
  ];

  useEffect(() => {
    if (!journal.data) return;
    setReminders(
      journal.data
        .filter((r) => r.rec_status === 1)
        .flatMap((r) => {
          const from = absoluteTime(r.day, r.timefrom);
          const time = formatTime(from, i18n.language);
          return [
            ...(r.confirmed
              ? []
              : [
                  {
                    key: `${clinic}:${r.id}:day`,
                    at: from - 86400,
                    title: t("visits.remindDayTitle", { time }),
                    body: t("visits.remindDayText"),
                  },
                ]),
            {
              key: `${clinic}:${r.id}:soon`,
              at: from - 7200,
              title: t("visits.remindSoonTitle", { time }),
              body: t("visits.remindSoonText"),
            },
          ];
        }),
    );
  }, [journal.data, clinic, i18n.language, t]);

  async function confirmVisit(record: JournalRecord) {
    try {
      await api.confirm(record.id);
      invalidate(`${clinic}:journal`);
      journal.reload();
    } catch (error) {
      setNotice(errorText(error));
    }
  }

  function refresh(message?: string) {
    invalidate(`${clinic}:journal`);
    invalidate(`${clinic}:offers`);
    journal.reload();
    if (message) setNotice(message);
  }

  async function toggleWaiting(record: JournalRecord) {
    try {
      await (record.waiting ? api.stopWaiting(record.id) : api.wait(record.id));
      refresh();
    } catch (error) {
      setNotice(errorText(error));
    }
  }

  async function confirmCancel() {
    if (!toCancel) return;
    setCancelling(true);
    setCancelError(null);
    try {
      await api.cancel(toCancel.id);
      invalidate(`${clinic}:journal`);
      setToCancel(null);
      setNotice(t("visits.cancelled"));
      journal.reload();
    } catch (error) {
      setCancelError(errorText(error));
    } finally {
      setCancelling(false);
    }
  }

  const header = (
    <Box sx={{ pt: 1, pb: 0.5 }}>
      <Typography variant="body2" color="text.secondary">
        {formatDate(Date.now() / 1000, i18n.language)}
      </Typography>
      <Typography variant="h5" component="h1" sx={{ mt: 0.25 }}>
        {t("visits.hello", { name: firstName(session.name) })}
      </Typography>
    </Box>
  );

  if (journal.error && !journal.data)
    return (
      <>
        {header}
        <ErrorState error={journal.error} onRetry={journal.reload} />
      </>
    );
  if (!journal.data)
    return (
      <>
        {header}
        <Box sx={{ mt: 2 }}>
          <LoadingList rows={3} height={84} />
        </Box>
      </>
    );

  const now = Date.now() / 1000;
  const upcoming = journal.data
    .filter((r) => r.rec_status === 1 && absoluteTime(r.day, r.timeto) >= now)
    .sort((a, b) => absoluteTime(a.day, a.timefrom) - absoluteTime(b.day, b.timefrom));
  const past = journal.data
    .filter((r) => !upcoming.includes(r))
    .sort((a, b) => absoluteTime(b.day, b.timefrom) - absoluteTime(a.day, a.timefrom));
  const [next, ...later] = upcoming;
  const followUp = (seeings.data ?? [])
    .filter((s) => s.status === 1)
    .sort((a, b) => b.create_date - a.create_date)
    .map((s) => ({ doctorId: s.user_id, date: followUpDate(s.details) }))
    .find((item) => item.date && item.date >= isoDay(now));
  const booked = (date: string, doctorId: number) =>
    upcoming.some(
      (r) => r.master_id === doctorId && Math.abs(r.day - Date.parse(`${date}T00:00:00Z`) / 1000) <= 7 * 86400,
    );
  const followUpVisit =
    followUp?.date && !booked(followUp.date, followUp.doctorId)
      ? [...upcoming, ...past].find((r) => r.master_id === followUp.doctorId)
      : undefined;
  const followUpPreset = followUpVisit && presetOf(followUpVisit);

  return (
    <>
      {header}

      {offers.slice(0, 1).map((offer) => (
        <OfferCard
          key={offer.id}
          offer={offer}
          doctor={staff.get(offer.master_id) ?? ""}
          onAccepted={() => refresh(t("waitlist.moved"))}
          onFailed={reloadOffers}
        />
      ))}

      {followUp?.date && followUpPreset && (
        <Alert
          severity="info"
          icon={<EventRepeatOutlinedIcon />}
          sx={{ mt: 2, borderRadius: 4, alignItems: "center" }}
          action={
            <Button
              color="inherit"
              size="small"
              onClick={() => onBookAgain({ ...followUpPreset, date: followUp.date ?? undefined })}
            >
              {t("visits.followUpCta")}
            </Button>
          }
        >
          <Typography sx={{ fontWeight: 600 }}>
            {t("visits.followUpTitle", {
              date: formatIsoDate(followUp.date, i18n.language, { day: "numeric", month: "long" }),
            })}
          </Typography>
          <Typography variant="body2">
            {t("visits.followUpText", { doctor: shortName(staff.get(followUp.doctorId) ?? "") })}
          </Typography>
        </Alert>
      )}

      {next ? (
        <NextVisit
          record={next}
          title={title(next)}
          doctor={doctor(next)}
          position={people.get(next.master_id)?.position ?? undefined}
          photo={people.get(next.master_id)?.photo ?? undefined}
          place={place(next)}
          onCancel={() => setToCancel(next)}
          onMove={canMove(next) ? () => setToMove(next) : undefined}
          onConfirm={() => confirmVisit(next)}
          onToggleWaiting={() => toggleWaiting(next)}
        />
      ) : null}

      <ButtonBase
        onClick={onBook}
        sx={{
          mt: 2,
          width: "100%",
          borderRadius: 4,
          p: 1.75,
          gap: 1.5,
          justifyContent: "flex-start",
          textAlign: "left",
          bgcolor: "background.paper",
          border: 1,
          borderColor: "divider",
          borderStyle: next ? "solid" : "dashed",
        }}
      >
        <Box
          sx={{
            width: 44,
            height: 44,
            borderRadius: 3,
            bgcolor: "primary.main",
            color: "#fff",
            display: "grid",
            placeItems: "center",
            flex: "none",
          }}
        >
          <AddRoundedIcon />
        </Box>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography sx={{ fontWeight: 600 }}>{t("visits.bookCta")}</Typography>
          <Typography variant="body2" color="text.secondary">
            {next ? t("visits.bookCtaHint") : t("visits.none")}
          </Typography>
        </Box>
        <ChevronRightRoundedIcon color="action" />
      </ButtonBase>

      {later.length > 0 && (
        <>
          <SectionTitle>{t("visits.later")}</SectionTitle>
          <Stack spacing={1.25}>
            {later.map((r) => (
              <VisitCard
                key={r.id}
                record={r}
                title={title(r)}
                meta={`${formatTime(absoluteTime(r.day, r.timefrom), i18n.language)} · ${shortName(doctor(r))}`}
                actions={visitActions(r)}
              />
            ))}
          </Stack>
        </>
      )}

      {past.length > 0 && (
        <>
          <SectionTitle>{t("visits.past")}</SectionTitle>
          <Stack spacing={1.25}>
            {past.map((r) => {
              const preset = presetOf(r);
              return (
                <VisitCard
                  key={r.id}
                  record={r}
                  title={title(r)}
                  meta={`${formatTime(absoluteTime(r.day, r.timefrom), i18n.language)} · ${shortName(doctor(r))}`}
                  footer={
                    preset && (
                      <Box sx={{ px: 1, pb: 1 }}>
                        <Button
                          fullWidth
                          startIcon={<ReplayRoundedIcon />}
                          onClick={() => onBookAgain(preset)}
                          sx={{ minHeight: 44, bgcolor: "action.hover" }}
                        >
                          {t("visits.again")}
                        </Button>
                      </Box>
                    )
                  }
                />
              );
            })}
          </Stack>
        </>
      )}

      {toMove && (
        <MoveVisit
          clinic={clinic}
          record={toMove}
          title={title(toMove)}
          doctor={doctor(toMove)}
          onClose={() => setToMove(null)}
          onMoved={() => {
            setToMove(null);
            refresh(t("visits.moved"));
          }}
        />
      )}
      <Dialog open={Boolean(toCancel)} onClose={() => !cancelling && setToCancel(null)} fullWidth maxWidth="xs">
        <DialogTitle sx={{ fontWeight: 700 }}>{t("visits.cancelTitle")}</DialogTitle>
        <DialogContent>
          {toCancel && (
            <Typography sx={{ fontWeight: 600, mb: 1 }}>
              {title(toCancel)} · {formatDate(toCancel.day, i18n.language, false)},{" "}
              {formatTime(absoluteTime(toCancel.day, toCancel.timefrom), i18n.language)}
            </Typography>
          )}
          <DialogContentText>{t("visits.cancelText")}</DialogContentText>
          {cancelError && (
            <Alert severity="error" sx={{ mt: 2 }}>
              {cancelError}
            </Alert>
          )}
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5, gap: 1 }}>
          <Button onClick={() => setToCancel(null)} disabled={cancelling} color="inherit">
            {t("common.back")}
          </Button>
          <Button color="error" variant="contained" onClick={confirmCancel} loading={cancelling}>
            {t("visits.cancelConfirm")}
          </Button>
        </DialogActions>
      </Dialog>
      <Snackbar
        open={Boolean(notice)}
        autoHideDuration={3000}
        onClose={() => setNotice(null)}
        message={notice}
        anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
        sx={{ bottom: { xs: 96 } }}
      />
    </>
  );
}

function NextVisit({
  record,
  title,
  doctor,
  position,
  photo,
  place,
  onCancel,
  onMove,
  onConfirm,
  onToggleWaiting,
}: {
  record: JournalRecord;
  title: string;
  doctor: string;
  position?: string;
  photo?: string;
  place: string;
  onCancel: () => void;
  onMove?: () => void;
  onConfirm: () => Promise<void>;
  onToggleWaiting: () => Promise<void>;
}) {
  const { t, i18n } = useTranslation();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const from = absoluteTime(record.day, record.timefrom);
  const total = visitTotal(record);
  const [saving, setSaving] = useState(false);
  const calendarLink = gatewayLink(
    `/api/calendar.ics?${new URLSearchParams({
      title: [title, doctor].filter(Boolean).join(", "),
      start: String(from),
      end: String(absoluteTime(record.day, record.timeto)),
      location: place,
    })}`,
  );
  const asks = !record.confirmed && from - Date.now() / 1000 < CONFIRM_WINDOW && from > Date.now() / 1000;

  return (
    <Box
      sx={{
        mt: 2,
        p: 2.25,
        borderRadius: 5,
        color: "#fff",
        position: "relative",
        overflow: "hidden",
        background: "linear-gradient(135deg, #0b72d9 0%, #0a5fc0 60%, #0850a6 100%)",
        boxShadow: "0 12px 28px -12px rgba(11,114,217,.55)",
      }}
    >
      <Box
        aria-hidden
        sx={{
          position: "absolute",
          right: -40,
          top: -40,
          width: 160,
          height: 160,
          borderRadius: "50%",
          bgcolor: "rgba(255,255,255,.07)",
        }}
      />
      <Stack direction="row" sx={{ alignItems: "center", justifyContent: "space-between", position: "relative" }}>
        <Typography sx={{ fontSize: 13, fontWeight: 600, opacity: 0.85 }}>{t("visits.next")}</Typography>
        <Stack direction="row" spacing={0.5} sx={{ alignItems: "center" }}>
          <VisitStatus record={record} inverse />
          <IconButton
            size="small"
            onClick={(event) => setAnchor(event.currentTarget)}
            sx={{ color: "#fff", mr: -1 }}
            aria-label="…"
          >
            <MoreHorizRoundedIcon />
          </IconButton>
        </Stack>
      </Stack>
      <Typography
        sx={{
          mt: 1,
          fontSize: 26,
          fontWeight: 700,
          letterSpacing: "-.03em",
          lineHeight: 1.15,
          position: "relative",
          "&::first-letter": { textTransform: "uppercase" },
        }}
      >
        {relativeDay(record.day, i18n.language)}, {formatTime(from, i18n.language)}
      </Typography>
      <Typography sx={{ fontSize: 14, opacity: 0.85, mt: 0.25 }}>{formatDate(record.day, i18n.language)}</Typography>
      <Box
        sx={{
          mt: 2,
          p: 1.5,
          borderRadius: 3.5,
          bgcolor: "rgba(255,255,255,.12)",
          display: "flex",
          gap: 1.5,
          alignItems: "center",
          position: "relative",
        }}
      >
        <Avatar
          src={photo}
          sx={{ width: 40, height: 40, bgcolor: "#fff", color: "primary.main", fontSize: 14, fontWeight: 700 }}
        >
          {initials(doctor || title)}
        </Avatar>
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Typography sx={{ fontWeight: 600, lineHeight: 1.3 }}>{title}</Typography>
          <Typography noWrap sx={{ fontSize: 13, opacity: 0.85 }}>
            {[doctor, position].filter(Boolean).join(" · ")}
          </Typography>
        </Box>
        {total > 0 && (
          <Typography sx={{ fontWeight: 700, whiteSpace: "nowrap" }}>{formatMoney(total, i18n.language)}</Typography>
        )}
      </Box>
      {asks && (
        <Box sx={{ mt: 2, position: "relative" }}>
          <Typography sx={{ fontSize: 14, fontWeight: 600, mb: 1 }}>{t("visits.ask")}</Typography>
          <Stack direction="row" spacing={1}>
            <Button
              fullWidth
              loading={saving}
              startIcon={<CheckRoundedIcon />}
              onClick={() => {
                setSaving(true);
                void onConfirm().finally(() => setSaving(false));
              }}
              sx={{ bgcolor: "#fff", color: "#0b72d9", "&:hover": { bgcolor: "#eef5fd" } }}
            >
              {t("visits.confirm")}
            </Button>
            <Button
              fullWidth
              disabled={saving}
              onClick={onCancel}
              sx={{ color: "#fff", border: "1px solid rgba(255,255,255,.5)" }}
            >
              {t("visits.decline")}
            </Button>
          </Stack>
        </Box>
      )}
      {record.confirmed && (
        <Stack direction="row" spacing={0.75} sx={{ mt: 1.5, alignItems: "center", position: "relative" }}>
          <CheckRoundedIcon fontSize="small" />
          <Typography sx={{ fontSize: 14, fontWeight: 600 }}>{t("visits.confirmed")}</Typography>
        </Stack>
      )}
      {from > Date.now() / 1000 && (
        <Box sx={{ mt: 1.5, position: "relative" }}>
          {record.waiting && (
            <Box sx={{ mb: 1 }}>
              <Typography sx={{ fontSize: 14, fontWeight: 600 }}>{t("waitlist.waiting")}</Typography>
              <Typography sx={{ fontSize: 12, opacity: 0.85 }}>{t("waitlist.waitingHint")}</Typography>
            </Box>
          )}
          <Stack direction="row" spacing={1}>
            {onMove && (
              <Button fullWidth startIcon={<EditCalendarOutlinedIcon />} onClick={onMove} sx={GLASS}>
                {t("visits.move")}
              </Button>
            )}
            <Button
              fullWidth
              startIcon={<HistoryToggleOffRoundedIcon />}
              onClick={() => void onToggleWaiting()}
              sx={GLASS}
            >
              {t(record.waiting ? "waitlist.stop" : "waitlist.start")}
            </Button>
          </Stack>
        </Box>
      )}
      <Menu
        anchorEl={anchor}
        open={Boolean(anchor)}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
      >
        {calendarLink && (
          <MenuItem
            onClick={() => {
              setAnchor(null);
              openExternal(calendarLink);
            }}
            sx={{ gap: 1 }}
          >
            <EventAvailableOutlinedIcon fontSize="small" />
            {t("visits.addToCalendar")}
          </MenuItem>
        )}
        {place && (
          <MenuItem
            onClick={() => {
              setAnchor(null);
              openExternal(`https://2gis.kz/search/${encodeURIComponent(place)}`);
            }}
            sx={{ gap: 1 }}
          >
            <DirectionsOutlinedIcon fontSize="small" />
            {t("visits.directions")}
          </MenuItem>
        )}
        <MenuItem
          onClick={() => {
            setAnchor(null);
            onCancel();
          }}
          sx={{ color: "error.main", gap: 1 }}
        >
          <EventBusyOutlinedIcon fontSize="small" />
          {t("visits.cancelVisit")}
        </MenuItem>
      </Menu>
    </Box>
  );
}
