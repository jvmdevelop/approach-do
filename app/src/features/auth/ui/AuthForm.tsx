import { useState, type FormEvent } from "react";
import { Alert, Box, Button, Checkbox, FormControl, FormControlLabel, IconButton, InputAdornment, InputLabel, MenuItem, Select, Stack, TextField, ToggleButton, ToggleButtonGroup, Typography } from "@mui/material";
import VisibilityOffOutlinedIcon from "@mui/icons-material/VisibilityOffOutlined";
import VisibilityOutlinedIcon from "@mui/icons-material/VisibilityOutlined";
import SettingsOutlinedIcon from "@mui/icons-material/SettingsOutlined";
import { SettingsSheet } from "../../settings/ui/SettingsSheet";
import { useTranslation } from "react-i18next";
import { BrandLockup } from "../../../shared/ui/brand/BrandLogo";
import { LanguageSelect } from "../../../shared/ui/LanguageSelect";
import { errorText } from "../../../shared/ui/states";
import { api } from "../../../shared/api/gateway";
import { isDemoMode } from "../../../shared/api/transport";
import { formatPhoneInput, isValidKzPhone, phoneDigits } from "../../../shared/lib/format";
import { offerPassword } from "../../../shared/lib/passwords";
import { useResource } from "../../../shared/lib/useResource";
import { useSession, type Role } from "../../../entities/session/model/session";
import { signIn } from "../model/signIn";

export function AuthForm({ onFirstVisit }: { onFirstVisit: () => void }) {
  const { t } = useTranslation();
  const session = useSession();
  const clinics = useResource("clinics", api.clinics);
  const [role, setRole] = useState<Role>("patient");
  const [clinicId, setClinicId] = useState("");
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(true);
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [touched, setTouched] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [forgotOpen, setForgotOpen] = useState(false);

  const clinicList = clinics.data ?? [];
  const clinic = clinicList.find((item) => item.id === clinicId) ?? clinicList[0];
  const identifierError = touched && (role === "patient" ? !isValidKzPhone(identifier) && t("auth.invalidPhone") : !identifier.trim() && t("auth.required"));
  const passwordError = touched && !password && t("auth.required");

  function changeRole(next: Role | null) {
    if (!next) return;
    setRole(next);
    setIdentifier("");
    setTouched(false);
    setError(null);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setTouched(true);
    setError(null);
    const valid = role === "patient" ? isValidKzPhone(identifier) : Boolean(identifier.trim());
    if (!clinic || !valid || !password) return;
    setPending(true);
    try {
      session.signIn(await signIn({ role, clinic, identifier, password }), remember);
      offerPassword(role === "patient" ? `+${phoneDigits(identifier)}` : identifier.trim(), password);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setPending(false);
    }
  }

  return <Box component="form" noValidate onSubmit={submit} sx={{ width: "100%" }}>
    <Stack spacing={2.25}>
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 2 }}>
        <Typography component="h1" aria-label="MyDoc" sx={{ m: 0, display: "flex" }}><BrandLockup size={34} /></Typography>
        <Box sx={{ display: "flex", gap: .5, alignItems: "center" }}>
          <LanguageSelect />
          <IconButton onClick={() => setSettingsOpen(true)} aria-label={t("settings.open")}><SettingsOutlinedIcon /></IconButton>
        </Box>
      </Box>
      <SettingsSheet open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <Typography component="h2" variant="h5" sx={{ pt: 2, fontWeight: 650, letterSpacing: "-.035em" }}>{t("auth.title")}</Typography>
      {isDemoMode() && <Alert severity="info">{t("auth.demo")}<br /><b>{t("auth.demoHint")}</b></Alert>}
      <ToggleButtonGroup exclusive fullWidth color="primary" value={role} onChange={(_, value) => changeRole(value)} sx={{ "& .MuiToggleButton-root": { py: 1, textTransform: "none", fontWeight: 600 } }}>
        <ToggleButton value="patient">{t("auth.patient")}</ToggleButton>
        <ToggleButton value="doctor">{t("auth.doctor")}</ToggleButton>
      </ToggleButtonGroup>
      {clinics.error && <Alert severity="error">{errorText(clinics.error)}</Alert>}
      {clinics.data && clinicList.length === 0 && <Alert severity="warning">{t("errors.unknown_clinic")}</Alert>}
      {clinicList.length > 1 && <FormControl fullWidth>
        <InputLabel id="clinic-label">{t("auth.clinic")}</InputLabel>
        <Select labelId="clinic-label" label={t("auth.clinic")} value={clinic?.id ?? ""} onChange={(event) => setClinicId(event.target.value)}>
          {clinicList.map((item) => <MenuItem key={item.id} value={item.id}>{item.name}</MenuItem>)}
        </Select>
      </FormControl>}
      {role === "patient"
        ? <TextField fullWidth required name="phone" type="tel" inputMode="tel" label={t("auth.phone")} placeholder={t("auth.phonePlaceholder")} autoComplete="username" value={identifier} onChange={(event) => setIdentifier(formatPhoneInput(event.target.value))} error={Boolean(identifierError)} helperText={identifierError || " "} />
        : <TextField fullWidth required name="username" label={t("auth.login")} autoComplete="username" autoCapitalize="none" value={identifier} onChange={(event) => setIdentifier(event.target.value)} error={Boolean(identifierError)} helperText={identifierError || " "} />}
      <TextField fullWidth required name="password" type={passwordVisible ? "text" : "password"} label={t("auth.password")} autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} error={Boolean(passwordError)} helperText={passwordError || " "} sx={{ mt: "0 !important" }}
        slotProps={{ input: { endAdornment: <InputAdornment position="end"><IconButton edge="end" onClick={() => setPasswordVisible((value) => !value)} aria-label={passwordVisible ? t("auth.hidePassword") : t("auth.showPassword")}>{passwordVisible ? <VisibilityOffOutlinedIcon fontSize="small" /> : <VisibilityOutlinedIcon fontSize="small" />}</IconButton></InputAdornment> } }} />
      <Box sx={{ mt: "0 !important", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <FormControlLabel sx={{ mr: 0 }} control={<Checkbox checked={remember} onChange={(event) => setRemember(event.target.checked)} size="small" />} label={<Typography variant="body2">{t("auth.remember")}</Typography>} />
        {role === "patient" && <Button size="small" variant="text" onClick={() => setForgotOpen((value) => !value)}>{t("auth.forgot")}</Button>}
      </Box>
      {role === "patient" && forgotOpen && <Alert severity="info">{t("auth.forgotText")}</Alert>}
      {error && <Alert severity="error">{error}</Alert>}
      <Button type="submit" variant="contained" size="large" disableElevation fullWidth loading={pending} disabled={!clinic} sx={{ mt: 1 }}>{t("auth.submit")}</Button>
      {role === "patient" && <Button variant="text" onClick={onFirstVisit} sx={{ mt: "8px !important" }}>{t("guest.cta")}</Button>}
    </Stack>
  </Box>;
}
