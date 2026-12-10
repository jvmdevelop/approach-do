import { Button, Stack, Typography } from "@mui/material";
import CheckCircleRoundedIcon from "@mui/icons-material/CheckCircleRounded";
import { useTranslation } from "react-i18next";
import type { CreatedAppointment } from "../../../shared/api/types";
import { formatIsoDate } from "../../../shared/lib/format";
import type { Choice } from "../model/types";

type BookingDoneProps = Choice & { created: CreatedAppointment; onDone: () => void; onAnother: () => void };

export function BookingDone({ service, staff, created, onDone, onAnother }: BookingDoneProps) {
  const { t, i18n } = useTranslation();
  return (
    <Stack spacing={2} sx={{ alignItems: "center", textAlign: "center", pt: 6 }}>
      <CheckCircleRoundedIcon color="success" sx={{ fontSize: 64 }} />
      <Typography variant="h5" sx={{ fontWeight: 700 }}>
        {t(created.request ? "booking.requestSuccess" : "booking.success")}
      </Typography>
      <Typography color="text.secondary">
        {formatIsoDate(created.day, i18n.language, { day: "numeric", month: "long", weekday: "long" })},{" "}
        {created.time_from}
      </Typography>
      <Typography sx={{ fontWeight: 600 }}>{service.name}</Typography>
      <Typography color="text.secondary">{staff.fullname}</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 320 }}>
        {t(created.request ? "booking.requestText" : "booking.successText")}
      </Typography>
      <Stack spacing={1} sx={{ width: "100%", maxWidth: 320, pt: 2 }}>
        <Button variant="contained" disableElevation size="large" onClick={onDone}>
          {t("booking.toVisits")}
        </Button>
        <Button onClick={onAnother}>{t("booking.another")}</Button>
      </Stack>
    </Stack>
  );
}
