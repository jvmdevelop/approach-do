import { useRef, useState, type ReactNode } from "react";
import {
  Box,
  Button,
  Card,
  FormControl,
  IconButton,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from "@mui/material";
import ArrowBackRoundedIcon from "@mui/icons-material/ArrowBackRounded";
import ContentCopyRoundedIcon from "@mui/icons-material/ContentCopyRounded";
import KeyRoundedIcon from "@mui/icons-material/KeyRounded";
import { useTranslation } from "react-i18next";
import { api } from "../../../shared/api/gateway";
import { ApiFailure, type AppointmentRequest, type RegisterResult } from "../../../shared/api/types";
import { formatIsoDate, formatPhoneInput, isValidKzPhone, phoneDigits } from "../../../shared/lib/format";
import { canSavePassword, savePassword, type SaveOutcome } from "../../../shared/lib/passwords";
import { dobMatchesIin, iinProblem, parseIin } from "../../../shared/lib/iin";
import { ConsentNote } from "../../../features/privacy/ui/ConsentNote";
import { useResource } from "../../../shared/lib/useResource";
import { EmptyState, ErrorState, Spinner } from "../../../shared/ui/states";
import { useSession } from "../../../entities/session/model/session";
import { BookingWizard } from "../../../features/booking/ui/BookingWizard";

type Details = { fio: string; dob: string; sex: 0 | 1 | null; phone: string; iin: string };

export function FirstVisitPage({ onBack }: { onBack: () => void }) {
  const { t, i18n } = useTranslation();
  const session = useSession();
  const clinics = useResource("clinics", api.clinics);
  const [clinicId, setClinicId] = useState("");
  const clinic = (clinics.data ?? []).find((item) => item.id === clinicId) ?? clinics.data?.[0];
  const branches = useResource(clinic ? `${clinic.id}:branches` : null, () => api.branches(clinic!.id));
  const [branchId, setBranchId] = useState<number | null>(null);
  const branch = branches.data?.find((item) => item.id === branchId) ?? branches.data?.[0];
  const [details, setDetails] = useState<Details>({ fio: "", dob: "", sex: null, phone: "", iin: "" });
  const [touched, setTouched] = useState<Partial<Record<keyof Details, boolean>>>({});
  const [manual, setManual] = useState(false);
  const formRef = useRef<HTMLDivElement>(null);
  const [result, setResult] = useState<RegisterResult | null>(null);
  const [saved, setSaved] = useState<SaveOutcome | null>(null);
  const [copied, setCopied] = useState(false);

  const iinIssue = iinProblem(details.iin);
  const iinInfo = parseIin(details.iin);
  const askPersonal = manual || (!iinIssue && !iinInfo);

  function changeIin(value: string) {
    const iin = value.replace(/\D/g, "").slice(0, 12);
    const info = parseIin(iin);
    if (iin.length === 12) setTouched((current) => ({ ...current, iin: true }));
    if (info) setManual(false);
    setDetails((current) => ({ ...current, iin, ...(info && { dob: info.dob, sex: info.sex }) }));
  }

  const errors = {
    fio: details.fio.trim().split(/\s+/).length < 2,
    iin: iinIssue !== null,
    dob: iinIssue ? !details.dob : !dobMatchesIin(details.iin, details.dob),
    sex: details.sex === null,
    phone: !isValidKzPhone(details.phone),
  };
  const valid = !Object.values(errors).some(Boolean);
  const show = (key: keyof typeof errors) => Boolean(touched[key]) && errors[key];
  const blur = (key: keyof Details) => () => {
    if (details[key]) setTouched((current) => ({ ...current, [key]: true }));
  };

  function validate() {
    setTouched({ fio: true, dob: true, sex: true, phone: true, iin: true });
    if (valid) return true;
    if ((errors.dob || errors.sex) && !errors.iin) setManual(true);
    const field = (["phone", "iin", "dob", "sex", "fio"] as const).find((key) => errors[key]);
    requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>(`[data-field="${field}"]`)?.focus());
    return false;
  }

  async function register(request: AppointmentRequest) {
    if (!valid || !clinic) throw new ApiFailure("invalid_booking");
    const registered = await api.register({
      ...request,
      clinic: clinic.id,
      fio: details.fio.trim(),
      dob: details.dob,
      sex: details.sex as 0 | 1,
      phone: phoneDigits(details.phone),
      iin: details.iin,
    });
    setResult(registered);
    if (canSavePassword()) void savePassword(`+${phoneDigits(details.phone)}`, registered.password).then(setSaved);
    return registered.appointment;
  }

  const personal =
    details.dob && details.sex !== null
      ? `${formatIsoDate(details.dob, i18n.language, { day: "numeric", month: "long", year: "numeric" })}, ${t(details.sex === 1 ? "guest.male" : "guest.female").toLowerCase()}`
      : "";

  const form = (
    <Card ref={formRef} sx={{ p: 2 }}>
      <Stack spacing={1.5}>
        <TextField
          label={t("guest.phone")}
          type="tel"
          value={details.phone}
          placeholder="+7 700 000 00 00"
          onChange={(e) => setDetails({ ...details, phone: formatPhoneInput(e.target.value) })}
          onBlur={blur("phone")}
          error={show("phone")}
          helperText={show("phone") ? t("auth.invalidPhone") : t("guest.phoneHint")}
          autoComplete="tel"
          slotProps={{ htmlInput: { "data-field": "phone", enterKeyHint: "next" } }}
          fullWidth
        />
        <TextField
          label={t("guest.iin")}
          value={details.iin}
          onChange={(e) => changeIin(e.target.value)}
          onBlur={blur("iin")}
          error={show("iin")}
          helperText={show("iin") && iinIssue ? t(`guest.${iinIssue}`) : t("guest.iinHint")}
          autoComplete="off"
          slotProps={{ htmlInput: { "data-field": "iin", inputMode: "numeric", enterKeyHint: "next" } }}
          fullWidth
        />
        {iinInfo && !askPersonal && (
          <Stack
            direction="row"
            sx={{
              alignItems: "center",
              justifyContent: "space-between",
              pl: 1.75,
              bgcolor: "primary.light",
              borderRadius: 3,
            }}
          >
            <Typography variant="body2" sx={{ fontWeight: 600 }}>
              {personal}
            </Typography>
            <Button size="small" onClick={() => setManual(true)} sx={{ minHeight: 44 }}>
              {t("booking.edit")}
            </Button>
          </Stack>
        )}
        {askPersonal && (
          <>
            <TextField
              label={t("guest.dob")}
              type="date"
              value={details.dob}
              onChange={(e) => setDetails({ ...details, dob: e.target.value })}
              onBlur={blur("dob")}
              error={show("dob")}
              helperText={show("dob") ? t(details.dob ? "errors.invalid_dob" : "auth.required") : undefined}
              slotProps={{ inputLabel: { shrink: true }, htmlInput: { "data-field": "dob" } }}
              fullWidth
            />
            <Box>
              <ToggleButtonGroup
                exclusive
                fullWidth
                value={details.sex}
                onChange={(_, value) => value !== null && setDetails({ ...details, sex: value })}
                aria-label={t("guest.sex")}
              >
                <ToggleButton data-field="sex" value={1}>
                  {t("guest.male")}
                </ToggleButton>
                <ToggleButton value={0}>{t("guest.female")}</ToggleButton>
              </ToggleButtonGroup>
              {show("sex") && (
                <Typography variant="caption" color="error">
                  {t("guest.chooseSex")}
                </Typography>
              )}
            </Box>
          </>
        )}
        <TextField
          label={t("guest.fio")}
          value={details.fio}
          onChange={(e) => setDetails({ ...details, fio: e.target.value })}
          onBlur={blur("fio")}
          error={show("fio")}
          helperText={show("fio") ? t("guest.fioError") : t("guest.fioHint")}
          autoComplete="name"
          autoCapitalize="words"
          slotProps={{ htmlInput: { "data-field": "fio", enterKeyHint: "done" } }}
          fullWidth
        />
        <ConsentNote action="book" />
      </Stack>
    </Card>
  );

  if (result) {
    return (
      <Shell>
        <Stack
          spacing={2}
          sx={{ alignItems: "center", textAlign: "center", pt: "calc(40px + env(safe-area-inset-top))" }}
        >
          <Box
            sx={{
              width: 64,
              height: 64,
              borderRadius: "50%",
              bgcolor: "primary.light",
              color: "primary.main",
              display: "grid",
              placeItems: "center",
            }}
          >
            <KeyRoundedIcon fontSize="large" />
          </Box>
          <Typography variant="h5">
            {t(result.appointment.request ? "guest.requestTitle" : "guest.passwordTitle")}
          </Typography>
          <Card sx={{ px: 3, py: 2 }}>
            <Typography variant="body2" color="text.secondary">
              {details.phone}
            </Typography>
            <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
              <Typography
                sx={{ fontFamily: "ui-monospace, monospace", fontSize: 26, fontWeight: 700, letterSpacing: ".08em" }}
              >
                {result.password}
              </Typography>
              <IconButton
                aria-label={t("guest.copy")}
                onClick={() => {
                  void navigator.clipboard?.writeText(result.password);
                  setCopied(true);
                }}
              >
                <ContentCopyRoundedIcon />
              </IconButton>
            </Stack>
          </Card>
          {copied && (
            <Typography variant="body2" color="success.main">
              {t("guest.copied")}
            </Typography>
          )}
          {canSavePassword() &&
            (saved === "saved" ? (
              <Typography variant="body2" color="success.main">
                {t("guest.saved")}
              </Typography>
            ) : (
              <>
                {saved === "unavailable" && (
                  <Typography variant="body2" color="error">
                    {t("guest.saveFailed")}
                  </Typography>
                )}
                <Button
                  variant="outlined"
                  fullWidth
                  sx={{ maxWidth: 340, minHeight: 48 }}
                  onClick={() => void savePassword(`+${phoneDigits(details.phone)}`, result.password).then(setSaved)}
                >
                  {t("guest.savePassword")}
                </Button>
              </>
            ))}
          <Typography color="text.secondary" sx={{ maxWidth: 340 }}>
            {t("guest.passwordText")}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {formatIsoDate(result.appointment.day, i18n.language, { day: "numeric", month: "long", weekday: "long" })},{" "}
            {result.appointment.time_from}
          </Typography>
          <Button
            variant="contained"
            size="large"
            fullWidth
            sx={{ maxWidth: 340 }}
            onClick={() => session.signIn(result, true)}
          >
            {t("guest.continue")}
          </Button>
        </Stack>
      </Shell>
    );
  }

  const intro =
    (clinics.data?.length ?? 0) > 1 || (branches.data?.length ?? 0) > 1 ? (
      <Stack direction="row" spacing={1.5} sx={{ pt: 1, mb: 1.5 }}>
        {(clinics.data?.length ?? 0) > 1 && (
          <FormControl fullWidth size="small">
            <InputLabel id="fv-clinic">{t("auth.clinic")}</InputLabel>
            <Select
              labelId="fv-clinic"
              label={t("auth.clinic")}
              value={clinic?.id ?? ""}
              onChange={(e) => {
                setClinicId(e.target.value);
                setBranchId(null);
              }}
            >
              {clinics.data!.map((item) => (
                <MenuItem key={item.id} value={item.id}>
                  {item.name}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
        )}
        {(branches.data?.length ?? 0) > 1 && (
          <FormControl fullWidth size="small">
            <InputLabel id="fv-branch">{t("common.branch")}</InputLabel>
            <Select
              labelId="fv-branch"
              label={t("common.branch")}
              value={branch?.id ?? ""}
              onChange={(e) => setBranchId(Number(e.target.value))}
            >
              {branches.data!.map((item) => (
                <MenuItem key={item.id} value={item.id}>
                  {item.short_name || item.name}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
        )}
      </Stack>
    ) : null;
  const failed = clinics.error ? clinics : branches.error ? branches : null;
  const loading = !clinics.data || (Boolean(clinic) && !branches.data);

  if (clinic && branch && !failed) {
    return (
      <Shell>
        <BookingWizard
          key={`${clinic.id}:${branch.id}`}
          clinic={clinic.id}
          branchId={branch.id}
          book={register}
          onDone={onBack}
          onExit={onBack}
          intro={intro}
          details={{
            content: form,
            validate,
            summary: [
              { label: t("common.patient"), value: details.fio.trim() },
              { label: t("guest.dob"), value: personal },
              { label: t("guest.phone"), value: details.phone },
            ],
          }}
        />
      </Shell>
    );
  }

  return (
    <Shell onBack={onBack}>
      {failed ? (
        <ErrorState error={failed.error} onRetry={failed.reload} />
      ) : loading ? (
        <Spinner />
      ) : (
        <EmptyState text={t("booking.noServices")} />
      )}
    </Shell>
  );
}

function Shell({ onBack, children }: { onBack?: () => void; children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <Box
      component="main"
      sx={{
        minHeight: "100dvh",
        bgcolor: "background.default",
        px: 2,
        pt: onBack ? "calc(8px + env(safe-area-inset-top))" : 0,
        pb: 3,
      }}
    >
      <Box sx={{ maxWidth: 560, mx: "auto" }}>
        {onBack && (
          <IconButton edge="start" onClick={onBack} aria-label={t("common.back")}>
            <ArrowBackRoundedIcon />
          </IconButton>
        )}
        {children}
      </Box>
    </Box>
  );
}
