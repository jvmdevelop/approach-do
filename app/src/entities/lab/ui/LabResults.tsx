import { Box, Card, Chip, Stack, Typography } from "@mui/material";
import ScienceOutlinedIcon from "@mui/icons-material/ScienceOutlined";
import { useTranslation } from "react-i18next";
import type { LabItem, Labs } from "../../../shared/api/types";
import { formatDate } from "../../../shared/lib/format";
import { ErrorState, LoadingList, SectionTitle } from "../../../shared/ui/states";

function LabCard({ item }: { item: LabItem }) {
  const { t, i18n } = useTranslation();
  const flagged = item.values.filter((value) => value.flag).length;
  return (
    <Card sx={{ p: 2 }}>
      <Stack direction="row" spacing={1.5} sx={{ alignItems: "flex-start" }}>
        <Box
          sx={{
            width: 40,
            height: 40,
            borderRadius: 3,
            bgcolor: "primary.light",
            display: "grid",
            placeItems: "center",
            flex: "none",
          }}
        >
          <ScienceOutlinedIcon color="primary" fontSize="small" />
        </Box>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography sx={{ fontWeight: 650 }}>{item.name}</Typography>
          <Typography variant="body2" color="text.secondary">
            {formatDate(item.at, i18n.language, false)} · {t(`labs.${item.state}`)}
          </Typography>
        </Box>
        {flagged > 0 && <Chip size="small" color="warning" label={t("labs.flagged", { count: flagged })} />}
      </Stack>
      {item.values.length > 0 && (
        <Box sx={{ mt: 1.5, display: "grid", gridTemplateColumns: "1fr auto auto", columnGap: 1.5, rowGap: 0.75 }}>
          {item.values.map((value) => {
            const color = value.flag ? "warning.main" : "text.primary";
            return (
              <Box key={value.name} sx={{ display: "contents" }}>
                <Typography variant="body2">{value.name}</Typography>
                <Typography variant="body2" sx={{ fontWeight: 650, color, textAlign: "right" }}>
                  {value.value} {value.flag === "high" ? "↑" : value.flag === "low" ? "↓" : ""}
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  {value.unit} · {value.range}
                </Typography>
              </Box>
            );
          })}
        </Box>
      )}
    </Card>
  );
}

export function LabResults({ labs, error, onRetry }: { labs?: Labs; error?: unknown; onRetry: () => void }) {
  const { t } = useTranslation();
  return (
    <>
      <SectionTitle>{t("labs.title")}</SectionTitle>
      {error && !labs ? (
        <ErrorState error={error} onRetry={onRetry} />
      ) : !labs ? (
        <LoadingList rows={1} />
      ) : (
        <>
          {!labs.results && (
            <Typography variant="body2" color="text.secondary" sx={{ mt: -0.5, mb: 1.5 }}>
              {t("labs.noResultsApi")}
            </Typography>
          )}
          {labs.items.length === 0 ? (
            <Typography variant="body2" color="text.secondary">
              {t("labs.none")}
            </Typography>
          ) : (
            <Stack spacing={1.25}>
              {labs.items.map((item) => (
                <LabCard key={item.id} item={item} />
              ))}
            </Stack>
          )}
        </>
      )}
    </>
  );
}
