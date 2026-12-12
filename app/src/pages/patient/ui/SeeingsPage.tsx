import { Box, Stack, Typography } from "@mui/material";
import { useTranslation } from "react-i18next";
import { api } from "../../../shared/api/gateway";
import { formatDate, formatTime, shortName } from "../../../shared/lib/format";
import { useResource } from "../../../shared/lib/useResource";
import { EmptyState, ErrorState, LoadingList, SectionTitle } from "../../../shared/ui/states";
import { useActiveSession } from "../../../entities/session/model/session";
import { useStaffNames } from "../../../entities/clinic/model/directory";
import { SeeingCard } from "../../../entities/seeing/ui/SeeingCard";

export function SeeingsPage() {
  const { t, i18n } = useTranslation();
  const { session } = useActiveSession();
  const clinic = session.clinic.id;
  const seeings = useResource(`${clinic}:seeings:patient:${session.personId}`, api.seeings);
  const staff = useStaffNames(clinic);
  const access = useResource(`${clinic}:access:patient:${session.personId}`, api.access);

  return (
    <>
      <SectionTitle>{t("nav.seeings")}</SectionTitle>
      <Typography variant="body2" color="text.secondary" sx={{ mt: -0.5, mb: 1.5 }}>
        {t("seeings.readonly")}
      </Typography>
      {seeings.error && !seeings.data ? (
        <ErrorState error={seeings.error} onRetry={seeings.reload} />
      ) : !seeings.data ? (
        <LoadingList />
      ) : seeings.data.length === 0 ? (
        <EmptyState text={t("seeings.none")} />
      ) : (
        <Stack spacing={1.5}>
          {[...seeings.data]
            .sort((a, b) => b.create_date - a.create_date)
            .map((seeing, index) => (
              <SeeingCard
                key={seeing.id}
                seeing={seeing}
                author={staff.get(seeing.user_id)}
                defaultOpen={index === 0}
              />
            ))}
        </Stack>
      )}
      {access.data && access.data.length > 0 && (
        <>
          <SectionTitle>{t("seeings.accessTitle")}</SectionTitle>
          <Typography variant="body2" color="text.secondary" sx={{ mt: -0.5, mb: 1.5 }}>
            {t("seeings.accessHint")}
          </Typography>
          <Stack spacing={1}>
            {access.data.slice(0, 20).map((entry) => (
              <Box
                key={`${entry.at}:${entry.actor_id}:${entry.action}`}
                sx={{ p: 1.5, borderRadius: 3, bgcolor: "background.paper", border: 1, borderColor: "divider" }}
              >
                <Typography sx={{ fontWeight: 600 }}>
                  {shortName(staff.get(entry.actor_id) ?? entry.actor_name)}
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  {t(entry.action === "protocol" ? "seeings.accessProtocol" : "seeings.accessCard")} ·{" "}
                  {formatDate(entry.at, i18n.language, false)}, {formatTime(entry.at, i18n.language)}
                </Typography>
              </Box>
            ))}
          </Stack>
        </>
      )}
    </>
  );
}
