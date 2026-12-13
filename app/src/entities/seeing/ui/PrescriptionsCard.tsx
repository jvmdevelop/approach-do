import { useMemo } from "react";
import { Box, Card, Stack, Typography } from "@mui/material";
import MedicationOutlinedIcon from "@mui/icons-material/MedicationOutlined";
import { useTranslation } from "react-i18next";
import type { Seeing } from "../../../shared/api/types";
import { formatDate } from "../../../shared/lib/format";
import { latestPrescriptions } from "../lib/prescriptions";

export function PrescriptionsCard({
  seeings,
  author,
}: {
  seeings: Seeing[];
  author: (id: number) => string | undefined;
}) {
  const { t, i18n } = useTranslation();
  const found = useMemo(() => latestPrescriptions(seeings), [seeings]);
  if (!found) return null;
  const doctor = author(found.seeing.user_id);
  return (
    <Card sx={{ p: 2, bgcolor: "primary.light", borderColor: "transparent" }}>
      <Stack direction="row" spacing={1.5} sx={{ alignItems: "flex-start" }}>
        <MedicationOutlinedIcon color="primary" sx={{ mt: 0.25 }} />
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Typography sx={{ fontWeight: 700 }}>{t("prescriptions.title")}</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
            {[formatDate(found.seeing.create_date, i18n.language, false), doctor].filter(Boolean).join(" · ")}
          </Typography>
          <Stack spacing={0.75}>
            {found.fields.map((field, index) => (
              <Typography key={index} variant="body2" sx={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
                {field.label && (
                  <Box component="span" sx={{ color: "text.secondary" }}>
                    {field.label}:{" "}
                  </Box>
                )}
                {field.value}
              </Typography>
            ))}
          </Stack>
        </Box>
      </Stack>
    </Card>
  );
}
