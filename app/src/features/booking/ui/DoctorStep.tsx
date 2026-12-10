import { Avatar, Box, Card, CardActionArea, Rating, Stack, Typography } from "@mui/material";
import { useTranslation } from "react-i18next";
import type { BookingStaff } from "../../../shared/api/types";
import { formatMoney, initials } from "../../../shared/lib/format";
import type { ResourceState } from "../../../shared/lib/useResource";
import { EmptyState, ErrorState, LoadingList } from "../../../shared/ui/states";

export function DoctorStep({
  doctors,
  onSelect,
}: {
  doctors: ResourceState<BookingStaff[]>;
  onSelect: (doctor: BookingStaff) => void;
}) {
  const { t, i18n } = useTranslation();
  if (doctors.error) return <ErrorState error={doctors.error} onRetry={doctors.reload} />;
  if (!doctors.data || doctors.loading) return <LoadingList rows={3} height={72} />;
  if (doctors.data.length === 0) return <EmptyState text={t("booking.noDoctors")} />;
  return (
    <Stack spacing={1}>
      {doctors.data.map((doctor) => (
        <Card key={doctor.id}>
          <CardActionArea
            onClick={() => onSelect(doctor)}
            sx={{ p: 1.75, display: "flex", gap: 1.5, justifyContent: "flex-start" }}
          >
            <Avatar
              src={doctor.photo ?? undefined}
              sx={{ width: 48, height: 48, bgcolor: "primary.light", color: "primary.main", fontWeight: 700 }}
            >
              {initials(doctor.fullname)}
            </Avatar>
            <Box sx={{ minWidth: 0, flex: 1 }}>
              <Typography sx={{ fontWeight: 600 }}>{doctor.fullname}</Typography>
              {doctor.position && (
                <Typography variant="body2" color="text.secondary">
                  {doctor.position}
                </Typography>
              )}
              <Stack direction="row" spacing={1} sx={{ alignItems: "center", mt: 0.25 }}>
                {doctor.rating !== null && <Rating value={doctor.rating} readOnly size="small" />}
                {doctor.reviews_count > 0 && (
                  <Typography variant="caption" color="text.secondary">
                    {t("booking.reviews", { count: doctor.reviews_count })}
                  </Typography>
                )}
              </Stack>
            </Box>
            {doctor.cost !== null && (
              <Typography sx={{ fontWeight: 600, whiteSpace: "nowrap" }}>
                {formatMoney(doctor.cost, i18n.language)}
              </Typography>
            )}
          </CardActionArea>
        </Card>
      ))}
    </Stack>
  );
}
