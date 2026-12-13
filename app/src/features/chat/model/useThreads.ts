import { useEffect } from "react";
import type { ChatThread } from "../../../shared/api/types";
import { useResource } from "../../../shared/lib/useResource";

const POLL_MS = 15_000;

export function useThreads(key: string, fetcher: () => Promise<ChatThread[]>) {
  const threads = useResource(key, fetcher);
  const { reload } = threads;
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") reload();
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [reload]);
  return threads;
}

export type Threads = ReturnType<typeof useThreads>;
