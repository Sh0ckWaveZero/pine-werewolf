import { useId } from "react";

/** Shared four cut mark for fallen seats and the dawn kill reveal. */
export function ClawMarks({ className = "" }: { className?: string }) {
  const gradientId = `clawHeat-${useId().replace(/:/g, "")}`;
  const fractions = [0, .16, .19, .21, .24, .27, .32, .34, .36, .41, .44, .48, .52, .54, .56, .62, .67, .70, .72, .76, .81, .84, 1];
  const widths = [0, 2.1, 2.6, 2, 3.4, 3.1, 3.5, 4.8, 3, 3.8, 3.2, 4.1, 3.6, 4.8, 3.4, 3.9, 3.5, 2.8, 4.1, 3, 2.4, 2, 0];
  const cuts = [
    { name: "clawOne", start: [60, 7], end: [3, 73] },
    { name: "clawTwo", start: [82, 2], end: [6, 96] },
    { name: "clawThree", start: [93, 18], end: [30, 97] },
    { name: "clawFour", start: [96, 49], end: [53, 96] },
  ];

  const polygon = (cut: typeof cuts[number]) => {
    const [x1, y1] = cut.start;
    const [x2, y2] = cut.end;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const length = Math.hypot(dx, dy);
    const nx = -dy / length;
    const ny = dx / length;
    const points = widths.map((width, i) => {
      const t = fractions[i];
      return [x1 + dx * t + nx * width, y1 + dy * t + ny * width];
    });
    const otherSide = widths.map((width, i) => {
      const t = fractions[i];
      return [x1 + dx * t - nx * width, y1 + dy * t - ny * width];
    });
    return [...points, ...otherSide.reverse()].map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(" ");
  };

  return (
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" className={`clawMarks ${className}`} focusable="false">
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#a91620" />
          <stop offset="48%" stopColor="#ff552b" />
          <stop offset="100%" stopColor="#9f101b" />
        </linearGradient>
      </defs>
      {cuts.map((cut) => {
        const points = polygon(cut);
        return (
          <g key={cut.name} className={`clawSlash ${cut.name}`}>
            <polygon className="clawShadow" points={points} transform="translate(2 2)" />
            <polygon className="clawRim" points={points} fill={`url(#${gradientId})`} />
            <polyline className="clawHighlight" points={points.split(" ").slice(0, 23).join(" ")} />
          </g>
        );
      })}
    </svg>
  );
}
