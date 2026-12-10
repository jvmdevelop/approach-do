import { useState } from "react";
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  IconButton,
  Stack,
  Typography,
} from "@mui/material";
import ContentCopyRoundedIcon from "@mui/icons-material/ContentCopyRounded";
import KeyOutlinedIcon from "@mui/icons-material/KeyOutlined";
import { useTranslation } from "react-i18next";
import { api } from "../../../shared/api/gateway";
import type { IssuedPassword } from "../../../shared/api/types";
import { errorText } from "../../../shared/ui/states";

export function IssuePassword({ patientId, patientName }: { patientId: number; patientName: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [issued, setIssued] = useState<IssuedPassword | null>(null);
  const [error, setError] = useState<string | null>(null);

  function start() {
    setIssued(null);
    setError(null);
    setOpen(true);
  }

  async function issue() {
    setPending(true);
    setError(null);
    try {
      setIssued(await api.issuePassword(patientId));
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <Button size="small" startIcon={<KeyOutlinedIcon />} onClick={start} sx={{ mt: 1.5, ml: -0.75 }}>
        {t("access.issue")}
      </Button>
      <Dialog open={open} onClose={() => !pending && !issued && setOpen(false)} fullWidth maxWidth="xs">
        <DialogTitle sx={{ fontWeight: 700 }}>{t("access.title")}</DialogTitle>
        <DialogContent>
          <Typography sx={{ fontWeight: 600, mb: 1 }}>{patientName}</Typography>
          {issued && (
            <Box sx={{ my: 2, p: 2, borderRadius: 3, bgcolor: "action.hover" }}>
              <Typography variant="body2" color="text.secondary">
                +{issued.login}
              </Typography>
              <Stack direction="row" sx={{ alignItems: "center", justifyContent: "space-between" }}>
                <Typography
                  sx={{ fontFamily: "ui-monospace, monospace", fontSize: 24, fontWeight: 700, letterSpacing: ".06em" }}
                >
                  {issued.password}
                </Typography>
                <IconButton
                  aria-label={t("access.copy")}
                  onClick={() => void navigator.clipboard?.writeText(issued.password)}
                >
                  <ContentCopyRoundedIcon />
                </IconButton>
              </Stack>
            </Box>
          )}
          <DialogContentText>{t(issued ? "access.result" : "access.warn")}</DialogContentText>
          {error && (
            <Alert severity="error" sx={{ mt: 2 }}>
              {error}
            </Alert>
          )}
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5, gap: 1 }}>
          {issued ? (
            <Button variant="contained" onClick={() => setOpen(false)}>
              {t("access.done")}
            </Button>
          ) : (
            <>
              <Button color="inherit" disabled={pending} onClick={() => setOpen(false)}>
                {t("common.back")}
              </Button>
              <Button variant="contained" loading={pending} onClick={issue}>
                {t("access.ok")}
              </Button>
            </>
          )}
        </DialogActions>
      </Dialog>
    </>
  );
}
