import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Alert, Avatar, Box, Button, Card, CardActionArea, Chip, IconButton, InputAdornment, Rating, Skeleton, Stack, TextField, Typography } from "@mui/material";
import ArrowBackRoundedIcon from "@mui/icons-material/ArrowBackRounded";
import CheckCircleRoundedIcon from "@mui/icons-material/CheckCircleRounded";
import ChevronRightRoundedIcon from "@mui/icons-material/ChevronRightRounded";
import SearchRoundedIcon from "@mui/icons-material/SearchRounded";
import { useTranslation } from "react-i18next";
import { api } from "../../../shared/api/gateway";
import type { AppointmentRequest, BookingService, BookingStaff, ClinicId, CreatedAppointment, Slot } from "../../../shared/api/types";
import { formatIsoDate, formatMoney, initials } from "../../../shared/lib/format";
import { invalidate, useResource } from "../../../shared/lib/useResource";
import { EmptyState, ErrorState, LoadingList, SectionTitle, errorText } from "../../../shared/ui/states";

type Step = "service" | "doctor" | "time" | "details" | "confirm";

export type BookingDetails = {
  content: ReactNode;
  validate: () => boolean;
  summary: { label: string; value: string }[];
};

const DAY_PARTS = [
  { key: "morning", from: 0, to: 12 },
  { key: "afternoon", from: 12, to: 17 },
  { key: "evening", from: 17, to: 24 },
] as const;

const SEARCH_FROM = 7;

function normalize(value: string) {
  return value.toLowerCase().replace(/ё/g, "е");
}

type BookingWizardProps = {
  clinic: ClinicId;
  branchId: number | null;
  book: (request: AppointmentRequest) => Promise<CreatedAppointment>;
  onDone: () => void;
  details?: BookingDetails;
  intro?: ReactNode;
  onExit?: () => void;
};

export function BookingWizard({ clinic, branchId, book, onDone, details, intro, onExit }: BookingWizardProps) {
  const { t, i18n } = useTranslation();
  const [step, setStep] = useState<Step>("service");
  const [service, setService] = useState<BookingService | null>(null);
  const [staff, setStaff] = useState<BookingStaff | null>(null);
  const [date, setDate] = useState<string | null>(null);
  const [slot, setSlot] = useState<Slot | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [created, setCreated] = useState<CreatedAppointment | null>(null);
  const [search, setSearch] = useState("");
  const [categoryId, setCategoryId] = useState<number | null>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const steps: Step[] = ["service", "doctor", "time", ...(details ? ["details" as const] : []), "confirm"];
  const index = steps.indexOf(step);

  const services = useResource(branchId ? `${clinic}:booking:services:${branchId}` : null, () => api.bookingServices(clinic, branchId!));
  const doctors = useResource(branchId && service ? `${clinic}:booking:staff:${branchId}:${service.id}` : null, () => api.bookingStaff(clinic, branchId!, [service!.id]));
  const availability = useResource(branchId && service && staff ? `${clinic}:booking:slots:${branchId}:${service.id}:${staff.id}:${date ?? "first"}` : null,
    () => api.availability(clinic, branchId!, [service!.id], staff!.id, date ?? undefined));

  const grouped = useMemo(() => {
    const data = services.data;
    if (!data) return [];
    return data.categories.map((category) => ({ category, items: data.services.filter((s) => s.cat_id === category.id) }))
      .concat([{ category: { id: -1, name: "", branch_id: 0 }, items: data.services.filter((s) => !data.categories.some((c) => c.id === s.cat_id)) }])
      .filter((group) => group.items.length > 0);
  }, [services.data]);

  const query = normalize(search.trim());
  const visible = grouped
    .filter((group) => categoryId === null || group.category.id === categoryId)
    .map((group) => ({ ...group, items: query ? group.items.filter((item) => normalize(`${item.name} ${group.category.name}`).includes(query)) : group.items }))
    .filter((group) => group.items.length > 0);

  const current = availability.data && staff && availability.data.master_id === staff.id ? availability.data : undefined;
  const selectedDate = date ?? current?.date ?? null;
  const slotsReady = Boolean(current) && (!date || current!.date === date);
  const slotGroups = DAY_PARTS.map((part) => ({
    key: part.key,
    slots: (current?.slots ?? []).filter((item) => { const hour = parseInt(item.from_time, 10); return hour >= part.from && hour < part.to; }),
  })).filter((part) => part.slots.length > 0);

  function go(next: Step) {
    setSubmitError(null);
    setStep(next);
  }

  function reset() {
    go("service"); setService(null); setStaff(null); setDate(null); setSlot(null); setCreated(null); setSearch(""); setCategoryId(null);
  }

  function back() {
    if (index === 0) onExit?.();
    else if (!submitting) go(steps[index - 1]);
  }

  useEffect(() => { topRef.current?.scrollIntoView({ block: "start" }); }, [step]);

  const backRef = useRef({ back, index });
  backRef.current = { back, index };
  const handlesBack = Boolean(onExit);
  useEffect(() => {
    if (!handlesBack) return;
    window.history.pushState({ booking: true }, "");
    const onPop = () => {
      const { back: goBack, index: at } = backRef.current;
      if (at > 0) window.history.pushState({ booking: true }, "");
      goBack();
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [handlesBack]);

  async function submit() {
    if (!branchId || !service || !staff || !slot || !selectedDate) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const result = await book({
        branch_id: branchId, master_id: staff.id, service_ids: String(service.id), day: selectedDate,
        time_from: slot.from_time.padStart(5, "0"),
      });
      invalidate(`${clinic}:journal`);
      invalidate(`${clinic}:booking`);
      setCreated(result);
    } catch (error) {
      setSubmitError(errorText(error));
      invalidate(`${clinic}:booking:slots`);
      availability.reload();
    } finally {
      setSubmitting(false);
    }
  }

  if (created && service && staff) {
    return <Stack spacing={2} sx={{ alignItems: "center", textAlign: "center", pt: 6 }}>
      <CheckCircleRoundedIcon color="success" sx={{ fontSize: 64 }} />
      <Typography variant="h5" sx={{ fontWeight: 700 }}>{t(created.request ? "booking.requestSuccess" : "booking.success")}</Typography>
      <Typography color="text.secondary">{formatIsoDate(created.day, i18n.language, { day: "numeric", month: "long", weekday: "long" })}, {created.time_from}</Typography>
      <Typography sx={{ fontWeight: 600 }}>{service.name}</Typography>
      <Typography color="text.secondary">{staff.fullname}</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 320 }}>{t(created.request ? "booking.requestText" : "booking.successText")}</Typography>
      <Stack spacing={1} sx={{ width: "100%", maxWidth: 320, pt: 2 }}>
        <Button variant="contained" disableElevation size="large" onClick={() => { reset(); onDone(); }}>{t("booking.toVisits")}</Button>
        <Button onClick={reset}>{t("booking.another")}</Button>
      </Stack>
    </Stack>;
  }

  const titles: Record<Step, string> = {
    service: t("booking.chooseService"), doctor: t("booking.chooseDoctor"), time: t("booking.chooseTime"),
    details: t("guest.yourData"), confirm: t("booking.summary"),
  };
  const price = staff?.cost ?? service?.cost;
  const actionBar = onExit
    ? { position: "sticky", bottom: 0, zIndex: 2, mx: -2, mt: 2, px: 2, pt: 1.5, pb: "calc(12px + env(safe-area-inset-bottom))", bgcolor: "background.default", borderTop: 1, borderColor: "divider" }
    : { mt: 2.5 };

  return <>
    <Box ref={topRef} sx={{ scrollMarginTop: 80 }} />
    <Box sx={onExit ? { position: "sticky", top: 0, zIndex: 2, mx: -2, px: 2, pt: "calc(8px + env(safe-area-inset-top))", pb: 1.5, bgcolor: "background.default" } : { mb: 1 }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: "center", minHeight: 48 }}>
        {(index > 0 || onExit) && <IconButton onClick={back} disabled={submitting} aria-label={t("common.back")} edge="start"><ArrowBackRoundedIcon /></IconButton>}
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="caption" color="text.secondary" component="p">{t("booking.stepOf", { step: index + 1, total: steps.length })}</Typography>
          <Typography component="h1" sx={{ fontSize: 18, fontWeight: 700, lineHeight: 1.25 }}>{titles[step]}</Typography>
        </Box>
      </Stack>
      <Stack direction="row" spacing={.75} aria-hidden sx={{ mt: 1 }}>
        {steps.map((key, i) => <Box key={key} sx={{ flex: 1, height: 4, borderRadius: 2, bgcolor: i <= index ? "primary.main" : "divider" }} />)}
      </Stack>
    </Box>

    {step !== "service" && step !== "confirm" && service && <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
      {[service.name, step !== "doctor" && staff?.fullname, step === "details" && selectedDate && slot && `${formatIsoDate(selectedDate, i18n.language)}, ${slot.from_time}`].filter(Boolean).join(" · ")}
    </Typography>}

    {step === "service" && <>
      {intro}
      {services.data && services.data.services.length >= SEARCH_FROM && <TextField fullWidth size="small" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t("booking.search")} sx={{ mb: 1.5 }}
        slotProps={{ htmlInput: { "aria-label": t("booking.search"), enterKeyHint: "search" }, input: { startAdornment: <InputAdornment position="start"><SearchRoundedIcon fontSize="small" /></InputAdornment> } }} />}
      {grouped.length > 1 && <Stack direction="row" spacing={1} sx={{ overflowX: "auto", pb: 1, mb: 1, mx: -2, px: 2, scrollbarWidth: "none" }}>
        {[{ id: null, name: t("booking.all") }, ...grouped.map((group) => group.category).filter((category) => category.name)].map((category) => <Chip key={category.id ?? "all"} clickable label={category.name}
          color={categoryId === category.id ? "primary" : "default"} variant={categoryId === category.id ? "filled" : "outlined"} aria-pressed={categoryId === category.id} onClick={() => setCategoryId(category.id)} sx={{ height: 40, flex: "none" }} />)}
      </Stack>}
      {services.error ? <ErrorState error={services.error} onRetry={services.reload} />
        : !services.data ? <LoadingList rows={4} height={64} />
        : grouped.length === 0 ? <EmptyState text={t("booking.noServices")} />
        : visible.length === 0 ? <EmptyState text={t("booking.notFound")} action={<Button size="small" onClick={() => { setSearch(""); setCategoryId(null); }}>{t("booking.showAll")}</Button>} />
        : <Stack spacing={2.5}>{visible.map(({ category, items }) => <Box key={category.id}>
          {category.name && <Typography variant="overline" color="text.secondary" sx={{ fontWeight: 700, letterSpacing: ".06em" }}>{category.name}</Typography>}
          <Stack spacing={1}>{items.map((item) => <Card key={item.id} >
            <CardActionArea onClick={() => { if (item.id !== service?.id) { setStaff(null); setDate(null); setSlot(null); } setService(item); go("doctor"); }} sx={{ p: 1.75, display: "flex", gap: 1.5, justifyContent: "space-between" }}>
              <Box sx={{ minWidth: 0 }}>
                <Typography sx={{ fontWeight: 600 }}>{item.name}</Typography>
                <Typography variant="body2" color="text.secondary">
                  {t("common.minutes", { count: Math.round(item.duration / 60) })} · {item.minCost !== item.maxCost ? t("booking.from", { price: formatMoney(item.minCost, i18n.language) }) : formatMoney(item.cost, i18n.language)}
                </Typography>
              </Box>
              <ChevronRightRoundedIcon color="action" />
            </CardActionArea>
          </Card>)}</Stack>
        </Box>)}</Stack>}
    </>}

    {step === "doctor" && service && <>
      {doctors.error ? <ErrorState error={doctors.error} onRetry={doctors.reload} />
        : !doctors.data || doctors.loading ? <LoadingList rows={3} height={72} />
        : doctors.data.length === 0 ? <EmptyState text={t("booking.noDoctors")} />
        : <Stack spacing={1}>{doctors.data.map((doctor) => <Card key={doctor.id} >
          <CardActionArea onClick={() => { if (doctor.id !== staff?.id) { setDate(null); setSlot(null); } setStaff(doctor); go("time"); }} sx={{ p: 1.75, display: "flex", gap: 1.5, justifyContent: "flex-start" }}>
            <Avatar src={doctor.photo ?? undefined} sx={{ width: 48, height: 48, bgcolor: "primary.light", color: "primary.main", fontWeight: 700 }}>{initials(doctor.fullname)}</Avatar>
            <Box sx={{ minWidth: 0, flex: 1 }}>
              <Typography sx={{ fontWeight: 600 }}>{doctor.fullname}</Typography>
              {doctor.position && <Typography variant="body2" color="text.secondary">{doctor.position}</Typography>}
              <Stack direction="row" spacing={1} sx={{ alignItems: "center", mt: .25 }}>
                {doctor.rating !== null && <Rating value={doctor.rating} readOnly size="small" />}
                {doctor.reviews_count > 0 && <Typography variant="caption" color="text.secondary">{t("booking.reviews", { count: doctor.reviews_count })}</Typography>}
              </Stack>
            </Box>
            {doctor.cost !== null && <Typography sx={{ fontWeight: 600, whiteSpace: "nowrap" }}>{formatMoney(doctor.cost, i18n.language)}</Typography>}
          </CardActionArea>
        </Card>)}</Stack>}
    </>}

    {step === "time" && service && staff && (availability.error && !slotsReady ? <ErrorState error={availability.error} onRetry={availability.reload} />
      : !current ? <LoadingList rows={3} height={64} />
      : current.available_dates.length === 0 && current.slots.length === 0 ? <EmptyState text={t("booking.noDates")} action={<Button size="small" variant="outlined" onClick={() => go("doctor")}>{t("booking.otherDoctor")}</Button>} />
      : <>
        <Stack direction="row" spacing={1} sx={{ overflowX: "auto", pb: 1, mx: -2, px: 2, scrollbarWidth: "none" }}>
          {current.available_dates.map((day) => {
            const selected = day === selectedDate;
            return <Button key={day} variant={selected ? "contained" : "outlined"} aria-pressed={selected} onClick={() => { if (!selected) { setDate(day); setSlot(null); } }} sx={{ flex: "none", flexDirection: "column", minWidth: 72, py: 1, lineHeight: 1.3, ...(selected ? {} : { borderColor: "divider", color: "text.primary", bgcolor: "background.paper" }) }}>
              <Box component="span" sx={{ fontSize: 12, fontWeight: 500, opacity: .8 }}>{formatIsoDate(day, i18n.language, { weekday: "short" })}</Box>
              <Box component="span" sx={{ whiteSpace: "nowrap" }}>{formatIsoDate(day, i18n.language, { day: "numeric", month: "short" })}</Box>
            </Button>;
          })}
        </Stack>
        {!slotsReady ? <Skeleton variant="rounded" height={160} sx={{ mt: 1.5 }} />
          : slotGroups.length === 0 ? <EmptyState text={t("booking.noSlots")} />
          : slotGroups.map((part) => <Box key={part.key}>
            <SectionTitle>{t(`booking.${part.key}`)}</SectionTitle>
            <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(84px, 1fr))", gap: 1 }}>
              {part.slots.map((item) => {
                const selected = slot?.from === item.from;
                return <Button key={item.from} variant={selected ? "contained" : "outlined"} aria-pressed={selected} onClick={() => { setDate(current.date); setSlot(item); go(details ? "details" : "confirm"); }} sx={{ minHeight: 48, ...(selected ? {} : { borderColor: "divider", color: "text.primary", bgcolor: "background.paper" }) }}>{item.from_time}</Button>;
              })}
            </Box>
          </Box>)}
      </>)}

    {step === "details" && details && <Box component="form" noValidate onSubmit={(event) => { event.preventDefault(); if (details.validate()) go("confirm"); }}>
      {details.content}
      <Box sx={actionBar}><Button type="submit" fullWidth variant="contained" size="large">{t("booking.next")}</Button></Box>
    </Box>}

    {step === "confirm" && service && staff && slot && selectedDate && <>
      <Card sx={{ p: 2 }}>
        <Stack spacing={1.5}>
          <Row label={t("booking.stepService")} value={service.name} onEdit={() => go("service")} />
          <Row label={t("common.doctor")} value={`${staff.fullname}${staff.position ? `, ${staff.position}` : ""}`} onEdit={() => go("doctor")} />
          <Row label={t("booking.when")} value={`${formatIsoDate(selectedDate, i18n.language, { day: "numeric", month: "long", weekday: "long" })}, ${slot.from_time}`} onEdit={() => go("time")} />
          {price !== undefined && <Row label={t("booking.price")} value={formatMoney(price, i18n.language)} />}
        </Stack>
      </Card>
      {details && <Card sx={{ p: 2, mt: 1.5 }}>
        <Stack spacing={1.5}>{details.summary.map((item, i) => <Row key={item.label} label={item.label} value={item.value} onEdit={i === 0 ? () => go("details") : undefined} />)}</Stack>
      </Card>}
      {services.data?.mode === "request" && <Alert severity="info" sx={{ mt: 2 }}>{t("booking.requestNote")}</Alert>}
      {submitError && <Alert severity="error" sx={{ mt: 2 }} action={<Button color="inherit" size="small" onClick={() => { setSlot(null); go("time"); }}>{t("booking.otherTime")}</Button>}>{submitError}</Alert>}
      <Box sx={actionBar}><Button fullWidth variant="contained" size="large" onClick={submit} loading={submitting}>{t(services.data?.mode === "request" ? "booking.requestConfirm" : "booking.confirm")}</Button></Box>
    </>}
  </>;
}

function Row({ label, value, onEdit }: { label: string; value: string; onEdit?: () => void }) {
  const { t } = useTranslation();
  return <Stack direction="row" spacing={1} sx={{ alignItems: "center", justifyContent: "space-between" }}>
    <Box sx={{ minWidth: 0 }}>
      <Typography variant="caption" color="text.secondary">{label}</Typography>
      <Typography sx={{ fontWeight: 600 }}>{value}</Typography>
    </Box>
    {onEdit && <Button size="small" onClick={onEdit} aria-label={`${t("booking.edit")}: ${label}`} sx={{ flex: "none", minHeight: 44 }}>{t("booking.edit")}</Button>}
  </Stack>;
}
