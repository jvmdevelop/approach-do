import { Box, Card, Link, Stack, Typography } from "@mui/material";
import ReceiptLongOutlinedIcon from "@mui/icons-material/ReceiptLongOutlined";
import { useTranslation } from "react-i18next";
import { api } from "../../../shared/api/gateway";
import { formatDate, formatMoney } from "../../../shared/lib/format";
import { useResource } from "../../../shared/lib/useResource";
import { EmptyState, ErrorState, LoadingList, SectionTitle } from "../../../shared/ui/states";
import { useActiveSession } from "../../../entities/session/model/session";
import { openExternal } from "../../../shared/lib/openExternal";

export function PaymentsPage() {
  const { t, i18n } = useTranslation();
  const { session } = useActiveSession();
  const clinic = session.clinic.id;
  const payments = useResource(`${clinic}:payments:${session.personId}`, api.payments);
  const checks = useResource(`${clinic}:checks:${session.personId}`, api.checks);
  const checkById = new Map((checks.data ?? []).map((check) => [check.id, check]));

  if (payments.error && !payments.data) return <ErrorState error={payments.error} onRetry={payments.reload} />;
  if (!payments.data) return <LoadingList />;
  const list = payments.data.filter((p) => p.status === 1).sort((a, b) => b.date - a.date);

  return (
    <>
      <SectionTitle>{t("nav.payments")}</SectionTitle>
      {list.length === 0 ? (
        <EmptyState text={t("payments.none")} />
      ) : (
        <Stack spacing={1.25}>
          {list.map((payment) => {
            const check = payment.check_id ? checkById.get(payment.check_id) : undefined;
            const refund = payment.operation_type === "refund";
            return (
              <Card key={payment.id} sx={{ p: 2 }}>
                <Stack direction="row" spacing={1.5} sx={{ alignItems: "center" }}>
                  <Box
                    sx={{
                      width: 40,
                      height: 40,
                      borderRadius: 3,
                      bgcolor: refund ? "rgba(2,136,209,.08)" : "rgba(46,125,50,.08)",
                      display: "grid",
                      placeItems: "center",
                      flex: "none",
                    }}
                  >
                    <ReceiptLongOutlinedIcon fontSize="small" color={refund ? "info" : "success"} />
                  </Box>
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography sx={{ fontWeight: 600 }}>
                      {t(`payments.${payment.operation_type}`, { defaultValue: payment.operation_type })}
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                      {formatDate(payment.date, i18n.language, false)}
                      {check && (
                        <>
                          {" "}
                          ·{" "}
                          {check.url ? (
                            <Link
                              component="button"
                              type="button"
                              onClick={() => openExternal(check.url!)}
                              sx={{ verticalAlign: "baseline", fontSize: "inherit" }}
                            >
                              {t("payments.receiptNumber", { number: check.number })}
                            </Link>
                          ) : (
                            t("payments.receiptNumber", { number: check.number })
                          )}
                        </>
                      )}
                    </Typography>
                  </Box>
                  <Typography sx={{ fontWeight: 700, whiteSpace: "nowrap" }}>
                    {refund ? "−" : ""}
                    {formatMoney(payment.money, i18n.language)}
                  </Typography>
                </Stack>
              </Card>
            );
          })}
        </Stack>
      )}
    </>
  );
}
