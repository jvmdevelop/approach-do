import { useState, type FormEvent } from "react";
import {
  Alert,
  Box,
  Button,
  Checkbox,
  FormControl,
  FormControlLabel,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from "@mui/material";
import { useTranslation } from "react-i18next";
import { errorText } from "../../../shared/ui/states";
import { api } from "../../../shared/api/gateway";
import { isDemoMode } from "../../../shared/api/transport";
import { formatPhoneInput, isValidKzPhone, phoneDigits } from "../../../shared/lib/format";
import { offerPassword } from "../../../shared/lib/passwords";
import { useResource } from "../../../shared/lib/useResource";
import { useSession, type Role } from "../../../entities/session/model/session";
import { loginOf, signIn, type Credentials } from "../model/signIn";
import { AuthHeader } from "./AuthHeader";
import { PasswordField } from "./PasswordField";
import { ConsentNote } from "../../privacy/ui/ConsentNote";

const DEMO_CLINIC = "demo";
const DEMO_PATIENT = "+7 701 000 00 01";
const DEMO_DOCTOR = "isaeva";
const DEMO_MANAGER = "director";
const DEMO_PASSWORD = "demo1234";

export function AuthForm({ onFirstVisit }: { onFirstVisit: () => void }) {
  const { t } = useTranslation();
  const session = useSession();
  const clinics = useResource("clinics", api.clinics);
  const [role, setRole] = useState<Role>("patient");
  const [clinicId, setClinicId] = useState("");
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(true);
  const [touched, setTouched] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [method, setMethod] = useState<"password" | "code">("password");
  const [codeSent, setCodeSent] = useState(false);
  const [code, setCode] = useState("");
  const [demoCode, setDemoCode] = useState<string | null>(null);

  const clinicList = clinics.data ?? [];
  const demoClinic = clinicList.find((item) => item.id === DEMO_CLINIC);
  const clinic = clinicList.find((item) => item.id === clinicId) ?? clinicList[0];
  const identifierError =
    touched &&
    (role === "patient"
      ? !isValidKzPhone(identifier) && t("auth.invalidPhone")
      : !identifier.trim() && t("auth.required"));
  const passwordError = touched && !password && t("auth.required");
  const byCode = method === "code" && Boolean(clinic?.code_login);

  function resetCode() {
    setCodeSent(false);
    setCode("");
    setDemoCode(null);
  }

  function changeRole(next: Role | null) {
    if (!next) return;
    setRole(next);
    setIdentifier("");
    resetCode();
    setTouched(false);
    setError(null);
  }

  async function enter(credentials: Credentials, save: boolean) {
    setPending(true);
    try {
      session.signIn(await signIn(credentials), save);
      return true;
    } catch (failure) {
      setError(errorText(failure));
      return false;
    } finally {
      setPending(false);
    }
  }

  function tryAs(next: Role) {
    if (!demoClinic) return;
    setError(null);
    const identifier = next === "patient" ? DEMO_PATIENT : next === "doctor" ? DEMO_DOCTOR : DEMO_MANAGER;
    void enter({ role: next, clinic: demoClinic, identifier, password: DEMO_PASSWORD }, false);
  }

  async function submitCode() {
    if (!clinic) return;
    const login = loginOf(role, identifier);
    setPending(true);
    try {
      if (!codeSent) {
        const answer = await api.requestCode(clinic.id, role, login);
        setCodeSent(true);
        setDemoCode(answer.demo_code ?? null);
      } else if (code.trim()) {
        session.signIn(await api.verifyCode(clinic.id, role, login, code.trim()), remember);
      }
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setPending(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setTouched(true);
    setError(null);
    const valid = role === "patient" ? isValidKzPhone(identifier) : Boolean(identifier.trim());
    if (byCode) {
      if (valid) await submitCode();
      return;
    }
    if (!clinic || !valid || !password) return;
    if (await enter({ role, clinic, identifier, password }, remember)) {
      offerPassword(role === "patient" ? `+${phoneDigits(identifier)}` : identifier.trim(), password);
    }
  }

  return (
    <Box component="form" noValidate onSubmit={submit} sx={{ width: "100%" }}>
      <Stack spacing={2.25}>
        <AuthHeader />
        {isDemoMode() && (
          <Alert severity="info">
            {t("auth.demo")}
            <br />
            <b>{t("auth.demoHint")}</b>
          </Alert>
        )}
        {demoClinic && (
          <Box sx={{ p: 2, borderRadius: 3, bgcolor: "action.hover" }}>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1.25 }}>
              {t("auth.tryTitle", { clinic: demoClinic.name })}
            </Typography>
            <Stack direction="row" spacing={1.25}>
              <Button fullWidth variant="outlined" disabled={pending} onClick={() => tryAs("patient")}>
                {t("auth.tryPatient")}
              </Button>
              <Button fullWidth variant="outlined" disabled={pending} onClick={() => tryAs("doctor")}>
                {t("auth.tryDoctor")}
              </Button>
            </Stack>
            <Button fullWidth variant="outlined" disabled={pending} onClick={() => tryAs("manager")} sx={{ mt: 1.25 }}>
              {t("auth.tryManager")}
            </Button>
          </Box>
        )}
        <ToggleButtonGroup
          exclusive
          fullWidth
          color="primary"
          value={role}
          onChange={(_, value) => changeRole(value)}
          sx={{ "& .MuiToggleButton-root": { py: 1, textTransform: "none", fontWeight: 600 } }}
        >
          <ToggleButton value="patient">{t("auth.patient")}</ToggleButton>
          <ToggleButton value="doctor">{t("auth.doctor")}</ToggleButton>
          <ToggleButton value="manager">{t("auth.manager")}</ToggleButton>
        </ToggleButtonGroup>
        {clinics.error && !clinics.loading && (
          <Alert
            severity="error"
            action={
              <Button color="inherit" size="small" onClick={clinics.reload}>
                {t("common.retry")}
              </Button>
            }
          >
            {errorText(clinics.error)}
          </Alert>
        )}
        {clinics.loading && !clinics.data && <Alert severity="info">{t("auth.connecting")}</Alert>}
        {clinics.data && clinicList.length === 0 && <Alert severity="warning">{t("errors.unknown_clinic")}</Alert>}
        {clinicList.length > 1 && (
          <FormControl fullWidth>
            <InputLabel id="clinic-label">{t("auth.clinic")}</InputLabel>
            <Select
              labelId="clinic-label"
              label={t("auth.clinic")}
              value={clinic?.id ?? ""}
              onChange={(event) => {
                setClinicId(event.target.value);
                resetCode();
              }}
            >
              {clinicList.map((item) => (
                <MenuItem key={item.id} value={item.id}>
                  {item.name}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
        )}
        {role === "patient" ? (
          <TextField
            fullWidth
            required
            name="phone"
            type="tel"
            inputMode="tel"
            label={t("auth.phone")}
            placeholder={t("auth.phonePlaceholder")}
            autoComplete="username"
            value={identifier}
            onChange={(event) => {
              setIdentifier(formatPhoneInput(event.target.value));
              resetCode();
            }}
            error={Boolean(identifierError)}
            helperText={identifierError}
          />
        ) : (
          <TextField
            fullWidth
            required
            name="username"
            label={t("auth.login")}
            autoComplete="username"
            autoCapitalize="none"
            value={identifier}
            onChange={(event) => {
              setIdentifier(event.target.value);
              resetCode();
            }}
            error={Boolean(identifierError)}
            helperText={identifierError}
          />
        )}
        {clinic?.code_login && (
          <ToggleButtonGroup
            exclusive
            fullWidth
            size="small"
            value={method}
            onChange={(_, value) => {
              if (!value) return;
              setMethod(value);
              setError(null);
              resetCode();
            }}
            sx={{ "& .MuiToggleButton-root": { textTransform: "none" } }}
          >
            <ToggleButton value="password">{t("auth.byPassword")}</ToggleButton>
            <ToggleButton value="code">{t("auth.byCode")}</ToggleButton>
          </ToggleButtonGroup>
        )}
        {!byCode ? (
          <PasswordField value={password} onChange={setPassword} error={passwordError} />
        ) : (
          codeSent && (
            <>
              <Alert severity="info">{demoCode ? t("auth.demoCode", { code: demoCode }) : t("auth.codeSent")}</Alert>
              <TextField
                fullWidth
                name="one-time-code"
                label={t("auth.code")}
                inputMode="numeric"
                autoComplete="one-time-code"
                value={code}
                onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
              />
            </>
          )
        )}
        <Box sx={{ mt: "8px !important", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <FormControlLabel
            sx={{ mr: 0 }}
            control={
              <Checkbox checked={remember} onChange={(event) => setRemember(event.target.checked)} size="small" />
            }
            label={<Typography variant="body2">{t("auth.remember")}</Typography>}
          />
          {role === "patient" && (
            <Button size="small" variant="text" onClick={() => setForgotOpen((value) => !value)}>
              {t("auth.forgot")}
            </Button>
          )}
        </Box>
        {role === "patient" && forgotOpen && <Alert severity="info">{t("auth.forgotText")}</Alert>}
        {error && <Alert severity="error">{error}</Alert>}
        <Button
          type="submit"
          variant="contained"
          size="large"
          disableElevation
          fullWidth
          loading={pending || (clinics.loading && !clinics.data)}
          disabled={!clinic}
          sx={{ mt: 1 }}
        >
          {byCode && !codeSent ? t("auth.getCode") : t("auth.submit")}
        </Button>
        <ConsentNote action="signIn" />
        {role === "patient" && (
          <Button variant="text" onClick={onFirstVisit} sx={{ mt: "8px !important" }}>
            {t("guest.cta")}
          </Button>
        )}
      </Stack>
    </Box>
  );
}
