import { Box, Drawer, IconButton, Stack, Typography } from "@mui/material";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import { useTranslation } from "react-i18next";
import { privacyPolicy } from "../../../shared/i18n/privacy";

export function PrivacySheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const policy = privacyPolicy(i18n.language);

  return (
    <Drawer
      anchor="bottom"
      open={open}
      onClose={onClose}
      slotProps={{
        paper: {
          sx: {
            borderRadius: "20px 20px 0 0",
            maxWidth: 640,
            mx: "auto",
            maxHeight: "calc(100dvh - 96px - env(safe-area-inset-top))",
            display: "flex",
            flexDirection: "column",
          },
        },
      }}
    >
      <Box sx={{ width: 40, height: 4, borderRadius: 2, bgcolor: "divider", mx: "auto", mt: 1.25, flex: "none" }} />
      <Stack
        direction="row"
        sx={{ alignItems: "center", justifyContent: "space-between", px: 2.5, py: 1, flex: "none" }}
      >
        <Box>
          <Typography variant="h6" component="h2">
            {t("privacy.title")}
          </Typography>
          <Typography variant="caption" color="text.secondary">
            {policy.edition}
          </Typography>
        </Box>
        <IconButton edge="end" onClick={onClose} aria-label={t("common.back")}>
          <CloseRoundedIcon />
        </IconButton>
      </Stack>
      <Box sx={{ overflowY: "auto", px: 2.5, pb: "calc(24px + env(safe-area-inset-bottom))" }}>
        {policy.sections.map((section) => (
          <Box key={section.title} component="section" sx={{ mt: 2 }}>
            <Typography component="h3" sx={{ fontWeight: 700, fontSize: 15.5, mb: 0.75 }}>
              {section.title}
            </Typography>
            {section.items && (
              <Box component="ul" sx={{ m: 0, pl: 2.5, "& li": { mb: 0.75 } }}>
                {section.items.map((item) => (
                  <Typography key={item} component="li" variant="body2">
                    {item}
                  </Typography>
                ))}
              </Box>
            )}
            {section.text?.map((paragraph) => (
              <Typography key={paragraph} variant="body2" sx={{ mb: 0.75 }}>
                {paragraph}
              </Typography>
            ))}
          </Box>
        ))}
      </Box>
    </Drawer>
  );
}
