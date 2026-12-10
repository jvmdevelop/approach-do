import { useId } from "react";
import "./brand-logo.css";

export type BrandMarkAnimation = "none" | "print" | "loop";

type BrandMarkProps = {
  size?: number;
  variant?: "full" | "tile";
  animation?: BrandMarkAnimation;
  title?: string;
  className?: string;
};

const VIEW_W = 238;
const VIEW_H = 140;

export function BrandMark({
  size = 40,
  variant = "full",
  animation = "none",
  title = "MyDoc",
  className,
}: BrandMarkProps) {
  const clipId = `mydoc-slot-${useId().replace(/:/g, "")}`;
  const classes = ["mydoc-mark", animation !== "none" && `mydoc-mark--${animation}`, className]
    .filter(Boolean)
    .join(" ");

  const tile = variant === "tile";
  return (
    <svg
      className={classes}
      width={tile ? size : (size * VIEW_W) / VIEW_H}
      height={size}
      viewBox={tile ? "10 16 136 136" : `8 14 ${VIEW_W} ${VIEW_H}`}
      fill="none"
      {...(title ? { role: "img", "aria-label": title } : { "aria-hidden": true })}
    >
      <defs>
        <clipPath id={clipId}>
          <rect x="120" y="0" width="136" height="168" />
        </clipPath>
      </defs>
      {!tile && (
        <g clipPath={`url(#${clipId})`}>
          <rect className="mydoc-sheet mydoc-sheet--3" x="112" y="28" width="104" height="94" rx="10" fill="#DCE6F1" />
          <rect className="mydoc-sheet mydoc-sheet--2" x="112" y="38" width="118" height="94" rx="10" fill="#EAF1F8" />
          <g className="mydoc-sheet mydoc-sheet--1">
            <rect
              x="112.75"
              y="48.75"
              width="130.5"
              height="92.5"
              rx="9.25"
              fill="#FFFFFF"
              stroke="#D3DEE9"
              strokeWidth="1.5"
            />
            <rect x="160" y="68" width="40" height="7" rx="3.5" fill="#0B72D9" />
            <rect x="160" y="86" width="60" height="6" rx="3" fill="#C9D6E3" />
            <rect x="160" y="100" width="50" height="6" rx="3" fill="#C9D6E3" />
            <rect x="160" y="114" width="32" height="6" rx="3" fill="#C9D6E3" />
            <path d="M224 63v14M217 70h14" stroke="#0B72D9" strokeWidth="4" strokeLinecap="round" />
          </g>
        </g>
      )}
      <g className="mydoc-tile">
        <rect x="10" y="16" width="136" height="136" rx="32" fill="#0B72D9" />
        <path
          d="M36 101V79c0-8 5-13 10.5-13S57 71 57 79v22M57 79c0-8 5-13 10.5-13S78 71 78 79v22M96 66l12.9 27M120 66l-16 39c-3 7-7 11-14 12"
          stroke="#FFFFFF"
          strokeWidth="11.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
    </svg>
  );
}

type BrandLockupProps = { size?: number; color?: string };

export function BrandLockup({ size = 32, color = "inherit" }: BrandLockupProps) {
  return (
    <span className="mydoc-lockup" style={{ gap: size * 0.32, color }}>
      <BrandMark size={size} title="" />
      <span className="mydoc-lockup__word" style={{ fontSize: size * 0.82 }}>
        MyDoc
      </span>
    </span>
  );
}
