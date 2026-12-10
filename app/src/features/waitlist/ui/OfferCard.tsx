import { useState } from "react";
import { Alert, Box, Button, Card, Stack, Typography } from "@mui/material";
import EventAvailableRoundedIcon from "@mui/icons-material/EventAvailableRounded";
import { useTranslation } from "react-i18next";
import { api } from "../../../shared/api/gateway";
import type { Offer } from "../../../shared/api/types";
import { absoluteTime, formatTime, relativeDay } from "../../../shared/lib/format";
import { errorText } from "../../../shared/ui/states";

type OfferCardProps = { offer: Offer; doctor: string; onAccepted: () => void; onFailed: () => void };

export function OfferCard({ offer, doctor, onAccepted, onFailed }: OfferCardProps) {
  const { t, i18n } = useTranslation();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const time = formatTime(absoluteTime(offer.day, offer.timefrom), i18n.language);

  async function accept() {
    setSaving(true);
    setError(null);
    try {
      await api.acceptOffer(offer.id, offer.record_id);
      onAccepted();
    } catch (failure) {
      setError(errorText(failure));
      onFailed();
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card sx={{ mt: 2, p: 2, borderColor: "success.main", borderWidth: 2, borderStyle: "solid" }}>
      <Stack direction="row" spacing={1.5} sx={{ alignItems: "center" }}>
        <EventAvailableRoundedIcon color="success" sx={{ fontSize: 34 }} />
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="body2" color="text.secondary">
            {t("waitlist.freed")}
          </Typography>
          <Typography
            sx={{ fontSize: 20, fontWeight: 700, lineHeight: 1.25, "&::first-letter": { textTransform: "uppercase" } }}
          >
            {relativeDay(offer.day, i18n.language)}, {time}
          </Typography>
          <Typography variant="body2">{doctor}</Typography>
        </Box>
      </Stack>
      {error && (
        <Alert severity="error" sx={{ mt: 1.5 }}>
          {error}
        </Alert>
      )}
      <Button
        fullWidth
        variant="contained"
        color="success"
        disableElevation
        loading={saving}
        onClick={accept}
        sx={{ mt: 1.5 }}
      >
        {t("waitlist.accept")}
      </Button>
      <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 1, textAlign: "center" }}>
        {t("waitlist.moveNote")}
      </Typography>
    </Card>
  );
}
