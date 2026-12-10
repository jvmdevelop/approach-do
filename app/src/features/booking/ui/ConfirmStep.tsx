import { Alert, Box, Button, Card, Stack, Typography } from "@mui/material";
import { useTranslation } from "react-i18next";
import type { Slot } from "../../../shared/api/types";
import { formatIsoDate, formatMoney } from "../../../shared/lib/format";
import type { BookingDetails, Choice, Step } from "../model/types";
import { ActionBar } from "./ActionBar";

type ConfirmStepProps = Choice & {
  date: string;
  slot: Slot;
  details?: BookingDetails;
  request: boolean;
  submitting: boolean;
  error: string | null;
  sticky: boolean;
  onEdit: (step: Step) => void;
  onOtherTime: () => void;
  onSubmit: () => void;
};

export function ConfirmStep({
  service,
  staff,
  date,
  slot,
  details,
  request,
  submitting,
  error,
  sticky,
  onEdit,
  onOtherTime,
  onSubmit,
}: ConfirmStepProps) {
  const { t, i18n } = useTranslation();
  const price = staff.cost ?? service.cost;

  return (
    <>
      <Card sx={{ p: 2 }}>
        <Stack spacing={1.5}>
          <Row label={t("booking.stepService")} value={service.name} onEdit={() => onEdit("service")} />
          <Row
            label={t("common.doctor")}
            value={`${staff.fullname}${staff.position ? `, ${staff.position}` : ""}`}
            onEdit={() => onEdit("doctor")}
          />
          <Row
            label={t("booking.when")}
            value={`${formatIsoDate(date, i18n.language, { day: "numeric", month: "long", weekday: "long" })}, ${slot.from_time}`}
            onEdit={() => onEdit("time")}
          />
          {price !== undefined && <Row label={t("booking.price")} value={formatMoney(price, i18n.language)} />}
        </Stack>
      </Card>
      {details && (
        <Card sx={{ p: 2, mt: 1.5 }}>
          <Stack spacing={1.5}>
            {details.summary.map((item, i) => (
              <Row
                key={item.label}
                label={item.label}
                value={item.value}
                onEdit={i === 0 ? () => onEdit("details") : undefined}
              />
            ))}
          </Stack>
        </Card>
      )}
      {request && (
        <Alert severity="info" sx={{ mt: 2 }}>
          {t("booking.requestNote")}
        </Alert>
      )}
      {error && (
        <Alert
          severity="error"
          sx={{ mt: 2 }}
          action={
            <Button color="inherit" size="small" onClick={onOtherTime}>
              {t("booking.otherTime")}
            </Button>
          }
        >
          {error}
        </Alert>
      )}
      <ActionBar sticky={sticky}>
        <Button fullWidth variant="contained" size="large" onClick={onSubmit} loading={submitting}>
          {t(request ? "booking.requestConfirm" : "booking.confirm")}
        </Button>
      </ActionBar>
    </>
  );
}

function Row({ label, value, onEdit }: { label: string; value: string; onEdit?: () => void }) {
  const { t } = useTranslation();
  return (
    <Stack direction="row" spacing={1} sx={{ alignItems: "center", justifyContent: "space-between" }}>
      <Box sx={{ minWidth: 0 }}>
        <Typography variant="caption" color="text.secondary">
          {label}
        </Typography>
        <Typography sx={{ fontWeight: 600 }}>{value}</Typography>
      </Box>
      {onEdit && (
        <Button
          size="small"
          onClick={onEdit}
          aria-label={`${t("booking.edit")}: ${label}`}
          sx={{ flex: "none", minHeight: 44 }}
        >
          {t("booking.edit")}
        </Button>
      )}
    </Stack>
  );
}
