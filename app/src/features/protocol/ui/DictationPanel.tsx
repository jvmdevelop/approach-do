import { useState } from "react";
import { Alert, Box, Button, Collapse, Stack, TextField, Typography } from "@mui/material";
import MicNoneRoundedIcon from "@mui/icons-material/MicNoneRounded";
import { useTranslation } from "react-i18next";
import { splitDictation, type DictationKey } from "../../../shared/lib/dictation";

type DictationPanelProps = {
  keys: readonly DictationKey[];
  disabled?: boolean;
  onApply: (parts: Partial<Record<DictationKey, string>>) => string[];
};

export function DictationPanel({ keys, disabled, onApply }: DictationPanelProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [filled, setFilled] = useState<string[] | null>(null);

  function apply() {
    const names = onApply(splitDictation(text, keys));
    setFilled(names);
    if (names.length > 0) setText("");
  }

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
            {t("dictation.hint")}
          </Typography>
          <TextField
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              setFilled(null);
            }}
            placeholder={t("dictation.placeholder")}
            multiline
            minRows={3}
            fullWidth
            disabled={disabled}
            slotProps={{ htmlInput: { maxLength: 8000, "aria-label": t("dictation.title") } }}
          />
          <Stack direction="row" spacing={1}>
            <Button variant="contained" onClick={apply} disabled={disabled || !text.trim()} sx={{ flex: 1 }}>
              {t("dictation.apply")}
            </Button>
            <Button variant="text" onClick={() => setOpen(false)} disabled={disabled}>
              {t("dictation.hide")}
            </Button>
          </Stack>
          {filled && (
            <Alert severity={filled.length > 0 ? "success" : "info"}>
              {filled.length > 0 ? t("dictation.filled", { fields: filled.join(", ") }) : t("dictation.nothing")}
            </Alert>
          )}
        </Stack>
      </Collapse>
    </Box>
  );
}
