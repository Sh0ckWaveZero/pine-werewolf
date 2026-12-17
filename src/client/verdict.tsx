import { useEffect, useId, useRef, useState } from "react";
import { Flame, Moon, Scale, Shield, Skull, X } from "lucide-react";
import type { VerdictKind } from "../shared/game";
import {
  playVerdictArrive,
  playVerdictFlip,
  playVictory,
} from "./verdict-audio";
import type { VictorySide } from "./victory";
import { ClawMarks } from "./claw-marks";
import "./verdict.css";
import { HoloLayers } from "./holo";

export type ClientVerdict = {
  seq: number;
  kind: VerdictKind;
  round: number;
  targetName?: string;
  targetRole?: string;
  tiedNames?: string[];
  noMajority?: boolean;
  tally?: { name: string; votes: number }[];
  abstainCount?: number;
  winner?: string;
};

const roleLabels: Record<string, string> = {
  wolf: "หมาป่า",
  seer: "ผู้หยั่งรู้",
  doctor: "หมอ",
  villager: "ชาวบ้าน",
};

const AUTO_FLIP_MS = 12000;
const AUTO_CLOSE_MS = 10000;

type VerdictMeta = {
  tone: "exile" | "tie" | "safe";
  tag: string;
  headline: string;
  sub: string;
  Icon: typeof Flame;
};

function describeVerdict(verdict: ClientVerdict): VerdictMeta {
  switch (verdict.kind) {
    case "vote_exile":
      return {
        tone: "exile",
        tag: "EXILED",
        headline: verdict.targetName || "ผู้ถูกขับออก",
        sub: "หมู่บ้านลงมติขับออกจากเกม",
        Icon: Flame,
      };
    case "dawn_kill":
      return {
        tone: "exile",
        tag: "FALLEN",
        headline: verdict.targetName || "ผู้เสียชีวิต",
        sub: "ถูกหมาป่าล่าในค่ำคืนนี้",
        Icon: Skull,
      };
    case "vote_none":
      if (verdict.tiedNames?.length)
        return {
          tone: "tie",
          tag: "TIE",
          headline: "คะแนนเสมอกัน",
          sub: `ไม่มีใครถูกขับออก (${verdict.tiedNames.join(", ")})`,
          Icon: Scale,
        };
      if (verdict.noMajority)
        return {
          tone: "tie",
          tag: "NO MAJORITY",
          headline: "เสียงไม่ถึงครึ่ง",
          sub: "เสียงไม่ถึงครึ่ง จึงไม่มีใครถูกขับออก",
          Icon: Scale,
        };
      return {
        tone: "safe",
        tag: "SPARED",
        headline: "ไม่มีผู้ถูกขับออก",
        sub: "ไม่มีใครถูกขับออกจากหมู่บ้านในรอบนี้",
        Icon: Shield,
      };
    case "dawn_safe":
      return {
        tone: "safe",
        tag: "DAWN",
        headline: "คืนสงบ",
        sub: "คืนที่ผ่านมาสงบสุข · ไม่มีใครตาย",
        Icon: Moon,
      };
  }
}

export function VictoryFx({
  side,
  intense,
}: {
  side: VictorySide;
  intense: boolean;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let stop: (() => void) | undefined;
    let live = true;
    import("./victory").then((v) => {
      if (live && ref.current)
        stop = v.mountVictory(ref.current, side, intense);
    });
    return () => {
      live = false;
      stop?.();
    };
  }, [side, intense]);
  return (
    <canvas
      ref={ref}
      className={"victoryFx " + (intense ? "intense" : "gentle")}
      aria-hidden="true"
    />
  );
}

export function VerdictReveal({
  verdict,
  open = true,
  initialFlipped = false,
  muted,
  autoClose = false,
  onClose,
}: {
  verdict: ClientVerdict;
  open?: boolean;
  initialFlipped?: boolean;
  muted: boolean;
  autoClose?: boolean;
  onClose: () => void;
}) {
  const [flipped, setFlipped] = useState(initialFlipped);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const winSide: VictorySide | null =
    verdict.winner === "wolves" || verdict.winner === "villagers"
      ? verdict.winner
      : null;
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const dialogRef = useRef<HTMLDialogElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const arrivedRef = useRef(false);
  const titleId = useId();

  useEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    let active = true;
    if (!dialog.open) dialog.showModal();
    const target =
      dialog.querySelector<HTMLElement>("[data-autofocus]") ??
      dialog.querySelector<HTMLElement>("button.gold");
    target?.focus();

    const handleCancel = (e: Event) => {
      e.preventDefault();
    };
    const handleClose = () => {
      if (active) onCloseRef.current();
    };
    dialog.addEventListener("cancel", handleCancel);
    dialog.addEventListener("close", handleClose);
    return () => {
      active = false;
      dialog.removeEventListener("cancel", handleCancel);
      dialog.removeEventListener("close", handleClose);
      if (dialog.open) dialog.close();
    };
  }, [open]);

  useEffect(() => {
    if (open && !initialFlipped && !arrivedRef.current) {
      arrivedRef.current = true;
      playVerdictArrive(muted);
    }
  }, [open, initialFlipped, muted]);

  useEffect(() => {
    if (flipped) {
      confirmRef.current?.focus();
    }
  }, [flipped]);

  useEffect(() => {
    if (open && flipped && winSide) playVictory(winSide, mutedRef.current);
  }, [open, flipped, winSide]);

  useEffect(() => {
    if (!open || !autoClose || (flipped && winSide)) return;
    const ms = flipped ? AUTO_CLOSE_MS : AUTO_FLIP_MS;
    const end = Date.now() + ms;
    setSecondsLeft(Math.ceil(ms / 1000));
    const id = window.setInterval(() => {
      const remaining = end - Date.now();
      if (remaining > 0) {
        setSecondsLeft(Math.ceil(remaining / 1000));
        return;
      }
      window.clearInterval(id);
      if (flipped) {
        onCloseRef.current();
      } else {
        playVerdictFlip(verdict.kind, mutedRef.current);
        setFlipped(true);
      }
    }, 250);
    return () => window.clearInterval(id);
  }, [open, autoClose, flipped, winSide, verdict.kind]);

  if (!open) return null;

  const isDawn = verdict.kind.startsWith("dawn_");
  const isDawnKill = verdict.kind === "dawn_kill";
  const meta = describeVerdict(verdict);
  const { Icon } = meta;
  const topTally = verdict.tally ?? [];
  const showTally =
    !isDawn && (topTally.length > 0 || (verdict.abstainCount ?? 0) > 0);

  return (
    <dialog
      ref={dialogRef}
      className="verdictDialog"
      aria-labelledby={titleId}
      {...({ closedby: "none" } as Record<string, string>)}
    >
      <button
        type="button"
        className="close verdictClose"
        title="ปิด"
        aria-label="ปิด"
        onClick={onClose}
      >
        <X aria-hidden="true" />
      </button>

      <div className="verdictHead dealTitle">
        <small>✦　VERDICT · ROUND {verdict.round}　✦</small>
        <h2 id={titleId}>{isDawn ? "ผลยามรุ่งเช้า" : "คำตัดสินของหมู่บ้าน"}</h2>
      </div>

      {flipped && winSide && <VictoryFx side={winSide} intense />}
      <div className="dealView">
        {!flipped ? (
          <button
            type="button"
            className="deckBack full verdictBack holoCard"
            data-autofocus=""
            aria-label={isDawn ? "แตะเพื่อพลิกดูผล" : "แตะเพื่อพลิกดูผลโหวต"}
            onClick={() => {
              playVerdictFlip(verdict.kind, muted);
              setFlipped(true);
            }}
          >
            <HoloLayers />
            {isDawn ? "แตะเพื่อพลิกดูผล" : "แตะเพื่อพลิกดูผลโหวต"}
          </button>
        ) : (
          <div className={"tarot holoCard verdictCard " + meta.tone + (winSide ? " victory " + winSide : "")}>
            <HoloLayers />
            <div className="aura" aria-hidden>
              {Array.from({ length: 14 }, (_, i) => (
                <i
                  key={i}
                  style={{
                    left: ((i * 37) % 97) + "%",
                    animationDelay: -i * 0.31 + "s",
                  }}
                >
                  {meta.tone === "safe" ? "✦" : "•"}
                </i>
              ))}
            </div>
            <div className="verdictBody">
              <div className="verdictCrest" aria-hidden="true">
                <Icon />
                {isDawnKill && (
                  <ClawMarks className="verdictClawOverlay" />
                )}
              </div>
              <small>✦　{meta.tag}　✦</small>
              <h3>{meta.headline}</h3>
              <p>{meta.sub}</p>
              {verdict.winner &&
                verdict.targetRole &&
                roleLabels[verdict.targetRole] && (
                  <div
                    className={
                      "verdictRole seatRole " +
                      verdict.targetRole +
                      (isDawnKill ? " dawnKilled" : "")
                    }
                    role="img"
                    aria-label={`บทบาทที่เปิดเผย: ${roleLabels[verdict.targetRole]}`}
                  >
                    <div className="seatRoleQuad" aria-hidden="true" />
                    <span>บทบาท · {roleLabels[verdict.targetRole]}</span>
                    {isDawnKill && (
                      <ClawMarks className="verdictClawOverlay" />
                    )}
                  </div>
                )}
              {winSide && (
                <div className={"verdictRibbon win " + winSide}>
                  {winSide === "wolves" ? "หมาป่าชนะ" : "ชาวบ้านชนะ"}
                </div>
              )}
              {showTally && (
                <div className="verdictTally" aria-label="ผลคะแนนโหวต">
                  {topTally.map((item) => (
                    <div key={item.name} className="verdictTallyRow">
                      <span>{item.name}</span>
                      <b>{item.votes}</b>
                    </div>
                  ))}
                  {(verdict.abstainCount ?? 0) > 0 && (
                    <div className="verdictTallyRow abstain">
                      <span>ข้ามโหวต</span>
                      <b>{verdict.abstainCount}</b>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="dealFoot">
        {!flipped ? (
          <small>
            {isDawn
              ? "แตะการ์ดด้านบนเพื่อเปิดผลยามเช้า"
              : "แตะการ์ดด้านบนเพื่อเปิดผลคะแนน"}
            {autoClose && secondsLeft > 0 && ` · เปิดอัตโนมัติใน ${secondsLeft} วิ`}
          </small>
        ) : (
          <button
            ref={confirmRef}
            type="button"
            className={"gold" + (autoClose && !winSide ? " autoClosing" : "")}
            style={
              autoClose && !winSide
                ? ({ "--auto-ms": AUTO_CLOSE_MS + "ms" } as React.CSSProperties)
                : undefined
            }
            data-autofocus=""
            onClick={onClose}
          >
            รับทราบ
            {autoClose && !winSide && secondsLeft > 0
              ? ` (${secondsLeft})`
              : ""}
          </button>
        )}
      </div>
    </dialog>
  );
}
