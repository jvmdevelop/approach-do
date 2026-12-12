import { Box, Card, Stack, Typography } from "@mui/material";
import LockOutlinedIcon from "@mui/icons-material/LockOutlined";
import { useTranslation } from "react-i18next";
import { api } from "../../../shared/api/gateway";
import { formatDate, formatTime } from "../../../shared/lib/format";
import { useResource } from "../../../shared/lib/useResource";
import { EmptyState, ErrorState, LoadingList } from "../../../shared/ui/states";
import { useActiveSession } from "../../../entities/session/model/session";

export function AuditPage() {
  const { t, i18n } = useTranslation();
  const { session } = useActiveSession();
  const audit = useResource(`${session.clinic.id}:clinic-audit`, api.clinicAudit);

  return (
    <>
      <Typography variant="h5" sx={{ fontWeight: 750, mt: 1 }}>
        {t("manager.audit")}
      </Typography>
      <Stack direction="row" sx={{ gap: 1, mt: 1, alignItems: "flex-start" }}>
        <LockOutlinedIcon fontSize="small" color="action" sx={{ mt: 0.25 }} />
        <Typography variant="body2" color="text.secondary">
          {t("manager.auditHint")}
        </Typography>
      </Stack>
      <Box sx={{ mt: 2 }}>
        {audit.error && !audit.data ? (
          <ErrorState error={audit.error} onRetry={audit.reload} />
        ) : !audit.data ? (
          <LoadingList rows={4} height={64} />
        ) : audit.data.length === 0 ? (
          <EmptyState text={t("manager.auditEmpty")} />
        ) : (
          <Card>
            {audit.data.map((entry, index) => (
              <Stack
                key={`${entry.at}-${index}`}
                direction="row"
                sx={{
                  gap: 1.5,
                  px: 2,
                  py: 1.25,
                  borderTop: index === 0 ? 0 : 1,
                  borderColor: "divider",
                  justifyContent: "space-between",
                }}
              >
                <Box sx={{ minWidth: 0 }}>
                  <Typography sx={{ fontWeight: 650, fontSize: 14.5 }}>{entry.actor_name}</Typography>
                  <Typography variant="body2" color="text.secondary">
                    {t(entry.action === "protocol" ? "manager.auditProtocol" : "manager.auditCard", {
                      id: entry.patient_id,
                    })}
                  </Typography>
                </Box>
                <Box sx={{ textAlign: "right", flex: "none" }}>
                  <Typography variant="body2" sx={{ fontWeight: 600 }}>
                    {formatTime(entry.at, i18n.language)}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    {formatDate(entry.at, i18n.language, false)}
                  </Typography>
                </Box>
              </Stack>
            ))}
          </Card>
        )}
      </Box>
    </>
  );
}
