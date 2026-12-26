import { SceneSound } from "./scene-sound";
import { SkyScene, SceneSkip } from "./sky-scene";
import { useEffect, useState } from "react";

import "./intro.css";

const duration = 7000;
const thaiNumbers = [
  "",
  "หนึ่ง",
  "สอง",
  "สาม",
  "สี่",
  "ห้า",
  "หก",
  "เจ็ด",
  "แปด",
  "เก้า",
  "สิบ",
  "สิบเอ็ด",
  "สิบสอง",
];
export function Intro({
  remaining,
  players,
  wolves,
  skip,
}: {
  remaining: number;
  /** Seats in the room, the GM not included. */
  players: number;
  wolves?: number;
  skip?: () => void;
}) {

  const [started] = useState(() => performance.now() - duration + remaining);
  const [second, setSecond] = useState(() => Math.ceil(remaining / 1000));
  useEffect(() => {
    const id = setInterval(
      () =>
        setSecond(
          Math.max(
            0,
            Math.ceil((started + duration - performance.now()) / 1000),
          ),
        ),
      80,
    );
    return () => clearInterval(id);
  }, [started]);
  return (
    <section
      className="prologue"
      aria-label="บทนำ"
      style={
        { "--elapsed": remaining - duration + "ms" } as React.CSSProperties
      }
    >
      <SkyScene />
      <SceneSound scene="intro" started={started} />
      <div className="story">
        <div className="chapter">✦　WEREWOLF　✦</div>
        <h2>คืนหอนหลอนหมาป่า</h2>
        <div
          className="prophecy"
          aria-live="polite"
          key={second > 4 ? "village" : "wolves"}
        >
          {second > 4
            ? `คืนนี้ คน${thaiNumbers[players]}คนมารวมตัวกันรอบกองไฟ`
            : !wolves ? "แต่ในวงนี้… มีหมาป่าซ่อนอยู่" : `แต่${thaiNumbers[wolves]}คนในวงนี้… เป็นหมาป่า`}
        </div>
      </div>
      <div className="introTime">เริ่มแจกบทใน {second} วินาที</div>
      {skip && <SceneSkip intro onSkip={skip} />}
      <div className="introProgress" />
    </section>
  );
}
