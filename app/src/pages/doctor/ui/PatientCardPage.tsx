import { useState } from "react";
import { Alert, Avatar, Box, Button, Card, IconButton, Stack, Typography } from "@mui/material";
import ArrowBackRoundedIcon from "@mui/icons-material/ArrowBackRounded";
import NoteAddOutlinedIcon from "@mui/icons-material/NoteAddOutlined";
import ChatBubbleOutlineRoundedIcon from "@mui/icons-material/ChatBubbleOutlineRounded";
import { useTranslation } from "react-i18next";
import { api } from "../../../shared/api/gateway";
import { absoluteTime, formatIsoDate, formatTime, initials, maskIin, shortName } from "../../../shared/lib/format";
import { useResource } from "../../../shared/lib/useResource";
import { EmptyState, ErrorState, LoadingList, SectionTitle, Spinner } from "../../../shared/ui/states";
import { useActiveSession } from "../../../entities/session/model/session";
import { usePatient, useServiceNames, useStaffNames } from "../../../entities/clinic/model/directory";
import { VisitCard } from "../../../entities/visit/ui/VisitCard";
import { ProtocolEditor } from "../../../features/protocol/ui/ProtocolEditor";
import { IssuePassword } from "../../../features/patient-access/ui/IssuePassword";
import type { Seeing } from "../../../shared/api/types";
import { SeeingCard } from "../../../entities/seeing/ui/SeeingCard";
import { PrescriptionsCard } from "../../../entities/seeing/ui/PrescriptionsCard";
import { LabResults } from "../../../entities/lab/ui/LabResults";
import { ChatScreen } from "../../../features/chat/ui/ChatScreen";
import { AiSummary } from "../../../features/ai/ui/AiSummary";
import { useAiEnabled } from "../../../features/ai/ui/useAiEnabled";

export function PatientCardPage({
  patientId,
  onBack,
  onChatClosed,
}: {
  patientId: number;
  onBack: () => void;
  onChatClosed: () => void;
}) {
  const { t, i18n } = useTranslation();
  const { session } = useActiveSession();
  const clinic = session.clinic.id;
  const [editing, setEditing] = useState<Seeing | "new" | null>(null);
  const [chatting, setChatting] = useState(false);
  const ai = useAiEnabled();
  const patient = usePatient(clinic, patientId);
  const journal = useResource(`${clinic}:journal:patient:${patientId}`, () => api.patientVisits(patientId));
  const seeings = useResource(`${clinic}:seeings:patient:${patientId}`, () => api.patientSeeings(patientId));
  const labs = useResource(`${clinic}:labs:patient:${patientId}`, () => api.patientLabs(patientId));
  const staff = useStaffNames(clinic);
  const services = useServiceNames(clinic, patient.data?.branch_id ?? session.branchId);

  return (
    <>
      {editing && patient.data && (
        <ProtocolEditor
          patientId={patientId}
          patientName={patient.data.fio}
          seeing={editing === "new" ? undefined : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            seeings.reload();
          }}
        />
      )}
      {chatting && patient.data && (
        <ChatScreen
          title={patient.data.fio}
          subtitle={t("chat.patientCard", { id: patientId })}
          mine="staff"
          load={(after) => api.doctorChat(patientId, after)}
          send={(text) => api.sendDoctorChat(patientId, text)}
          onClose={() => {
            setChatting(false);
            onChatClosed();
          }}
        />
      )}
      <Stack direction="row" spacing={1} sx={{ alignItems: "center", mb: 1 }}>
        <IconButton edge="start" onClick={onBack} aria-label={t("common.back")}>
          <ArrowBackRoundedIcon />
        </IconButton>
        <Typography sx={{ fontWeight: 700 }}>{t("doctor.card")}</Typography>
      </Stack>

      {patient.error && !patient.data ? (
        <ErrorState error={patient.error} onRetry={patient.reload} />
      ) : !patient.data ? (
        <Spinner />
      ) : (
        <Card sx={{ p: 2 }}>
          <Stack direction="row" spacing={1.75} sx={{ alignItems: "center" }}>
            <Avatar sx={{ width: 52, height: 52, bgcolor: "primary.light", color: "primary.main", fontWeight: 700 }}>
              {initials(patient.data.fio)}
            </Avatar>
            <Box sx={{ minWidth: 0 }}>
              <Typography sx={{ fontWeight: 700, fontSize: 17, lineHeight: 1.25 }}>{patient.data.fio}</Typography>
              <Typography variant="body2" color="text.secondary">
                #{patient.data.id}
              </Typography>
            </Box>
          </Stack>
          <Box sx={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 1.5, mt: 2 }}>
            <Field
              label={t("doctor.dob")}
              value={
                patient.data.dob
                  ? formatIsoDate(patient.data.dob, i18n.language, { day: "numeric", month: "short", year: "numeric" })
                  : "-"
              }
            />
            <Field label={t("doctor.phone")} value={patient.data.phone ?? "-"} />
            <Field label={t("doctor.iin")} value={maskIin(patient.data.iin)} />
          </Box>
          <IssuePassword patientId={patientId} patientName={patient.data.fio} />
          <Button
            fullWidth
            variant="outlined"
            startIcon={<ChatBubbleOutlineRoundedIcon />}
            onClick={() => setChatting(true)}
            sx={{ mt: 1 }}
          >
            {t("chat.write")}
          </Button>
        </Card>
      )}

      {ai && patient.data && (
        <Box sx={{ mt: 1.5 }}>
          <AiSummary
            title={t("ai.briefTitle")}
            action={t("ai.briefAction")}
            note={t("ai.briefNote")}
            load={() => api.aiBrief(patientId)}
          />
        </Box>
      )}

      <SectionTitle
        aside={
          <Button
            size="small"
            startIcon={<NoteAddOutlinedIcon />}
            disabled={!patient.data}
            onClick={() => setEditing("new")}
          >
            {t("doctor.newProtocol")}
          </Button>
        }
      >
        {t("doctor.seeings")}
      </SectionTitle>
      {!seeings.data?.some((seeing) => seeing.sent) && (
        <Alert
          severity="info"
          variant="outlined"
          sx={{ mb: 1.5, borderRadius: 2, "& .MuiAlert-message": { fontSize: 13 } }}
        >
          {t("doctor.protocolUnavailable")}
        </Alert>
      )}
      {seeings.error && !seeings.data ? (
        <ErrorState error={seeings.error} onRetry={seeings.reload} />
      ) : !seeings.data ? (
        <LoadingList rows={1} />
      ) : seeings.data.length === 0 ? (
        <EmptyState text={t("seeings.none")} />
      ) : (
        <Stack spacing={1.25}>
          <PrescriptionsCard seeings={seeings.data} author={(id) => staff.get(id)} />
          {[...seeings.data]
            .sort((a, b) => b.create_date - a.create_date)
            .map((seeing) => (
              <SeeingCard
                key={seeing.id}
                seeing={seeing}
                author={staff.get(seeing.user_id)}
                action={
                  seeing.local && seeing.user_id === session.personId ? (
                    <Button variant="outlined" onClick={() => setEditing(seeing)}>
                      {t("protocol.edit")}
                    </Button>
                  ) : undefined
                }
              />
            ))}
        </Stack>
      )}

      <LabResults labs={labs.data} error={labs.error} onRetry={labs.reload} />

      <SectionTitle>{t("doctor.history")}</SectionTitle>
      {journal.error && !journal.data ? (
        <ErrorState error={journal.error} onRetry={journal.reload} />
      ) : !journal.data ? (
        <LoadingList rows={2} />
      ) : journal.data.length === 0 ? (
        <EmptyState text={t("common.empty")} />
      ) : (
        <Stack spacing={1.25}>
          {[...journal.data]
            .sort((a, b) => absoluteTime(b.day, b.timefrom) - absoluteTime(a.day, a.timefrom))
            .map((record) => (
              <VisitCard
                key={record.id}
                record={record}
                title={
                  record.details
                    .map((d) => services.get(d.service_id))
                    .filter(Boolean)
                    .join(", ") || `#${record.id}`
                }
                meta={[
                  formatTime(absoluteTime(record.day, record.timefrom), i18n.language),
                  shortName(staff.get(record.master_id) ?? ""),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              />
            ))}
        </Stack>
      )}
    </>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography variant="caption" color="text.secondary">
        {label}
      </Typography>
      <Typography variant="body2" sx={{ fontWeight: 600, overflowWrap: "anywhere" }}>
        {value}
      </Typography>
    </Box>
  );
}
