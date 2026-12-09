import { useState } from "react";
import { Box, Card, CardActionArea, Collapse, Stack, Typography } from "@mui/material";
import ExpandMoreRoundedIcon from "@mui/icons-material/ExpandMoreRounded";
import DescriptionOutlinedIcon from "@mui/icons-material/DescriptionOutlined";
import { useTranslation } from "react-i18next";
import type { Seeing } from "../../../shared/api/types";
import { formatDate, formatTime } from "../../../shared/lib/format";

function plain(value: string) {
  if (!/[<>]/.test(value)) return value;
  const doc = new DOMParser().parseFromString(value, "text/html");
  return doc.body.textContent ?? "";
}

export function SeeingCard({ seeing, author, defaultOpen = false }: { seeing: Seeing; author?: string; defaultOpen?: boolean }) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(defaultOpen);
  const details = [...seeing.details].sort((a, b) => a.group_num - b.group_num);
  return <Card>
    <CardActionArea onClick={() => setOpen((value) => !value)} sx={{ p: 2, display: "flex", gap: 1.5, alignItems: "flex-start" }}>
      <Box sx={{ width: 40, height: 40, borderRadius: 3, bgcolor: "primary.light", display: "grid", placeItems: "center", flex: "none" }}>
        <DescriptionOutlinedIcon color="primary" fontSize="small" />
      </Box>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography sx={{ fontWeight: 650 }}>{details[0]?.group_name && details.length === 1 ? details[0].group_name : t("seeings.title")} · {formatDate(seeing.create_date, i18n.language, false)}</Typography>
        <Typography variant="body2" color="text.secondary">{author ? `${author} · ` : ""}{formatTime(seeing.create_date, i18n.language)}</Typography>
      </Box>
      <ExpandMoreRoundedIcon color="action" sx={{ transform: open ? "rotate(180deg)" : "none", transition: "transform .2s" }} />
    </CardActionArea>
    <Collapse in={open} unmountOnExit>
      <Stack spacing={1.75} sx={{ px: 2, pb: 2, pt: .5, borderTop: 1, borderColor: "divider" }}>
        {details.map((detail) => <Box key={detail.detail_id} sx={{ pt: 1.25 }}>
          <Typography variant="caption" sx={{ fontWeight: 700, color: "text.secondary", textTransform: "uppercase", letterSpacing: ".05em" }}>{detail.group_name}</Typography>
          <Typography variant="body2" sx={{ whiteSpace: "pre-wrap", mt: .25 }}>{plain(detail.data)}</Typography>
        </Box>)}
      </Stack>
    </Collapse>
  </Card>;
}
