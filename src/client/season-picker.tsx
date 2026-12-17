import { useEffect, useRef, useState } from "react";
import {
  Ban,
  CalendarClock,
  CloudRain,
  Leaf,
  Snowflake,
  Sparkles,
  TreePine,
} from "lucide-react";
import { seasonForDate, type SeasonKind } from "./season-date";
import "./season.css";

export type SeasonPref = "auto" | "off" | SeasonKind;

const KEY = "ww-season";
const prefs: SeasonPref[] = [
  "auto",
  "off",
  "snow",
  "rain",
  "christmas",
  "autumn",
  "fireflies",
];

const labels: Record<SeasonPref, string> = {
  auto: "อัตโนมัติ ตามวันที่",
  off: "ปิดเอฟเฟกต์",
  snow: "หิมะตก",
  rain: "ฝนตก",
  christmas: "คริสต์มาส",
  autumn: "ใบไม้ร่วง",
  fireflies: "หิ่งห้อย",
};

const icons = {
  auto: CalendarClock,
  off: Ban,
  snow: Snowflake,
  rain: CloudRain,
  christmas: TreePine,
  autumn: Leaf,
  fireflies: Sparkles,
} as const;

function readPref(): SeasonPref {
  try {
    const v = localStorage.getItem(KEY);
    if (v && (prefs as string[]).includes(v)) return v as SeasonPref;
  } catch {}
  return "auto";
}

export function useSeason() {
  const [pref, setPref] = useState<SeasonPref>(readPref);
  const choose = (next: SeasonPref) => {
    setPref(next);
    try {
      localStorage.setItem(KEY, next);
    } catch {}
  };
  const active: SeasonKind | null =
    pref === "off" ? null : pref === "auto" ? seasonForDate(new Date()) : pref;
  return { pref, choose, active };
}

export function SeasonCanvas({ kind, calm }: { kind: SeasonKind; calm: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let stop: (() => void) | undefined;
    let live = true;
    import("./season").then((s) => {
      if (live && ref.current) stop = s.mountSeason(ref.current, kind, calm);
    });
    return () => {
      live = false;
      stop?.();
    };
  }, [kind, calm]);
  return (
    <canvas
      ref={ref}
      className={calm ? "seasonLayer calm" : "seasonLayer"}
      aria-hidden="true"
    />
  );
}

export function SeasonPicker({
  pref,
  active,
  choose,
  className = "",
}: {
  className?: string;
  pref: SeasonPref;
  active: SeasonKind | null;
  choose: (next: SeasonPref) => void;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  const Current = icons[active ?? "off"] ?? Ban;
  return (
    <div className={"seasonPicker " + className} ref={root}>
      <button
        type="button"
        title="ฤดูกาลและบรรยากาศ"
        aria-label="เลือกฤดูกาลและบรรยากาศ"
        aria-expanded={open}
        aria-haspopup="true"
        onClick={() => setOpen(!open)}
      >
        <Current aria-hidden="true" />
      </button>
      {open && (
        <div className="seasonMenu" role="group" aria-label="ฤดูกาล">
          {prefs.map((p) => {
            const Icon = icons[p];
            return (
              <button
                key={p}
                type="button"
                className={p === pref ? "on" : ""}
                aria-pressed={p === pref}
                onClick={() => {
                  choose(p);
                  setOpen(false);
                }}
              >
                <Icon aria-hidden="true" />
                {labels[p]}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
