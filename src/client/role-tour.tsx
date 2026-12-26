import { useState } from "react";
import { BookOpen, ChevronLeft, ChevronRight, X } from "lucide-react";
import { roleLabels, teamOf, teams, type Counts, type Rules } from "../shared/roles";
import { ModalDialog } from "./modal-dialog";
import { RoleCard } from "./reveal";
import { introRoles, opensEyes, packSize } from "../shared/night";
import { closingScript, eyesScript, openingScript, roleScript } from "./role-script";

/** After the deal the GM wakes the roles one by one. Only the players of that role see its card and their own side; only the GM gets the words to say. */
export function RoleTour({
  at,
  gm,
  mine,
  known,
  microphones,
  reachable,
  counts,
  rules,
  daySeconds,
  online,
  go,
  finish,
}: {
  /** 0 is the welcome, then one step per role, then the closing words. */
  at: number;
  gm: boolean;
  /** This player's role. */
  mine?: string;
  /** Who this player has just met. */
  known?: string;
  microphones?: React.ReactNode;
  /** GM only: the bot can open and mute players from here. */
  reachable?: boolean;
  counts: Counts;
  rules: Rules;
  daySeconds: number;
  online: boolean;
  go: (step: number) => void;
  finish: () => void;
}) {
  const [hidden, setHidden] = useState(false);
  const roles = introRoles(counts);
  const role = roles[at - 1];
  const last = at > roles.length;
  if (hidden)
    return (
      <button type="button" className="tourReopen gold" onClick={() => setHidden(false)}>
        <BookOpen aria-hidden="true" />
        กลับไปฟัง GM
      </button>
    );
  const awake = !!role && (gm || opensEyes(mine, role));
  const title = role
    ? awake
      ? roleLabels[role] + (gm ? "" : "ลืมตาขึ้น")
      : "หลับตา"
    : last
      ? "ทุกคนลืมตาขึ้น"
      : "ทุกคนหลับตาลง";
  const script = role
    ? eyesScript(roles, at - 1, counts) + "\n" + roleScript(role, rules, counts)
    : last
      ? closingScript(daySeconds, roles[roles.length - 1])
      : openingScript(roles.length, !!reachable);
  // The GM's words already give the team and the number of cards.
  const note = role
    ? gm
      ? `บทที่ ${at} จาก ${roles.length}`
      : awake
        ? `ฝ่าย${teams[teamOf(role)]} ${counts[role] || packSize(counts)} ใบ`
        : `GM กำลังเรียก${roleLabels[role]}`
    : gm && !last && "อ่านข้อความนี้ให้ทุกคนฟัง";
  const words = role
    ? awake
      ? known
      : "หน้าจอนี้จะบอกเมื่อถึงบทของคุณ"
    : last
      ? "GM กำลังจะเริ่มช่วงพูดคุย"
      : "หน้าจอนี้จะบอกเมื่อถึงบทของคุณ";
  const head = (
    <div className="tourHead" aria-live="polite">
      <h1 id="tourTitle">{title}</h1>
      {note && <small>{note}</small>}
    </div>
  );
  return (
    <ModalDialog
      className={"modal roleTour" + (gm ? " gmTour" : "")}
      labelledBy="tourTitle"
      onClose={() => setHidden(!gm)}
    >
      {!gm && (
        <button type="button" className="close" title="ซ่อน" aria-label="ซ่อนหน้านี้" onClick={() => setHidden(true)}>
          <X aria-hidden="true" />
        </button>
      )}
      {!gm && head}
      {!gm && microphones}
      <div className="tourBody">
        {role && awake && (
          <div className="tourCard">
            <RoleCard key={role} role={role} rules={rules} />
          </div>
        )}
        {gm ? (
          <section className="tourScript" aria-label="บทพูดของ GM">
            {head}
            {/* The role has to be able to hear the words, so its button comes before them. */}
            {role && microphones}
            {script.split("\n").map((line) => (
              <p key={line}>{line}</p>
            ))}
            {!role && <small>เปิดไมค์และเสียงใน Discord ให้ทุกคนก่อนอ่าน คนที่ถูกปิดจะไม่ได้ยินคุณ</small>}
            {!role && microphones}
          </section>
        ) : (
          words && <p>{words}</p>
        )}
      </div>
      {gm && (
        <div className="tourNav">
          <button type="button" disabled={!at || !online} onClick={() => go(at - 1)}>
            <ChevronLeft aria-hidden="true" />
            ย้อนกลับ
          </button>
          <button
            type="button"
            className="gold"
            data-autofocus=""
            disabled={!online}
            onClick={() => (last ? finish() : go(at + 1))}
          >
            {last ? "เริ่มพูดคุย" : "ถัดไป"}
            <ChevronRight aria-hidden="true" />
          </button>
          {!last && (
            <button type="button" className="tourSkip" disabled={!online} onClick={finish}>
              ข้ามไปพูดคุย
            </button>
          )}
        </div>
      )}
    </ModalDialog>
  );
}
