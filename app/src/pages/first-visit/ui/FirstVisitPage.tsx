import { useEffect, useState, type ReactNode } from "react";
import { Box, Button, Card, FormControl, IconButton, InputLabel, MenuItem, Select, Stack, TextField, ToggleButton, ToggleButtonGroup, Typography } from "@mui/material";
import ArrowBackRoundedIcon from "@mui/icons-material/ArrowBackRounded";
import ContentCopyRoundedIcon from "@mui/icons-material/ContentCopyRounded";
import KeyRoundedIcon from "@mui/icons-material/KeyRounded";
import { useTranslation } from "react-i18next";
import { api } from "../../../shared/api/gateway";
import { ApiFailure, type AppointmentRequest, type RegisterResult } from "../../../shared/api/types";
import { formatIsoDate, formatPhoneInput, isValidKzPhone, phoneDigits } from "../../../shared/lib/format";
import { parseIin } from "../../../shared/lib/iin";
import { useResource } from "../../../shared/lib/useResource";
import { BrandLockup } from "../../../shared/ui/brand/BrandLogo";
import { ErrorState, Spinner } from "../../../shared/ui/states";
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
  const [touched, setTouched] = useState(false);
  const [result, setResult] = useState<RegisterResult | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const info = parseIin(details.iin);
    if (info) setDetails((current) => ({ ...current, dob: current.dob || info.dob, sex: current.sex ?? info.sex }));
  }, [details.iin]);

  const errors = {
    fio: details.fio.trim().split(/\s+/).length < 2,
    iin: !/^\d{12}$/.test(details.iin),
    dob: !/^\d{4}-\d{2}-\d{2}$/.test(details.dob),
    sex: details.sex === null,
    phone: !isValidKzPhone(details.phone),
  };
  const valid = !Object.values(errors).some(Boolean);
  const show = (key: keyof typeof errors) => touched && errors[key];

  async function register(request: AppointmentRequest) {
    setTouched(true);
    if (!valid || !clinic) throw new ApiFailure("invalid_booking");
    const registered = await api.register({ ...request, clinic: clinic.id, fio: details.fio.trim(), dob: details.dob, sex: details.sex as 0 | 1, phone: phoneDigits(details.phone), iin: details.iin });
    setResult(registered);
    return registered.appointment;
  }

  const form = <Card sx={{ p: 2, mt: 2 }}>
    <Typography sx={{ fontWeight: 650, mb: 1.5 }}>{t("guest.yourData")}</Typography>
    <Stack spacing={1.75}>
      <TextField label={t("guest.fio")} value={details.fio} onChange={(e) => setDetails({ ...details, fio: e.target.value })} error={show("fio")} autoComplete="name" fullWidth />
      <TextField label={t("guest.iin")} value={details.iin} onChange={(e) => setDetails({ ...details, iin: e.target.value.replace(/\D/g, "").slice(0, 12) })} error={show("iin")} helperText={show("iin") ? t("errors.invalid_iin") : t("guest.iinHint")} slotProps={{ htmlInput: { inputMode: "numeric" } }} fullWidth />
      <Stack direction="row" spacing={1.5}>
        <TextField label={t("guest.dob")} type="date" value={details.dob} onChange={(e) => setDetails({ ...details, dob: e.target.value })} error={show("dob")} slotProps={{ inputLabel: { shrink: true } }} sx={{ flex: 1 }} />
        <ToggleButtonGroup exclusive value={details.sex} onChange={(_, value) => value !== null && setDetails({ ...details, sex: value })} aria-label={t("guest.sex")} sx={{ flex: 1, outline: show("sex") ? "1px solid" : "none", outlineColor: "error.main" }}>
          <ToggleButton value={1} sx={{ flex: 1 }}>{t("guest.male")}</ToggleButton>
          <ToggleButton value={0} sx={{ flex: 1 }}>{t("guest.female")}</ToggleButton>
        </ToggleButtonGroup>
      </Stack>
      <TextField label={t("guest.phone")} type="tel" value={details.phone} placeholder="+7 700 000 00 00" onChange={(e) => setDetails({ ...details, phone: formatPhoneInput(e.target.value) })} error={show("phone")} helperText={show("phone") ? t("auth.invalidPhone") : " "} autoComplete="tel" fullWidth />
    </Stack>
  </Card>;

  if (result) {
    return <Shell onBack={onBack}>
      <Stack spacing={2} sx={{ alignItems: "center", textAlign: "center", pt: 3 }}>
        <Box sx={{ width: 64, height: 64, borderRadius: "50%", bgcolor: "primary.light", color: "primary.main", display: "grid", placeItems: "center" }}><KeyRoundedIcon fontSize="large" /></Box>
        <Typography variant="h5">{t("guest.passwordTitle")}</Typography>
        <Card sx={{ px: 3, py: 2, display: "flex", alignItems: "center", gap: 1 }}>
          <Typography sx={{ fontFamily: "ui-monospace, monospace", fontSize: 26, fontWeight: 700, letterSpacing: ".08em" }}>{result.password}</Typography>
          <IconButton aria-label={t("guest.copy")} onClick={() => { void navigator.clipboard?.writeText(result.password); setCopied(true); }}><ContentCopyRoundedIcon /></IconButton>
        </Card>
        {copied && <Typography variant="body2" color="success.main">{t("guest.copied")}</Typography>}
        <Typography color="text.secondary" sx={{ maxWidth: 340 }}>{t("guest.passwordText")}</Typography>
        <Typography variant="body2" color="text.secondary">{formatIsoDate(result.appointment.day, i18n.language, { day: "numeric", month: "long", weekday: "long" })}, {result.appointment.time_from}</Typography>
        <Button variant="contained" size="large" fullWidth sx={{ maxWidth: 340 }} onClick={() => session.signIn(result, true)}>{t("guest.continue")}</Button>
      </Stack>
    </Shell>;
  }

  return <Shell onBack={onBack}>
    <Typography variant="h5" component="h1" sx={{ mb: 2 }}>{t("guest.title")}</Typography>
    {clinics.error ? <ErrorState error={clinics.error} onRetry={clinics.reload} /> : !clinics.data ? <Spinner /> : <>
      <Stack direction="row" spacing={1.5} sx={{ mb: 1 }}>
        {clinics.data.length > 1 && <FormControl fullWidth size="small">
          <InputLabel id="fv-clinic">{t("auth.clinic")}</InputLabel>
          <Select labelId="fv-clinic" label={t("auth.clinic")} value={clinic?.id ?? ""} onChange={(e) => { setClinicId(e.target.value); setBranchId(null); }}>
            {clinics.data.map((item) => <MenuItem key={item.id} value={item.id}>{item.name}</MenuItem>)}
          </Select>
        </FormControl>}
        {(branches.data?.length ?? 0) > 1 && <FormControl fullWidth size="small">
          <InputLabel id="fv-branch">{t("common.branch")}</InputLabel>
          <Select labelId="fv-branch" label={t("common.branch")} value={branch?.id ?? ""} onChange={(e) => setBranchId(Number(e.target.value))}>
            {branches.data!.map((item) => <MenuItem key={item.id} value={item.id}>{item.short_name || item.name}</MenuItem>)}
          </Select>
        </FormControl>}
      </Stack>
      {clinic && branch && <BookingWizard key={`${clinic.id}:${branch.id}`} clinic={clinic.id} branchId={branch.id} book={register} onDone={onBack} confirmExtra={form} />}
    </>}
  </Shell>;
}

function Shell({ onBack, children }: { onBack: () => void; children: ReactNode }) {
  const { t } = useTranslation();
  return <Box component="main" sx={{ minHeight: "100dvh", bgcolor: "background.default", px: 2, pt: "calc(12px + env(safe-area-inset-top))", pb: 4 }}>
    <Box sx={{ maxWidth: 560, mx: "auto" }}>
      <Stack direction="row" sx={{ alignItems: "center", gap: 1, mb: 2 }}>
        <IconButton edge="start" onClick={onBack} aria-label={t("common.back")}><ArrowBackRoundedIcon /></IconButton>
        <BrandLockup size={28} />
      </Stack>
      {children}
    </Box>
  </Box>;
}
