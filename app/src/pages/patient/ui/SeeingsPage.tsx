import { Stack, Typography } from "@mui/material";
import { useTranslation } from "react-i18next";
import { api } from "../../../shared/api/gateway";
import { useResource } from "../../../shared/lib/useResource";
import { EmptyState, ErrorState, LoadingList, SectionTitle } from "../../../shared/ui/states";
import { useActiveSession } from "../../../entities/session/model/session";
import { useStaffNames } from "../../../entities/clinic/model/directory";
import { SeeingCard } from "../../../entities/seeing/ui/SeeingCard";

export function SeeingsPage() {
  const { t } = useTranslation();
  const { session } = useActiveSession();
  const clinic = session.clinic.id;
  const seeings = useResource(`${clinic}:seeings:patient:${session.personId}`, api.seeings);
  const staff = useStaffNames(clinic);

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
    </>
  );
}
