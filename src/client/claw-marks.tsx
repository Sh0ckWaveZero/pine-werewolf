import { clawCuts, strikeDelay, strikeDuration } from "./claws";
import { useId } from "react";

/** Shared four cut mark for fallen seats and the dawn kill reveal. */
export function ClawMarks({ className = "" }: { className?: string }) {
  const gradientId = `clawHeat-${useId().replace(/:/g, "")}`;
  return (
    <svg
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      aria-hidden="true"
      className={`clawMarks ${className}`}
      focusable="false"
      style={{
        animationDelay: strikeDelay + "s",
        animationDuration: strikeDuration + "s",
      }}
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#a91620" />
          <stop offset="48%" stopColor="#ff552b" />
          <stop offset="100%" stopColor="#9f101b" />
        </linearGradient>
      </defs>
      {clawCuts.map((cut) => {
        const points = cut.points;
        return (
          <g key={cut.name} className={`clawSlash ${cut.name}`}>
            <polygon
              className="clawShadow"
              points={points}
              transform="translate(2 2)"
            />
            <polygon
              className="clawRim"
              points={points}
              fill={`url(#${gradientId})`}
            />
            <polyline
              className="clawHighlight"
              points={points.split(" ").slice(0, 23).join(" ")}
            />
          </g>
        );
      })}
    </svg>
  );
}
