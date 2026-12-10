import { useEffect, useState, type PropsWithChildren } from "react";
import { BrandMark } from "../../shared/ui/brand/BrandLogo";

const PRINT_MS = 1450;
const FADE_MS = 260;

export function AppSplash({ children }: PropsWithChildren) {
  const [phase, setPhase] = useState<"show" | "leave" | "done">("show");

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const leave = window.setTimeout(() => setPhase("leave"), reduced ? 250 : PRINT_MS);
    const done = window.setTimeout(() => setPhase("done"), (reduced ? 250 : PRINT_MS) + FADE_MS);
    return () => {
      window.clearTimeout(leave);
      window.clearTimeout(done);
    };
  }, []);

  return (
    <>
      {children}
      {phase !== "done" && (
        <div className={`mydoc-splash${phase === "leave" ? " is-leaving" : ""}`} aria-hidden="true">
          <BrandMark size={112} animation="print" title="" />
        </div>
      )}
    </>
  );
}
