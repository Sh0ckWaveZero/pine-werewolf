const fractions = [
  0, 0.16, 0.19, 0.21, 0.24, 0.27, 0.32, 0.34, 0.36, 0.41, 0.44, 0.48, 0.52,
  0.54, 0.56, 0.62, 0.67, 0.7, 0.72, 0.76, 0.81, 0.84, 1,
];
const widths = [
  0, 2.1, 2.6, 2, 3.4, 3.1, 3.5, 4.8, 3, 3.8, 3.2, 4.1, 3.6, 4.8, 3.4, 3.9, 3.5,
  2.8, 4.1, 3, 2.4, 2, 0,
];
const cuts = [
  { name: "clawOne", start: [57, 7], end: [3, 70] },
  { name: "clawTwo", start: [85, 2], end: [7, 93] },
  { name: "clawThree", start: [96, 19], end: [30, 96] },
  { name: "clawFour", start: [97, 46], end: [55, 95] },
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
  return [...points, ...otherSide.reverse()];
};
export const clawCuts = cuts.map((cut) => ({
  name: cut.name,
  points: polygon(cut)
    .map(([x, y]) => x.toFixed(2) + "," + y.toFixed(2))
    .join(" "),
}));
export const strikeDelay = 0.12;
export const strikeDuration = 0.26;
