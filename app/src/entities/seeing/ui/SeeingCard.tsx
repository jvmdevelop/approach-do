import { useMemo, useState, type ReactNode } from "react";
import { Box, Card, CardActionArea, Collapse, Stack, Typography } from "@mui/material";
import ExpandMoreRoundedIcon from "@mui/icons-material/ExpandMoreRounded";
import DescriptionOutlinedIcon from "@mui/icons-material/DescriptionOutlined";
import { useTranslation } from "react-i18next";
import type { Seeing } from "../../../shared/api/types";
import { parseProtocol } from "../../../shared/lib/protocol";
import { formatDate, formatTime } from "../../../shared/lib/format";

function ProtocolGroup({ data }: { data: string }) {
  const { t } = useTranslation();
  const fields = useMemo(() => parseProtocol(data), [data]);
  if (!fields)
    return (
      <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>
        {t("seeings.unreadable")}
      </Typography>
    );
  return (
    <Stack spacing={0.75} sx={{ mt: 0.5 }}>
      {fields.map((field, index) => (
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
  );
}

export function SeeingCard({
  seeing,
  author,
  defaultOpen = false,
  action,
}: {
  seeing: Seeing;
  author?: string;
  defaultOpen?: boolean;
  action?: ReactNode;
}) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(defaultOpen);
  const details = [...seeing.details].sort((a, b) => a.group_num - b.group_num);
  return (
    <Card>
      <CardActionArea
        onClick={() => setOpen((value) => !value)}
        sx={{ p: 2, display: "flex", gap: 1.5, alignItems: "flex-start" }}
      >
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
          <DescriptionOutlinedIcon color="primary" fontSize="small" />
        </Box>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography sx={{ fontWeight: 650 }}>
            {details[0]?.group_name && details.length === 1 ? details[0].group_name : t("seeings.title")} ·{" "}
            {formatDate(seeing.create_date, i18n.language, false)}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {author ? `${author} · ` : ""}
            {formatTime(seeing.create_date, i18n.language)}
            {seeing.sent ? ` · ${t("seeings.sent")}` : ""}
          </Typography>
        </Box>
        <ExpandMoreRoundedIcon
          color="action"
          sx={{ transform: open ? "rotate(180deg)" : "none", transition: "transform .2s" }}
        />
      </CardActionArea>
      <Collapse in={open} unmountOnExit>
        <Stack spacing={1.75} sx={{ px: 2, pb: 2, pt: 0.5, borderTop: 1, borderColor: "divider" }}>
          {details.map((detail) => (
            <Box key={detail.detail_id} sx={{ pt: 1.25 }}>
              <Typography
                variant="caption"
                sx={{ fontWeight: 700, color: "text.secondary", textTransform: "uppercase", letterSpacing: ".05em" }}
              >
                {detail.group_name}
              </Typography>
              <ProtocolGroup data={detail.data} />
            </Box>
          ))}
          {action}
        </Stack>
      </Collapse>
    </Card>
  );
}
