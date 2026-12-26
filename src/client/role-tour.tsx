import { useState } from "react";
import { BookOpen, ChevronLeft, ChevronRight, X } from "lucide-react";
import { roleLabels, teamOf, teams, type Counts, type Rules } from "../shared/roles";
import { ModalDialog } from "./modal-dialog";
import { RoleCard } from "./reveal";
import { introRoles, opensEyes, packSize } from "../shared/night";
import { closingScript, eyesScript, openingScript, roleScript } from "./role-script";

type TourProps = {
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
};

function tourStep({ at, counts, gm, mine, known, rules, daySeconds, reachable }: TourProps) {
  const roles = introRoles(counts);
  const role = roles[at - 1];
  const last = at > roles.length;
  if (!role) {
    return {
      last,
      title: last ? "ทุกคนลืมตาขึ้น" : "ทุกคนหลับตาลง",
      note: gm && !last && "อ่านข้อความนี้ให้ทุกคนฟัง",
      words: last ? "GM กำลังจะเริ่มช่วงพูดคุย" : "หน้าจอนี้จะบอกเมื่อถึงบทของคุณ",
      script: last ? closingScript(daySeconds, roles[roles.length - 1]) : openingScript(roles.length, !!reachable),
    };
  }
  if (gm) {
    return {
      last,
      card: role,
      title: roleLabels[role],
      note: `บทที่ ${at} จาก ${roles.length}`,
      script: eyesScript(roles, at - 1, counts) + "\n" + roleScript(role, rules, counts),
    };
  }
  if (!opensEyes(mine, role)) {
    return {
      last,
      title: "หลับตา",
      note: `GM กำลังเรียก${roleLabels[role]}`,
      words: "หน้าจอนี้จะบอกเมื่อถึงบทของคุณ",
    };
  }
  return {
    last,
    card: role,
    title: roleLabels[role] + "ลืมตาขึ้น",
    note: `ฝ่าย${teams[teamOf(role)]} ${counts[role] || packSize(counts)} ใบ`,
    words: known,
  };
}

/** After the deal the GM wakes the roles one by one. Only the players of that role see its card and their own side; only the GM gets the words to say. */
export function RoleTour(props: TourProps) {
  const { gm, microphones, rules, at, go, finish, online } = props;
  const [hidden, setHidden] = useState(false);
  if (hidden)
    return (
      <button type="button" className="tourReopen gold" onClick={() => setHidden(false)}>
        <BookOpen aria-hidden="true" />
        กลับไปฟัง GM
      </button>
    );
  const { last, card, title, note, words, script } = tourStep(props);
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
        {card && (
          <div className="tourCard">
            <RoleCard key={card} role={card} rules={rules} />
          </div>
        )}
        {gm ? (
          <section className="tourScript" aria-label="บทพูดของ GM">
            {head}
            {/* The role has to be able to hear the words, so its button comes before them. */}
            {card && microphones}
            {script?.split("\n").map((line) => (
              <p key={line}>{line}</p>
            ))}
            {!card && <small>เปิดไมค์และเสียงใน Discord ให้ทุกคนก่อนอ่าน คนที่ถูกปิดจะไม่ได้ยินคุณ</small>}
            {!card && microphones}
          </section>
        ) : (
          words && <p>{words}</p>
        )}
      </div>
      {gm && <TourNavigation at={at} last={last} go={go} finish={finish} online={online} />}
    </ModalDialog>
  );
}

function TourNavigation({ at, last, go, finish, online }: Pick<TourProps, "at" | "go" | "finish" | "online"> & { last: boolean }) {
  return (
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
  );
}
