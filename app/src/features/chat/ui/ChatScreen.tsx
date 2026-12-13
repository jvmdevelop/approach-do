import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Box, Dialog, IconButton, InputBase, Stack, Typography } from "@mui/material";
import ArrowBackRoundedIcon from "@mui/icons-material/ArrowBackRounded";
import SendRoundedIcon from "@mui/icons-material/SendRounded";
import { useTranslation } from "react-i18next";
import type { ChatMessage } from "../../../shared/api/types";
import { formatDate, formatTime } from "../../../shared/lib/format";
import { errorText, Spinner } from "../../../shared/ui/states";

const POLL_MS = 4000;
const MAX_TEXT = 2000;

type ChatScreenProps = {
  title: string;
  subtitle?: string;
  mine: ChatMessage["author"];
  note?: string;
  showAuthor?: boolean;
  load: (after: number) => Promise<ChatMessage[]>;
  send: (text: string) => Promise<ChatMessage>;
  onClose: () => void;
};

function stamp(at: number, language: string) {
  const sameDay = new Date(at * 1000).toDateString() === new Date().toDateString();
  const time = formatTime(at, language);
  return sameDay ? time : `${formatDate(at, language, false)}, ${time}`;
}

export function ChatScreen({ title, subtitle, mine, note, showAuthor, load, send, onClose }: ChatScreenProps) {
  const { t, i18n } = useTranslation();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const lastId = useRef(0);
  const loadRef = useRef(load);
  loadRef.current = load;
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const endRef = useRef<HTMLDivElement>(null);

  const add = useCallback((fresh: ChatMessage[]) => {
    if (fresh.length === 0) return;
    lastId.current = Math.max(lastId.current, ...fresh.map((m) => m.id));
    setMessages((current) => [...current, ...fresh.filter((m) => !current.some((c) => c.id === m.id))]);
  }, []);

  const pull = useCallback(async () => {
    try {
      add(await loadRef.current(lastId.current));
      setFailure(null);
    } catch (error) {
      setFailure(error);
    } finally {
      setLoaded(true);
    }
  }, [add]);

  useEffect(() => {
    void pull();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void pull();
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [pull]);

  useEffect(() => {
    window.history.pushState({ chat: true }, "");
    const onPop = () => closeRef.current();
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length]);

  function close() {
    window.history.back();
  }

  async function submit() {
    const value = text.trim();
    if (!value || sending) return;
    setSending(true);
    try {
      add([await send(value)]);
      setText("");
      setFailure(null);
    } catch (error) {
      setFailure(error);
    } finally {
      setSending(false);
    }
  }

  return (
    <Dialog
      open
      fullScreen
      onClose={close}
      slotProps={{ paper: { sx: { borderRadius: 0, bgcolor: "background.default" } } }}
    >
      <Box sx={{ height: "100%", display: "flex", flexDirection: "column", maxWidth: 640, width: "100%", mx: "auto" }}>
        <Stack
          direction="row"
          spacing={1}
          sx={{
            alignItems: "center",
            px: 1,
            pt: "calc(8px + env(safe-area-inset-top))",
            pb: 1,
            borderBottom: 1,
            borderColor: "divider",
          }}
        >
          <IconButton onClick={close} aria-label={t("common.back")}>
            <ArrowBackRoundedIcon />
          </IconButton>
          <Box sx={{ minWidth: 0 }}>
            <Typography sx={{ fontWeight: 700 }} noWrap>
              {title}
            </Typography>
            {subtitle && (
              <Typography variant="body2" color="text.secondary" noWrap>
                {subtitle}
              </Typography>
            )}
          </Box>
        </Stack>

        <Box sx={{ flex: 1, overflowY: "auto", px: 2, py: 1.5 }}>
          {note && (
            <Alert
              severity="info"
              variant="outlined"
              sx={{ mb: 1.5, borderRadius: 2, "& .MuiAlert-message": { fontSize: 13 } }}
            >
              {note}
            </Alert>
          )}
          {!loaded ? (
            <Spinner />
          ) : messages.length === 0 ? (
            <Typography variant="body2" color="text.secondary" sx={{ textAlign: "center", py: 4 }}>
              {t("chat.empty")}
            </Typography>
          ) : (
            <Stack spacing={1}>
              {messages.map((message) => {
                const own = message.author === mine;
                return (
                  <Box key={message.id} sx={{ alignSelf: own ? "flex-end" : "flex-start", maxWidth: "82%" }}>
                    {showAuthor && !own && (
                      <Typography variant="caption" color="text.secondary" sx={{ px: 1.5 }}>
                        {message.author_name}
                      </Typography>
                    )}
                    <Box
                      sx={{
                        px: 1.5,
                        py: 1,
                        borderRadius: 3,
                        borderBottomRightRadius: own ? 6 : undefined,
                        borderBottomLeftRadius: own ? undefined : 6,
                        bgcolor: own ? "primary.main" : "background.paper",
                        color: own ? "primary.contrastText" : "text.primary",
                        border: own ? 0 : 1,
                        borderColor: "divider",
                      }}
                    >
                      <Typography variant="body2" sx={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
                        {message.text}
                      </Typography>
                      <Typography variant="caption" sx={{ display: "block", textAlign: "right", opacity: 0.7 }}>
                        {stamp(message.at, i18n.language)}
                      </Typography>
                    </Box>
                  </Box>
                );
              })}
            </Stack>
          )}
          <div ref={endRef} />
        </Box>

        {failure !== null && (
          <Typography variant="body2" color="error" sx={{ px: 2, pb: 0.5 }}>
            {errorText(failure)}
          </Typography>
        )}
        <Stack
          direction="row"
          spacing={1}
          sx={{
            alignItems: "flex-end",
            px: 1.5,
            pt: 1,
            pb: "calc(10px + env(safe-area-inset-bottom))",
            borderTop: 1,
            borderColor: "divider",
          }}
        >
          <InputBase
            value={text}
            onChange={(event) => setText(event.target.value.slice(0, MAX_TEXT))}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                void submit();
              }
            }}
            placeholder={t("chat.placeholder")}
            multiline
            maxRows={5}
            sx={{
              flex: 1,
              px: 1.75,
              py: 1,
              borderRadius: 5,
              bgcolor: "background.paper",
              border: 1,
              borderColor: "divider",
              fontSize: 15,
            }}
          />
          <IconButton
            color="primary"
            onClick={() => void submit()}
            disabled={!text.trim() || sending}
            aria-label={t("chat.send")}
            sx={{ mb: 0.25 }}
          >
            <SendRoundedIcon />
          </IconButton>
        </Stack>
      </Box>
    </Dialog>
  );
}
