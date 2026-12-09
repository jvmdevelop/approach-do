import { useMemo, useState } from "react";
import { Alert, Avatar, Box, Button, Card, CardActionArea, Chip, IconButton, Rating, Stack, Step, StepLabel, Stepper, Typography } from "@mui/material";
import ArrowBackRoundedIcon from "@mui/icons-material/ArrowBackRounded";
import CheckCircleRoundedIcon from "@mui/icons-material/CheckCircleRounded";
import ChevronRightRoundedIcon from "@mui/icons-material/ChevronRightRounded";
import { useTranslation } from "react-i18next";
import { myDoc } from "../../../shared/api/mydoc";
import type { BookingService, BookingStaff, CreatedAppointment, Slot } from "../../../shared/api/types";
import { formatIsoDate, formatMoney, initials } from "../../../shared/lib/format";
import { invalidate, useResource } from "../../../shared/lib/useResource";
import { EmptyState, ErrorState, LoadingList, SectionTitle, errorText } from "../../../shared/ui/states";
import { useActiveSession } from "../../../entities/session/model/session";

type Step = 0 | 1 | 2 | 3;

const SOURCE_HINT = /прилож|mobile|app|mydoc|онлайн|online/i;

export function BookingWizard({ onDone }: { onDone: () => void }) {
  const { t, i18n } = useTranslation();
  const { session } = useActiveSession();
  const clinic = session.clinic.id;
  const branchId = session.branchId;
  const [step, setStep] = useState<Step>(0);
  const [service, setService] = useState<BookingService | null>(null);
  const [staff, setStaff] = useState<BookingStaff | null>(null);
  const [date, setDate] = useState<string | null>(null);
  const [slot, setSlot] = useState<Slot | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [created, setCreated] = useState<CreatedAppointment | null>(null);

  const services = useResource(branchId ? `${clinic}:booking:services:${branchId}` : null, () => myDoc.bookingServices(clinic, branchId!));
  const doctors = useResource(branchId && service ? `${clinic}:booking:staff:${branchId}:${service.id}` : null, () => myDoc.bookingStaff(clinic, branchId!, [service!.id]));
  const availability = useResource(branchId && service && staff ? `${clinic}:booking:slots:${branchId}:${service.id}:${staff.id}:${date ?? "first"}` : null,
    () => myDoc.availability(clinic, branchId!, [service!.id], staff!.id, date ?? undefined));

  const grouped = useMemo(() => {
    const data = services.data;
    if (!data) return [];
    return data.categories.map((category) => ({ category, items: data.services.filter((s) => s.cat_id === category.id) }))
      .concat([{ category: { id: -1, name: "", branch_id: 0 }, items: data.services.filter((s) => !data.categories.some((c) => c.id === s.cat_id)) }])
      .filter((group) => group.items.length > 0);
  }, [services.data]);

  function reset() {
    setStep(0); setService(null); setStaff(null); setDate(null); setSlot(null); setCreated(null); setSubmitError(null);
  }

  function back() {
    setSubmitError(null);
    if (step === 3) setStep(2);
    else if (step === 2) { setStep(1); setDate(null); setSlot(null); }
    else if (step === 1) { setStep(0); setStaff(null); }
  }

  async function submit() {
    if (!branchId || !service || !staff || !slot || !availability.data?.date) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const [countries, sources] = await Promise.all([
        myDoc.countries(clinic, "KZ"),
        myDoc.patientSources(clinic),
      ]);
      const source = sources.find((item) => SOURCE_HINT.test(item.name)) ?? sources[0];
      if (!countries[0] || !source) throw new Error("MyDoc: country / patient source not configured");
      const result = await myDoc.createAppointment(clinic, {
        branch_id: branchId, master_id: staff.id, service_ids: String(service.id), day: availability.data.date,
        time_from: slot.from_time.padStart(5, "0"), country_id: countries[0].id, source: source.id, cl_id: session.personId,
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
      <Typography variant="h5" sx={{ fontWeight: 700 }}>{t("booking.success")}</Typography>
      <Typography color="text.secondary">{formatIsoDate(created.day, i18n.language, { day: "numeric", month: "long", weekday: "long" })}, {created.time_from}</Typography>
      <Typography sx={{ fontWeight: 600 }}>{service.name}</Typography>
      <Typography color="text.secondary">{staff.fullname}</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 320 }}>{t("booking.successText")}</Typography>
      <Stack spacing={1} sx={{ width: "100%", maxWidth: 320, pt: 2 }}>
        <Button variant="contained" disableElevation size="large" onClick={() => { reset(); onDone(); }}>{t("booking.toVisits")}</Button>
        <Button onClick={reset}>{t("booking.another")}</Button>
      </Stack>
    </Stack>;
  }

  const steps = [t("booking.stepService"), t("booking.stepDoctor"), t("booking.stepTime"), t("booking.stepConfirm")];

  return <>
    <Stack direction="row" spacing={1} sx={{ alignItems: "center", mb: 1 }}>
      {step > 0 && <IconButton onClick={back} aria-label={t("common.back")} edge="start"><ArrowBackRoundedIcon /></IconButton>}
      <Stepper activeStep={step} alternativeLabel sx={{ flex: 1, "& .MuiStepLabel-label": { fontSize: 11, mt: "4px !important" } }}>
        {steps.map((label) => <Step key={label}><StepLabel>{label}</StepLabel></Step>)}
      </Stepper>
    </Stack>

    {step === 0 && <>
      <SectionTitle>{t("booking.chooseService")}</SectionTitle>
      {services.error ? <ErrorState error={services.error} onRetry={services.reload} />
        : !services.data ? <LoadingList rows={4} height={64} />
        : grouped.length === 0 ? <EmptyState text={t("booking.noServices")} />
        : <Stack spacing={2.5}>{grouped.map(({ category, items }) => <Box key={category.id}>
          {category.name && <Typography variant="overline" color="text.secondary" sx={{ fontWeight: 700, letterSpacing: ".06em" }}>{category.name}</Typography>}
          <Stack spacing={1}>{items.map((item) => <Card key={item.id} >
            <CardActionArea onClick={() => { setService(item); setStep(1); }} sx={{ p: 1.75, display: "flex", gap: 1.5, justifyContent: "space-between" }}>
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

    {step === 1 && service && <>
      <SectionTitle>{t("booking.chooseDoctor")}</SectionTitle>
      <Typography variant="body2" color="text.secondary" sx={{ mt: -0.5, mb: 1.5 }}>{service.name}</Typography>
      {doctors.error ? <ErrorState error={doctors.error} onRetry={doctors.reload} />
        : !doctors.data ? <LoadingList rows={3} height={72} />
        : doctors.data.length === 0 ? <EmptyState text={t("booking.noDoctors")} />
        : <Stack spacing={1}>{doctors.data.map((doctor) => <Card key={doctor.id} >
          <CardActionArea onClick={() => { setStaff(doctor); setStep(2); }} sx={{ p: 1.75, display: "flex", gap: 1.5, justifyContent: "flex-start" }}>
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

    {step === 2 && service && staff && <>
      <SectionTitle>{t("booking.chooseTime")}</SectionTitle>
      <Typography variant="body2" color="text.secondary" sx={{ mt: -0.5, mb: 1.5 }}>{staff.fullname} · {service.name}</Typography>
      {availability.error ? <ErrorState error={availability.error} onRetry={availability.reload} />
        : !availability.data ? <LoadingList rows={2} height={56} />
        : <>
          <Stack direction="row" spacing={1} sx={{ overflowX: "auto", pb: 1, mx: -2, px: 2, scrollbarWidth: "none" }}>
            {availability.data.available_dates.map((day) => {
              const selected = day === availability.data!.date;
              return <Chip key={day} clickable color={selected ? "primary" : "default"} variant={selected ? "filled" : "outlined"} onClick={() => { setDate(day); setSlot(null); }}
                label={formatIsoDate(day, i18n.language)} sx={{ height: 40, borderRadius: 2.5, fontWeight: 600, flex: "none" }} />;
            })}
          </Stack>
          {availability.data.slots.length === 0 ? <EmptyState text={t("booking.noSlots")} />
            : <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(84px, 1fr))", gap: 1, mt: 1.5 }}>
              {availability.data.slots.map((item) => <Button key={item.from} variant={slot?.from === item.from ? "contained" : "outlined"} disableElevation onClick={() => { setSlot(item); setStep(3); }} sx={{ py: 1.1, borderRadius: 2, fontWeight: 650 }}>{item.from_time}</Button>)}
            </Box>}
        </>}
    </>}

    {step === 3 && service && staff && slot && availability.data?.date && <>
      <SectionTitle>{t("booking.summary")}</SectionTitle>
      <Card sx={{ p: 2 }}>
        <Stack spacing={1.5}>
          <Row label={t("booking.stepService")} value={service.name} />
          <Row label={t("common.doctor")} value={`${staff.fullname}${staff.position ? `, ${staff.position}` : ""}`} />
          <Row label={t("booking.when")} value={`${formatIsoDate(availability.data.date, i18n.language, { day: "numeric", month: "long", weekday: "long" })}, ${slot.from_time}`} />
          <Row label={t("booking.price")} value={formatMoney(staff.cost ?? service.cost, i18n.language)} />
        </Stack>
      </Card>
      {submitError && <Alert severity="error" sx={{ mt: 2, borderRadius: 2 }}>{submitError}</Alert>}
      <Button fullWidth variant="contained" size="large" disableElevation onClick={submit} loading={submitting} sx={{ mt: 2.5, py: 1.35 }}>{t("booking.confirm")}</Button>
    </>}
  </>;
}

function Row({ label, value }: { label: string; value: string }) {
  return <Box>
    <Typography variant="caption" color="text.secondary">{label}</Typography>
    <Typography sx={{ fontWeight: 600 }}>{value}</Typography>
  </Box>;
}
