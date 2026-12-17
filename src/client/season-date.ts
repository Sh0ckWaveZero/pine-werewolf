export type SeasonKind = "snow" | "rain" | "christmas" | "autumn" | "fireflies";

/** Season for a date: festive in late December, snow in winter, rain May to October. */
export function seasonForDate(date: Date): SeasonKind {
  const m = date.getMonth() + 1;
  const d = date.getDate();
  if ((m === 12 && d >= 15) || (m === 1 && d <= 5)) return "christmas";
  if (m === 1 || (m === 2 && d <= 15)) return "snow";
  if (m >= 5 && m <= 10) return "rain";
  if (m === 11 || m === 12) return "autumn";
  return "fireflies";
}
