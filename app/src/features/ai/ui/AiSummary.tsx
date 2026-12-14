import { useState } from "react";
import { Alert, Box, Button, Card, Stack, Typography } from "@mui/material";
import AutoAwesomeRoundedIcon from "@mui/icons-material/AutoAwesomeRounded";
import { useTranslation } from "react-i18next";
import type { AiText } from "../../../shared/api/types";
import { errorText } from "../../../shared/ui/states";

type AiSummaryProps = {
  title: string;
  action: string;
  note: string;
  load: () => Promise<AiText>;
};

export function AiSummary({ title, action, note, load }: AiSummaryProps) {
  const { t } = useTranslation();
  const [text, setText] = useState<string | null>(null);
  const [empty, setEmpty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    setError(null);
    try {
      const result = await load();
      setText(result.text);
      setEmpty(!result.text);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card sx={{ p: 2 }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: "center", mb: text || empty || error ? 1.25 : 0 }}>
        <AutoAwesomeRoundedIcon color="primary" fontSize="small" />
        <Typography sx={{ fontWeight: 700, flex: 1 }}>{title}</Typography>
        <Button size="small" variant={text ? "text" : "contained"} onClick={run} loading={busy}>
          {text ? t("ai.again") : action}
        </Button>
      </Stack>
      {text && (
        <Box>
          {text.split("\n").map((line, index) =>
            line.startsWith("- ") ? (
              <Typography key={index} variant="body2" sx={{ pl: 1.5, textIndent: -10, mb: 0.5 }}>
                {"• "}
                {line.slice(2)}
              </Typography>
            ) : (
              <Typography key={index} variant="subtitle2" sx={{ fontWeight: 700, mt: index ? 1 : 0, mb: 0.5 }}>
                {line}
              </Typography>
            ),
          )}
          <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 1 }}>
            {note}
          </Typography>
        </Box>
      )}
      {empty && (
        <Typography variant="body2" color="text.secondary">
          {t("ai.empty")}
        </Typography>
      )}
      {error && (
        <Alert severity="warning" sx={{ mt: 1 }}>
          {error}
        </Alert>
      )}
    </Card>
  );
}
