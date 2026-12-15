import { useCallback, useEffect, useRef } from "react";

export function useBackClose(active: boolean, onClose: () => void) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const pushed = useRef(false);

  useEffect(() => {
    if (!active) return;
    window.history.pushState({ overlay: true }, "");
    pushed.current = true;
    const onPop = () => {
      if (!pushed.current) return;
      pushed.current = false;
      closeRef.current();
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [active]);

  return useCallback(() => {
    if (pushed.current) {
      pushed.current = false;
      window.history.back();
    }
    closeRef.current();
  }, []);
}
