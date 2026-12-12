import { useEffect, useRef, useState, type ReactNode } from "react";
import { Box, Button, IconButton, Stack, Typography } from "@mui/material";
import ArrowBackRoundedIcon from "@mui/icons-material/ArrowBackRounded";
import { useTranslation } from "react-i18next";
import { api } from "../../../shared/api/gateway";
import type {
  AppointmentRequest,
  BookingService,
  BookingStaff,
  ClinicId,
  CreatedAppointment,
  Slot,
} from "../../../shared/api/types";
import { formatIsoDate } from "../../../shared/lib/format";
import { invalidate, useResource } from "../../../shared/lib/useResource";
import { LoadingList, errorText } from "../../../shared/ui/states";
import { NO_FILTER } from "../model/catalog";
import type { BookingDetails, BookingPreset, Step } from "../model/types";
import { useBackGesture } from "../model/useBackGesture";
import { ActionBar } from "./ActionBar";
import { BookingDone } from "./BookingDone";
import { ConfirmStep } from "./ConfirmStep";
import { DoctorStep } from "./DoctorStep";
import { ServiceStep } from "./ServiceStep";
import { TimeStep } from "./TimeStep";

export type { BookingDetails, BookingPreset };

type BookingWizardProps = {
  clinic: ClinicId;
  branchId: number | null;
  book: (request: AppointmentRequest) => Promise<CreatedAppointment>;
  onDone: () => void;
  preset?: BookingPreset | null;
  details?: BookingDetails;
  intro?: ReactNode;
  onExit?: () => void;
};

export function BookingWizard({ clinic, branchId, book, onDone, preset, details, intro, onExit }: BookingWizardProps) {
  const { t, i18n } = useTranslation();
  const [step, setStep] = useState<Step>("service");
  const [service, setService] = useState<BookingService | null>(null);
  const [staff, setStaff] = useState<BookingStaff | null>(null);
  const [date, setDate] = useState<string | null>(null);
  const [slot, setSlot] = useState<Slot | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [created, setCreated] = useState<CreatedAppointment | null>(null);
  const [filter, setFilter] = useState(NO_FILTER);
  const [pending, setPending] = useState(preset ?? null);
  const [wanted, setWanted] = useState<string | null>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const steps: Step[] = ["service", "doctor", "time", ...(details ? ["details" as const] : []), "confirm"];
  const index = steps.indexOf(step);

  const services = useResource(branchId ? `${clinic}:booking:services:${branchId}` : null, () =>
    api.bookingServices(clinic, branchId!),
  );
  const doctors = useResource(branchId && service ? `${clinic}:booking:staff:${branchId}:${service.id}` : null, () =>
    api.bookingStaff(clinic, branchId!, [service!.id]),
  );
  const availability = useResource(
    branchId && service && staff
      ? `${clinic}:booking:slots:${branchId}:${service.id}:${staff.id}:${date ?? "first"}`
      : null,
    () => api.availability(clinic, branchId!, [service!.id], staff!.id, date ?? undefined),
  );

  const current =
    availability.data && staff && availability.data.master_id === staff.id ? availability.data : undefined;
  const selectedDate = date ?? current?.date ?? null;

  useEffect(() => {
    if (!pending) return;
    if (!branchId || services.error || doctors.error) {
      setPending(null);
    } else if (!service) {
      const known = services.data?.services.find((item) => item.id === pending.serviceId);
      if (known) setService(known);
      else if (services.data) setPending(null);
    } else if (doctors.data) {
      const known = doctors.data.find((item) => item.id === pending.staffId);
      if (known) setStaff(known);
      if (known && pending.date) {
        setDate(pending.date);
        setWanted(pending.date);
      }
      setStep(known ? "time" : "doctor");
      setPending(null);
    }
  }, [pending, branchId, service, services.data, services.error, doctors.data, doctors.error]);

  useEffect(() => {
    if (!wanted || !current || current.date !== wanted) return;
    setWanted(null);
    if (current.slots.length > 0 || current.available_dates.length === 0) return;
    const days = current.available_dates;
    const target = Date.parse(wanted);
    const nearest = days.reduce((best, day) =>
      Math.abs(Date.parse(day) - target) < Math.abs(Date.parse(best) - target) ? day : best,
    );
    setDate(nearest);
  }, [wanted, current]);

  function go(next: Step) {
    setSubmitError(null);
    setStep(next);
  }

  function reset() {
    go("service");
    setService(null);
    setStaff(null);
    setDate(null);
    setSlot(null);
    setCreated(null);
    setFilter(NO_FILTER);
  }

  function chooseService(next: BookingService) {
    if (next.id !== service?.id) {
      setStaff(null);
      setDate(null);
      setSlot(null);
    }
    setService(next);
    go("doctor");
  }

  function chooseDoctor(next: BookingStaff) {
    if (next.id !== staff?.id) {
      setDate(null);
      setSlot(null);
    }
    setStaff(next);
    go("time");
  }

  function chooseDate(next: string) {
    setDate(next);
    setSlot(null);
  }

  function chooseSlot(day: string | null, next: Slot) {
    setDate(day);
    setSlot(next);
    go(details ? "details" : "confirm");
  }

  function back() {
    if (index === 0) onExit?.();
    else if (!submitting) go(steps[index - 1]);
  }

  useEffect(() => {
    topRef.current?.scrollIntoView({ block: "start" });
  }, [step]);

  useBackGesture(Boolean(onExit), index > 0, back);

  async function submit() {
    if (!branchId || !service || !staff || !slot || !selectedDate) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const result = await book({
        branch_id: branchId,
        master_id: staff.id,
        service_ids: String(service.id),
        day: selectedDate,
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
    return (
      <BookingDone
        service={service}
        staff={staff}
        created={created}
        onDone={() => {
          reset();
          onDone();
        }}
        onAnother={reset}
      />
    );
  }

  if (pending) return <LoadingList rows={3} height={84} />;

  const titles: Record<Step, string> = {
    service: t("booking.chooseService"),
    doctor: t("booking.chooseDoctor"),
    time: t("booking.chooseTime"),
    details: t("guest.yourData"),
    confirm: t("booking.summary"),
  };

  return (
    <>
      <Box ref={topRef} sx={{ scrollMarginTop: 80 }} />
      <Box
        sx={
          onExit
            ? {
                position: "sticky",
                top: 0,
                zIndex: 2,
                mx: -2,
                px: 2,
                pt: "calc(8px + env(safe-area-inset-top))",
                pb: 1.5,
                bgcolor: "background.default",
              }
            : { mb: 1 }
        }
      >
        <Stack direction="row" spacing={1} sx={{ alignItems: "center", minHeight: 48 }}>
          {(index > 0 || onExit) && (
            <IconButton onClick={back} disabled={submitting} aria-label={t("common.back")} edge="start">
              <ArrowBackRoundedIcon />
            </IconButton>
          )}
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="caption" color="text.secondary" component="p">
              {t("booking.stepOf", { step: index + 1, total: steps.length })}
            </Typography>
            <Typography component="h1" sx={{ fontSize: 18, fontWeight: 700, lineHeight: 1.25 }}>
              {titles[step]}
            </Typography>
          </Box>
        </Stack>
        <Stack direction="row" spacing={0.75} aria-hidden sx={{ mt: 1 }}>
          {steps.map((key, i) => (
            <Box
              key={key}
              sx={{ flex: 1, height: 4, borderRadius: 2, bgcolor: i <= index ? "primary.main" : "divider" }}
            />
          ))}
        </Stack>
      </Box>

      {step !== "service" && step !== "confirm" && service && (
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
          {[
            service.name,
            step !== "doctor" && staff?.fullname,
            step === "details" &&
              selectedDate &&
              slot &&
              `${formatIsoDate(selectedDate, i18n.language)}, ${slot.from_time}`,
          ]
            .filter(Boolean)
            .join(" · ")}
        </Typography>
      )}

      {step === "service" && (
        <>
          {intro}
          <ServiceStep services={services} filter={filter} onFilter={setFilter} onSelect={chooseService} />
        </>
      )}

      {step === "doctor" && service && <DoctorStep doctors={doctors} onSelect={chooseDoctor} />}

      {step === "time" && service && staff && (
        <TimeStep
          availability={availability}
          current={current}
          date={date}
          slot={slot}
          onDate={chooseDate}
          onSlot={chooseSlot}
          onOtherDoctor={() => go("doctor")}
        />
      )}

      {step === "details" && details && (
        <Box
          component="form"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (details.validate()) go("confirm");
          }}
        >
          {details.content}
          <ActionBar sticky={Boolean(onExit)}>
            <Button type="submit" fullWidth variant="contained" size="large">
              {t("booking.next")}
            </Button>
          </ActionBar>
        </Box>
      )}

      {step === "confirm" && service && staff && slot && selectedDate && (
        <ConfirmStep
          service={service}
          staff={staff}
          date={selectedDate}
          slot={slot}
          details={details}
          request={services.data?.mode === "request"}
          submitting={submitting}
          error={submitError}
          sticky={Boolean(onExit)}
          onEdit={go}
          onOtherTime={() => {
            setSlot(null);
            go("time");
          }}
          onSubmit={submit}
        />
      )}
    </>
  );
}
