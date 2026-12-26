import { SceneSound } from "./scene-sound";
import { SkyScene, SceneSkip } from "./sky-scene";
import { useEffect, useState, useRef } from "react";
import { Clapperboard } from "lucide-react";
import {
  ROLES,
  teamOf,
  teams,
  roleLabels,
  type Role,
} from "../shared/roles";
import type { Room, State } from "./main";
import { Dropdown } from "./dropdown";
import "./expansion.css";

type Props = { s: State; room: Room };
export function TeamEditor({ room }: { room: Room }) {
  const [team, setTeam] = useState(0);
  const { counts, seats, act, power } = room;
  if (!power) return null;
  const total = ROLES.reduce((sum, r) => sum + counts[r], 0);
  const strength = ROLES.reduce((sum, r) => sum + counts[r] * power[r], 0);
  return (
    <details className="teamEditor">
      <summary>
        จัดบทบาทเอง <span>{total}/{seats} ใบ</span>
      </summary>
      <div className="balance">
        <strong>
          พลังรวม {strength > 0 ? "+" : ""}
          {strength}
        </strong>
        <small>ใกล้ 0 คือสมดุลโดยประมาณ</small>
      </div>
      <div className="teamTabs" role="tablist" aria-label="ฝ่าย">
        {teams.map((t, i) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={team === i}
            onClick={() => setTeam(i)}
          >
            {t}
          </button>
        ))}
      </div>
      <div className="roleChoices" role="tabpanel" aria-label={teams[team]}>
        {ROLES.filter((r) => teamOf(r) === team).map((r) => {
          const max = ["wolf", "villager", "mason", "vampire"].includes(r)
            ? seats
            : 1;
          const adjust = (d: number) => act("roleCount", r, counts[r] + d);
          return (
            <div className="roleCount" key={r}>
              <span className={"dealThumb " + r} />
              <span>
                {roleLabels[r]}{" "}
                <b>
                  {power[r] > 0 ? "+" : ""}
                  {power[r]}
                </b>
              </span>
              <button
                disabled={!counts[r]}
                aria-label={"ลด " + roleLabels[r]}
                onClick={() => adjust(-1)}
              >
                −
              </button>
              <strong>{counts[r]}</strong>
              <button
                disabled={counts[r] >= max}
                aria-label={"เพิ่ม " + roleLabels[r]}
                onClick={() => adjust(1)}
              >
                +
              </button>
            </div>
          );
        })}
      </div>
      {!!counts.drunk && <p>ระบบจะสุ่มเพิ่มไพ่คว่ำ 1 ใบ</p>}
    </details>
  );
}

function Sky({ phase }: { phase: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    // The verdict is also a native dialog. Show the transition above it, then return focus.
    const start = requestAnimationFrame(() => {
      if (!dialog.open) dialog.showModal();
    });
    const finish = setTimeout(() => dialog.close(), 2400);
    return () => {
      cancelAnimationFrame(start);
      clearTimeout(finish);
      dialog.close();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className={"skyChange " + phase}
      aria-label="เปลี่ยนช่วงเวลา"
    >
      <SkyScene />
      <strong>{phase === "night" ? "พระจันทร์ขึ้น" : "พระอาทิตย์ขึ้น"}</strong>
      <SceneSkip onSkip={() => ref.current?.close()} />
      <SceneSound scene={phase === "night" ? "night" : "dawn"} />
    </dialog>
  );
}

/** Whether the sky animation plays. The player's choice wins over the device's reduced motion setting. */
export function useMotion() {
  const [motion, setMotion] = useState(() => {
    const saved = localStorage.getItem("ww-motion");
    return saved === "on" || (saved !== "off" && !matchMedia("(prefers-reduced-motion: reduce)").matches);
  });
  const toggleMotion = () => {
    localStorage.setItem("ww-motion", motion ? "off" : "on");
    setMotion(!motion);
  };
  return { motion, toggleMotion };
}
export type Motion = ReturnType<typeof useMotion>;
/** Phones show the icon only; the accessible name stays the same. */
export function MotionButton({ motion, toggleMotion }: Motion) {
  const label = motion ? "ปิดแอนิเมชัน" : "เปิดแอนิเมชัน";
  return (
    <button
      type="button"
      className="motionToggle"
      aria-pressed={motion}
      aria-label={label}
      title={label}
      onClick={toggleMotion}
    >
      <Clapperboard aria-hidden="true" />
      <span>{label}</span>
    </button>
  );
}

function MorningReport({ s }: { s: State }) {
  const [speechError, setSpeechError] = useState("");
  const [reported, setReported] = useState(false);
  useEffect(() => () => window.speechSynthesis?.cancel(), []);
  if (reported) return null;
  const read = () => {
    if (!window.speechSynthesis)
      return setSpeechError("อุปกรณ์นี้ไม่รองรับการอ่านออกเสียง");
    window.speechSynthesis.cancel();
    const voice = new SpeechSynthesisUtterance(s.news);
    voice.lang = "th-TH";
    voice.onerror = () =>
      setSpeechError("อ่านไม่สำเร็จ โปรดตรวจสอบเสียงภาษาไทยบนอุปกรณ์");
    setSpeechError("");
    window.speechSynthesis.speak(voice);
  };
  return (
    <section
      className={
        "morningReport " +
        (s.verdict?.kind === "dawn_kill" ? "fatal" : "safe") +
        // The GM reads it out from here, so theirs stays until the next phase.
        (s.gm ? "" : " passing")
      }
      role="status"
      onAnimationEnd={() => setReported(true)}
    >
      <strong>{s.news}</strong>
      {s.gm && <button onClick={read}>อ่านออกเสียง</button>}
      {speechError}
    </section>
  );
}

const signalOptions = ["ใช่", "ไม่ใช่", "ไม่แน่ใจ", "🏠", "🐺", "🦇", "☀️", "⚖️"];

function GhostSignals({ s, room, active }: Props & { active: boolean }) {
  const { players, act } = room;
  const [signal, setSignal] = useState("");
  return (
    <>
      {s.signal && <strong>สัญญาณจากผี {s.signal}</strong>}
      {s.ghostRemaining !== undefined && active && <span>สัญญาณเหลือ {s.ghostRemaining}/4</span>}
      {s.canSignal && (
        <>
          <Dropdown
            label="สัญญาณผี"
            value={signal}
            placeholder="เลือกสัญญาณ"
            options={[
              ...signalOptions.map((v, i) => ({ value: v, label: [v, teams[i - 3]].filter(Boolean).join(" ") })),
              ...players.map((a) => ({ value: a.id, label: "ชี้ " + a.name })),
            ]}
            onChange={setSignal}
          />
          <button
            disabled={!signal || s.paused}
            onClick={() => {
              act("signal", signal);
              setSignal("");
            }}
          >
            ส่งสัญญาณ
          </button>
        </>
      )}
    </>
  );
}

function Accusation({ s, room }: Props) {
  const { players, act } = room;
  const [accused, setAccused] = useState("");
  const masons = players.filter((a) => a.role === "mason" && !a.dead);
  // The original secret society punishes anyone who speaks of it, not only its members.
  const suspects = s.rules === "original" ? players.filter((a) => !a.dead) : masons;
  const jurors = masons.filter((a) => a.id !== accused).length;
  if (masons.length <= (s.rules === "original" ? 0 : 1)) return null;
  return (
    <>
      <Dropdown
        label="ผู้ละเมิดกฎสมาคม"
        value={accused}
        placeholder="ผู้ละเมิดกฎสมาคม"
        options={suspects.map((a) => ({ value: a.id, label: a.name }))}
        onChange={setAccused}
      />
      <button
        disabled={!jurors || !suspects.some((a) => a.id === accused)}
        onClick={() => {
          act("accuse", accused);
          setAccused("");
        }}
      >
        ส่งให้ Mason ตัดสิน
      </button>
    </>
  );
}

function Society({ s, room }: Props) {
  const { playerName, act } = room;
  if (!s.trial) return null;
  return (
    <>
      <strong>สมาคมกำลังพิจารณา {playerName(s.trial)} ต้องมีเสียงลงโทษเกินครึ่ง</strong>
      {!s.gm &&
        [true, false].map((v) => (
          <button
            key={String(v)}
            disabled={s.paused}
            aria-pressed={s.juryVote === v}
            onClick={() => act("jury", undefined, v)}
          >
            {v ? "ลงโทษ" : "ยกโทษ"}
          </button>
        ))}
    </>
  );
}

function PlayerNotices({ s, room, active }: Props & { active: boolean }) {
  const { playerName, act } = room;
  const recalled = useRef(false);
  useEffect(() => {
    if (s.recalled && !recalled.current) navigator.vibrate?.([350, 150, 350]);
    recalled.current = !!s.recalled;
  }, [s.recalled]);
  return (
    <>
      {active && s.partner && <span>♥ คู่รัก {playerName(s.partner)}</span>}
      {s.member && <span>☀ สมาชิกลัทธิ</span>}
      {s.lost && <strong>แพ้เกมเพราะถูกลงโทษ</strong>}
      {s.recall && (
        <button className="gold" onClick={() => act("recall")}>
          เรียก {playerName(s.recall)} กลับห้อง
        </button>
      )}
      {s.blockedVote && !s.away && (
        <strong>กลับเข้าห้องแล้ว วันนี้โหวตและถูกโหวตไม่ได้</strong>
      )}
    </>
  );
}

export function PhaseExtras({ s, room, motion }: Props & { motion: boolean }) {
  const active = !["lobby", "intro", "deal", "end"].includes(s.phase);
  const { playerName } = room;
  return (
    <>
      {s.phase === "dawn" && <MorningReport s={s} />}
      <div className="ritualTools">
        <PlayerNotices s={s} room={room} active={active} />
        <GhostSignals s={s} room={room} active={active} />
        {s.gm && active && !s.trial && <Accusation s={s} room={room} />}
        {s.stage && s.gm && (
          <span>
            เหยื่อของหมาป่า {s.prey?.map(playerName).join(", ") || "ไม่มี"}
            {s.heal && " แม่มดช่วย " + playerName(s.heal)}
          </span>
        )}
        <Society s={s} room={room} />
      </div>
      {motion &&
        (s.phase === "dawn" || s.phase === "night") &&
        !s.stage &&
        !s.away &&
        !s.notice && <Sky key={s.phase + s.round} phase={s.phase} />}
    </>
  );
}

/** The living witch's healing potion, one button per victim. */
export function HealButtons({ s, room }: Props) {
  if (!s.stage || s.gm) return null;
  return s.prey?.map((id) => (
    <button
      key={id}
      type="button"
      className={"lockBtn" + (s.heal === id ? " locked" : "")}
      disabled={s.paused}
      aria-pressed={s.heal === id}
      onClick={() => room.act("heal", s.heal === id ? "" : id)}
    >
      {s.heal === id
        ? "ยกเลิกการช่วย " + room.playerName(id)
        : "ใช้ยาช่วย " + room.playerName(id)}
    </button>
  ));
}

export function RoleNotice({ s, room }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (s.away || s.notice) {
      if (!dialog.open) dialog.showModal();
    } else dialog.close();
    return () => dialog.close();
  }, [s.away, s.notice]);
  return (
    <dialog
      className="roleNotice"
      aria-label={s.away ? "ออกจากห้อง" : "ข้อความถึงคุณ"}
      ref={ref}
      onCancel={(e) => e.preventDefault()}
    >
      {s.away ? (
        <>
          <h2>แม่มดเฒ่าให้คุณออกจากห้อง</h2>
          <p>กรุณาเดินออกจากห้องพร้อมอุปกรณ์ รอ Moderator เรียกกลับ</p>
          <p>วันนี้คุณโหวตและถูกโหวตไม่ได้</p>
        </>
      ) : (
        <>
          <h2>{s.notice}</h2>
          <button className="gold" onClick={() => room.act("ackRole")}>
            รับทราบ
          </button>
        </>
      )}
    </dialog>
  );
}

export const prompts: Partial<Record<Role, string>> = {
  doctor: "ปกป้องผู้เล่นคนนี้?",
  witch: "ใช้ยาพิษกับผู้เล่นคนนี้?",
  hunter: "เล็งผู้เล่นคนนี้?",
  spellcaster: "ปิดเสียงผู้เล่นคนนี้?",
  cupid: "เลือกคนนี้เป็นคู่รัก?",
  doppel: "เลียนแบบผู้เล่นคนนี้?",
  vampire: "กัดผู้เล่นคนนี้?",
  hag: "ขับผู้เล่นคนนี้ออกจากห้องวันพรุ่งนี้?",
  cult: "ชวนผู้เล่นคนนี้เข้าลัทธิ?",
};
