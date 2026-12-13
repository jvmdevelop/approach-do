import { useState } from "react";
import { Box, Button, Stack, Typography } from "@mui/material";
import PictureAsPdfOutlinedIcon from "@mui/icons-material/PictureAsPdfOutlined";
import { useTranslation } from "react-i18next";
import { api } from "../../../shared/api/gateway";
import { formatDate, formatTime, shortName } from "../../../shared/lib/format";
import { useResource } from "../../../shared/lib/useResource";
import { EmptyState, ErrorState, LoadingList, SectionTitle } from "../../../shared/ui/states";
import { useActiveSession } from "../../../entities/session/model/session";
import { useBranches, useStaffNames } from "../../../entities/clinic/model/directory";
import { seeingDocument } from "../../../entities/seeing/lib/seeingDocument";
import { shareDocument } from "../../../shared/lib/shareDocument";
import type { Seeing } from "../../../shared/api/types";
import { SeeingCard } from "../../../entities/seeing/ui/SeeingCard";
import { PrescriptionsCard } from "../../../entities/seeing/ui/PrescriptionsCard";
import { LabResults } from "../../../entities/lab/ui/LabResults";

function PdfButton({ seeing, doctor }: { seeing: Seeing; doctor?: string }) {
  const { t, i18n } = useTranslation();
  const { session } = useActiveSession();
  const branches = useBranches(session.clinic.id);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function share() {
    setBusy(true);
    setFailed(false);
    const branch = branches.data?.find((item) => item.id === seeing.branch_id);
    const html = seeingDocument({
      seeing,
      language: i18n.language,
      clinic: session.clinic.name,
      branch: branch?.name,
      patient: session.name,
      doctor,
      labels: {
        title: t("seeings.pdfTitle"),
        patient: t("seeings.pdfPatient"),
        doctor: t("seeings.pdfDoctor"),
        date: t("seeings.pdfDate"),
        note: t("seeings.pdfNote"),
      },
    });
    try {
      await shareDocument(
        html,
        `${t("seeings.pdfTitle")} ${new Date(seeing.create_date * 1000).toISOString().slice(0, 10)}`,
      );
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Stack spacing={0.5}>
      <Button variant="outlined" startIcon={<PictureAsPdfOutlinedIcon />} loading={busy} onClick={() => void share()}>
        {t("seeings.pdf")}
      </Button>
      {failed && (
        <Typography variant="body2" color="error">
          {t("seeings.pdfFailed")}
        </Typography>
      )}
    </Stack>
  );
}

export function SeeingsPage() {
  const { t, i18n } = useTranslation();
  const { session } = useActiveSession();
  const clinic = session.clinic.id;
  const seeings = useResource(`${clinic}:seeings:patient:${session.personId}`, api.seeings);
  const staff = useStaffNames(clinic);
  const access = useResource(`${clinic}:access:patient:${session.personId}`, api.access);
  const labs = useResource(`${clinic}:labs:patient:${session.personId}`, api.labs);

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
          <PrescriptionsCard seeings={seeings.data} author={(id) => staff.get(id)} />
          {[...seeings.data]
            .sort((a, b) => b.create_date - a.create_date)
            .map((seeing, index) => (
              <SeeingCard
                key={seeing.id}
                seeing={seeing}
                author={staff.get(seeing.user_id)}
                defaultOpen={index === 0}
                action={<PdfButton seeing={seeing} doctor={staff.get(seeing.user_id)} />}
              />
            ))}
        </Stack>
      )}
      <LabResults labs={labs.data} error={labs.error} onRetry={labs.reload} />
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
