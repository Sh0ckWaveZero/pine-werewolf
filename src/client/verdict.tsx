import { useEffect, useId, useRef, useState, type CSSProperties, type RefObject } from "react";
import { Crosshair, Flame, Moon, Scale, Shield, Skull, X } from "lucide-react";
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
  specialNews?: string;
  targetRole?: string;
  tiedNames?: string[];
  noMajority?: boolean;
  tally?: { name: string; votes: number }[];
  abstainCount?: number;
  winner?: string;
};

import { winnerNames, roleLabels } from "../shared/roles";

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
    case "hunt_shot":
      return {
        tone: "exile",
        tag: "LAST SHOT",
        headline: verdict.targetName || "ผู้ถูกยิง",
        sub: "ถูกนายพรานยิง",
        Icon: Crosshair,
      };
    case "hunt_none":
      return {
        tone: "safe",
        tag: "LAST SHOT",
        headline: "ไม่มีใครถูกยิง",
        sub: "นายพรานไม่ยิงใคร",
        Icon: Crosshair,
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
  settle = false,
}: {
  side: VictorySide;
  intense: boolean;
  /** Start with the full burst, then calm down and stay. */
  settle?: boolean;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let stop: (() => void) | undefined;
    let live = true;
    import("./victory").then((v) => {
      if (live && ref.current)
        stop = v.mountVictory(ref.current, side, intense, settle);
    });
    return () => {
      live = false;
      stop?.();
    };
  }, [side, intense, settle]);
  return (
    <canvas
      ref={ref}
      className={"victoryFx " + (intense && !settle ? "intense" : "gentle")}
      aria-hidden="true"
    />
  );
}

/** Kept out of victory.ts, which loads only when a game ends. */
export const isVictorySide = (side: string | undefined): side is VictorySide =>
  !!side && Object.hasOwn(winnerNames, side);
/** Which side won on this verdict, when the verdict ended the game. */
function verdictSide(winner: string | undefined): VictorySide | null {
  return isVictorySide(winner) ? winner : null;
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
  const winSide = verdictSide(verdict.winner);
  const mutedRef = useRef(muted);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  const arrivedRef = useRef(false);
  const titleId = useId();

  // The latest muted flag and close callback for timers and listeners, written
  // after commit so render stays pure.
  useEffect(() => {
    mutedRef.current = muted;
    onCloseRef.current = onClose;
  });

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
        <h2 id={titleId}>{verdict.kind.startsWith("hunt_") ? "นัดสุดท้ายของนายพราน" : isDawn ? "ผลยามรุ่งเช้า" : "คำตัดสินของหมู่บ้าน"}</h2>
      </div>

      {flipped && winSide && <VictoryFx side={winSide} intense />}
      <div className="dealView">
        {!flipped ? (
          <VerdictBack
            isDawn={isDawn}
            onFlip={() => {
              playVerdictFlip(verdict.kind, muted);
              setFlipped(true);
            }}
          />
        ) : (
          <VerdictCardFace
            verdict={verdict}
            meta={describeVerdict(verdict)}
            isDawnKill={verdict.kind === "dawn_kill"}
            winSide={winSide}
          />
        )}
      </div>

      <VerdictFoot
        isDawn={isDawn}
        flipped={flipped}
        winSide={winSide}
        autoClose={autoClose}
        secondsLeft={secondsLeft}
        onConfirm={onClose}
        confirmRef={confirmRef}
      />
    </dialog>
  );
}

/** The card before it is turned: tap it to see the verdict. */
function VerdictBack({
  isDawn,
  onFlip,
}: {
  isDawn: boolean;
  onFlip: () => void;
}) {
  return (
    <button
      type="button"
      className="deckBack full verdictBack holoCard"
      data-autofocus=""
      aria-label={isDawn ? "แตะเพื่อพลิกดูผล" : "แตะเพื่อพลิกดูผลโหวต"}
      onClick={onFlip}
    >
      <HoloLayers />
      {isDawn ? "แตะเพื่อพลิกดูผล" : "แตะเพื่อพลิกดูผลโหวต"}
    </button>
  );
}

/** The turned card: the crest, the verdict, the fallen player's role, the winner and the tally. */
function VerdictCardFace({
  verdict,
  meta,
  isDawnKill,
  winSide,
}: {
  verdict: ClientVerdict;
  meta: VerdictMeta;
  isDawnKill: boolean;
  winSide: VictorySide | null;
}) {
  const { Icon } = meta;
  return (
    <div
      className={
        "tarot holoCard verdictCard " +
        meta.tone +
        (winSide ? " victory " + winSide : "")
      }
    >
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
          {isDawnKill && <ClawMarks className="verdictClawOverlay" />}
        </div>
        <small>✦　{meta.tag}　✦</small>
        <h3>{meta.headline}</h3>
        <p>{verdict.specialNews || meta.sub}</p>
        <VerdictRole verdict={verdict} isDawnKill={isDawnKill} />
        {winSide && (
          <div className={"verdictRibbon win " + winSide}>
            {winnerNames[winSide]}ชนะ
          </div>
        )}
        <VerdictTally verdict={verdict} isDawn={verdict.kind.startsWith("dawn_")} />
      </div>
    </div>
  );
}

/** The role of whoever fell or was exiled, shown only on the verdict that ends the game. */
function VerdictRole({
  verdict,
  isDawnKill,
}: {
  verdict: ClientVerdict;
  isDawnKill: boolean;
}) {
  const role = roleLabels[verdict.targetRole ?? ""];
  if (!(verdict.winner && role)) return null;
  return (
    <div
      className={
        "verdictRole seatRole " +
        verdict.targetRole +
        (isDawnKill ? " dawnKilled" : "")
      }
      role="img"
      aria-label={`บทบาทที่เปิดเผย: ${role}`}
    >
      <div className="seatRoleQuad" aria-hidden="true" />
      <span>บทบาท · {role}</span>
      {isDawnKill && <ClawMarks className="verdictClawOverlay" />}
    </div>
  );
}

/** The vote count, under a verdict that came from a vote. */
function VerdictTally({
  verdict,
  isDawn,
}: {
  verdict: ClientVerdict;
  isDawn: boolean;
}) {
  const tally = verdict.tally ?? [];
  if (isDawn || !(tally.length > 0 || (verdict.abstainCount ?? 0) > 0))
    return null;
  return (
    <div className="verdictTally" aria-label="ผลคะแนนโหวต">
      {tally.map((item) => (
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
  );
}

/** Under the card: how to go on, and the button that closes it. */
function VerdictFoot({
  isDawn,
  flipped,
  winSide,
  autoClose,
  secondsLeft,
  onConfirm,
  confirmRef,
}: {
  isDawn: boolean;
  flipped: boolean;
  winSide: VictorySide | null;
  autoClose: boolean;
  secondsLeft: number;
  onConfirm: () => void;
  confirmRef: RefObject<HTMLButtonElement | null>;
}) {
  return (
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
              ? ({ "--auto-ms": AUTO_CLOSE_MS + "ms" } as CSSProperties)
              : undefined
          }
          data-autofocus=""
          onClick={onConfirm}
        >
          รับทราบ
          {autoClose && !winSide && secondsLeft > 0
            ? ` (${secondsLeft})`
            : ""}
        </button>
      )}
    </div>
  );
}
