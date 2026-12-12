import { useState } from "react";
import { Link, Typography } from "@mui/material";
import { useTranslation } from "react-i18next";
import { PrivacySheet } from "./PrivacySheet";

export function ConsentNote({ action }: { action: "signIn" | "book" }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);

  return (
    <>
      <Typography variant="body2" color="text.secondary" sx={{ textAlign: "center" }}>
        {t(action === "signIn" ? "privacy.consentSignIn" : "privacy.consentBook")}{" "}
        <Link
          component="button"
          type="button"
          variant="body2"
          onClick={() => setOpen(true)}
          sx={{ verticalAlign: "baseline" }}
        >
          {t("privacy.consentLink")}
        </Link>
      </Typography>
      <PrivacySheet open={open} onClose={() => setOpen(false)} />
    </>
  );
}
