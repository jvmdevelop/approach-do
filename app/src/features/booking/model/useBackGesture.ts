import { useEffect, useRef } from "react";

export function useBackGesture(enabled: boolean, canStay: boolean, onBack: () => void) {
  const latest = useRef({ canStay, onBack });
  latest.current = { canStay, onBack };

  useEffect(() => {
    if (!enabled) return;
    window.history.pushState({ booking: true }, "");
    const onPop = () => {
      const { canStay: stay, onBack: goBack } = latest.current;
      if (stay) window.history.pushState({ booking: true }, "");
      goBack();
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [enabled]);
}
