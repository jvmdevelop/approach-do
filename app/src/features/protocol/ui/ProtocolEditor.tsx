import { useEffect, useRef, useState } from "react";
import { Alert, alpha, Box, Button, Chip, Dialog, IconButton, Stack, TextField, Typography } from "@mui/material";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import { useTranslation } from "react-i18next";
import { api } from "../../../shared/api/gateway";
import type { Seeing } from "../../../shared/api/types";
import { errorText } from "../../../shared/ui/states";
import type { DictationKey } from "../../../shared/lib/dictation";
import { DictationPanel } from "./DictationPanel";

const TEMPLATES = {
  consultation: ["complaints", "anamnesis", "exam", "diagnosis", "recommendations", "followUp"],
  ultrasound: ["description", "conclusion", "recommendations"],
  note: ["noteText"],
} as const;

const REQUIRED = ["complaints", "diagnosis", "description", "conclusion", "noteText"] as const;

type Template = keyof typeof TEMPLATES;

const toIso = (value: string) => value.replace(/^(\d{2})\.(\d{2})\.(\d{4})$/, "$3-$2-$1");
const fromIso = (value: string) => value.replace(/^(\d{4})-(\d{2})-(\d{2})$/, "$3.$2.$1");

type ProtocolEditorProps = {
  patientId: number;
  patientName: string;
  seeing?: Seeing;
  onClose: () => void;
  onSaved: () => void;
};

export function ProtocolEditor({ patientId, patientName, seeing, onClose, onSaved }: ProtocolEditorProps) {
  const { t } = useTranslation();
  const [template, setTemplate] = useState<Template>("consultation");
  const [texts, setTexts] = useState<Record<string, string>>(() =>
    Object.fromEntries((seeing?.details ?? []).map((d) => [d.group_name, d.data])),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const names = seeing
    ? seeing.details.map((d) => d.group_name)
    : TEMPLATES[template].map((key) => t(`protocol.${key}`));
  const filled = names.some((name) => texts[name]?.trim());
  const requiredNames = new Set<string>(REQUIRED.map((key) => t(`protocol.${key}`)));
  const dateName = t("protocol.followUp");
  const missing = names.filter((name) => requiredNames.has(name) && !texts[name]?.trim());
  const [dictated, setDictated] = useState<Set<string>>(new Set());
  const dictationKeys = (Object.values(TEMPLATES).flat() as DictationKey[]).filter(
    (key, index, all) => all.indexOf(key) === index && names.includes(t(`protocol.${key}`)),
  );

  function applyDictation(parts: Partial<Record<DictationKey, string>>) {
    const next = { ...texts };
    const touched: string[] = [];
    for (const key of dictationKeys) {
      const value = parts[key];
      if (!value) continue;
      const name = t(`protocol.${key}`);
      next[name] = name === dateName || !next[name]?.trim() ? value : `${next[name].trim()}\n${value}`;
      touched.push(name);
    }
    setTexts(next);
    setDictated(new Set([...dictated, ...touched]));
    return touched;
  }

  const changed = seeing ? seeing.details.some((d) => (texts[d.group_name] ?? "") !== d.data) : filled;

  function requestClose() {
    if (saving) return;
    if (changed) setConfirmClose(true);
    else onClose();
  }

  const closeRef = useRef(requestClose);
  closeRef.current = requestClose;
  useEffect(() => {
    window.history.pushState({ protocol: true }, "");
    const onPop = () => {
      window.history.pushState({ protocol: true }, "");
      closeRef.current();
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  async function save() {
    if (missing.length > 0) {
      setChecked(true);
      return;
    }
    setSaving(true);
    setError(null);
    const sections = names.map((name) => ({ name, text: texts[name] ?? "" }));
    try {
      await (seeing ? api.updateProtocol(seeing.id, sections) : api.createProtocol(patientId, sections));
      onSaved();
    } catch (failure) {
      setError(errorText(failure));
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      fullScreen
      onClose={requestClose}
      slotProps={{ paper: { sx: { borderRadius: 0, bgcolor: "background.default" } } }}
    >
      <Box
        sx={{
          width: "100%",
          maxWidth: 640,
          mx: "auto",
          px: 2,
          pt: "calc(8px + env(safe-area-inset-top))",
          pb: 3,
          flex: 1,
        }}
      >
        <Stack direction="row" spacing={1} sx={{ alignItems: "center", mb: 2 }}>
          <IconButton edge="start" onClick={requestClose} disabled={saving} aria-label={t("common.back")}>
            <CloseRoundedIcon />
          </IconButton>
          <Box sx={{ minWidth: 0 }}>
            <Typography component="h1" sx={{ fontSize: 18, fontWeight: 700, lineHeight: 1.25 }}>
              {t(seeing ? "protocol.edit" : "doctor.newProtocol")}
            </Typography>
            <Typography variant="body2" color="text.secondary" noWrap>
              {patientName}
            </Typography>
          </Box>
        </Stack>
        {!seeing && (
          <Stack direction="row" spacing={1} sx={{ mb: 2, overflowX: "auto" }}>
            {(Object.keys(TEMPLATES) as Template[]).map((key) => (
              <Chip
                key={key}
                clickable
                label={t(`protocol.${key}`)}
                color={template === key ? "primary" : "default"}
                variant={template === key ? "filled" : "outlined"}
                aria-pressed={template === key}
                onClick={() => {
                  setTemplate(key);
                  setChecked(false);
                }}
                sx={{ height: 40, flex: "none" }}
              />
            ))}
          </Stack>
        )}
        {dictationKeys.length > 0 && <DictationPanel keys={dictationKeys} disabled={saving} onApply={applyDictation} />}
        <Stack spacing={2}>
          {names.map((name) =>
            name === dateName ? (
              <TextField
                key={name}
                type="date"
                label={name}
                value={toIso(texts[name] ?? "")}
                onChange={(event) => setTexts({ ...texts, [name]: fromIso(event.target.value) })}
                disabled={saving}
                fullWidth
                helperText={dictated.has(name) ? t("dictation.mark") : undefined}
                slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: new Date().toISOString().slice(0, 10) } }}
              />
            ) : (
              <TextField
                key={name}
                label={name}
                required={requiredNames.has(name)}
                error={checked && missing.includes(name)}
                helperText={
                  checked && missing.includes(name)
                    ? t("auth.required")
                    : dictated.has(name)
                      ? t("dictation.mark")
                      : undefined
                }
                value={texts[name] ?? ""}
                onChange={(event) => setTexts({ ...texts, [name]: event.target.value })}
                disabled={saving}
                multiline
                minRows={2}
                fullWidth
                slotProps={{ htmlInput: { maxLength: 5000 } }}
              />
            ),
          )}
        </Stack>
        {error && (
          <Alert severity="error" sx={{ mt: 2 }}>
            {error}
          </Alert>
        )}
        {confirmClose && (
          <Alert
            severity="warning"
            sx={{ mt: 2 }}
            action={
              <Stack direction="row">
                <Button color="inherit" size="small" onClick={() => setConfirmClose(false)}>
                  {t("protocol.stay")}
                </Button>
                <Button color="inherit" size="small" onClick={onClose}>
                  {t("protocol.discard")}
                </Button>
              </Stack>
            }
          >
            {t("protocol.unsaved")}
          </Alert>
        )}
      </Box>
      <Box
        sx={{
          position: "sticky",
          bottom: 0,
          background: (theme) =>
            `linear-gradient(${alpha(theme.palette.background.default, 0)}, ${theme.palette.background.default} 24px)`,
          px: 2,
          pt: 3,
          pb: "calc(12px + env(safe-area-inset-bottom))",
        }}
      >
        <Box sx={{ maxWidth: 640, mx: "auto" }}>
          {checked && missing.length > 0 && (
            <Typography variant="body2" color="error" sx={{ mb: 1, textAlign: "center" }}>
              {t("protocol.fillRequired")}
            </Typography>
          )}
          <Button fullWidth size="large" variant="contained" onClick={save} loading={saving} disabled={!filled}>
            {t("protocol.save")}
          </Button>
        </Box>
      </Box>
    </Dialog>
  );
}
