import { useState } from "react";
import { Alert, Box, Button, Chip, Collapse, Stack, TextField, Typography } from "@mui/material";
import MicNoneRoundedIcon from "@mui/icons-material/MicNoneRounded";
import AutoAwesomeRoundedIcon from "@mui/icons-material/AutoAwesomeRounded";
import { useTranslation } from "react-i18next";
import { api } from "../../../shared/api/gateway";
import type { AiProtocol } from "../../../shared/api/types";
import { splitDictation, type DictationKey } from "../../../shared/lib/dictation";
import { useAiEnabled } from "../../ai/ui/useAiEnabled";

type Parts = Partial<Record<DictationKey, string>>;

type DictationPanelProps = {
  keys: readonly DictationKey[];
  disabled?: boolean;
  onApply: (parts: Parts) => string[];
};

export function DictationPanel({ keys, disabled, onApply }: DictationPanelProps) {
  const { t } = useTranslation();
  const ai = useAiEnabled();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [filled, setFilled] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [fallback, setFallback] = useState(false);
  const [icd, setIcd] = useState<AiProtocol["icd"]>([]);

  function finish(parts: Parts) {
    const names = onApply(parts);
    setFilled(names);
    if (names.length > 0) setText("");
  }

  async function apply() {
    setFallback(false);
    setIcd([]);
    if (!ai) {
      finish(splitDictation(text, keys));
      return;
    }
    setBusy(true);
    try {
      const result = await api.aiProtocol(
        text,
        keys.map((key) => t(`protocol.${key}`)),
      );
      const parts: Parts = {};
      for (const key of keys) {
        const value = result.fields[t(`protocol.${key}`)];
        if (value) parts[key] = value;
      }
      if (Object.keys(parts).length === 0) {
        setFallback(true);
        finish(splitDictation(text, keys));
      } else {
        finish(parts);
        if (keys.includes("diagnosis")) setIcd(result.icd);
      }
    } catch {
      setFallback(true);
      finish(splitDictation(text, keys));
    } finally {
      setBusy(false);
    }
  }

  function addCode(code: { code: string; name: string }) {
    onApply({ diagnosis: `${code.code} ${code.name}`.trim() });
    setIcd(icd.filter((item) => item.code !== code.code));
  }

  const locked = disabled || busy;

  return (
    <Box sx={{ mb: 2 }}>
      {!open && (
        <Button
          variant="outlined"
          fullWidth
          startIcon={<MicNoneRoundedIcon />}
          onClick={() => setOpen(true)}
          disabled={disabled}
          sx={{ minHeight: 44 }}
        >
          {t("dictation.open")}
        </Button>
      )}
      <Collapse in={open} unmountOnExit>
        <Stack
          spacing={1.25}
          sx={{ p: 1.5, borderRadius: 4, border: 1, borderColor: "divider", bgcolor: "background.paper" }}
        >
          <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
            <MicNoneRoundedIcon color="primary" fontSize="small" />
            <Typography sx={{ fontWeight: 650 }}>{t("dictation.title")}</Typography>
          </Stack>
          <Typography variant="body2" color="text.secondary">
            {t(ai ? "dictation.aiHint" : "dictation.hint")}
          </Typography>
          <TextField
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              setFilled(null);
            }}
            placeholder={t(ai ? "dictation.aiPlaceholder" : "dictation.placeholder")}
            multiline
            minRows={3}
            fullWidth
            disabled={locked}
            slotProps={{ htmlInput: { maxLength: 8000, "aria-label": t("dictation.title") } }}
          />
          <Stack direction="row" spacing={1}>
            <Button
              variant="contained"
              onClick={apply}
              disabled={locked || !text.trim()}
              loading={busy}
              startIcon={ai ? <AutoAwesomeRoundedIcon /> : undefined}
              sx={{ flex: 1 }}
            >
              {t(ai ? "dictation.aiApply" : "dictation.apply")}
            </Button>
            <Button variant="text" onClick={() => setOpen(false)} disabled={locked}>
              {t("dictation.hide")}
            </Button>
          </Stack>
          {filled && (
            <Alert severity={filled.length > 0 ? "success" : "info"}>
              {filled.length > 0 ? t("dictation.filled", { fields: filled.join(", ") }) : t("dictation.nothing")}
              {fallback && filled.length > 0 ? ` ${t("dictation.fallback")}` : ""}
            </Alert>
          )}
          {icd.length > 0 && (
            <Box>
              <Typography variant="caption" color="text.secondary">
                {t("dictation.icd")}
              </Typography>
              <Stack direction="row" sx={{ flexWrap: "wrap", gap: 0.75, mt: 0.5 }}>
                {icd.map((code) => (
                  <Chip
                    key={code.code}
                    clickable
                    variant="outlined"
                    label={`${code.code} ${code.name}`.trim()}
                    onClick={() => addCode(code)}
                  />
                ))}
              </Stack>
            </Box>
          )}
        </Stack>
      </Collapse>
    </Box>
  );
}
