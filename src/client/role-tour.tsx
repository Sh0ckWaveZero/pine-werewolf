import { useState } from "react";
import { BookOpen, ChevronLeft, ChevronRight, X } from "lucide-react";
import { roleLabels, teamOf, teams, type Counts, type Rules } from "../shared/roles";
import { ModalDialog } from "./modal-dialog";
import { RoleCard } from "./reveal";
import { closingScript, openingScript, roleScript, tourRoles } from "./role-script";

/** The GM introduces the roles in play on the first day. Everyone sees the same card; only the GM gets the words to say. */
export function RoleTour({
  at,
  gm,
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
  counts: Counts;
  rules: Rules;
  daySeconds: number;
  online: boolean;
  go: (step: number) => void;
  finish: () => void;
}) {
  const [hidden, setHidden] = useState(false);
  const roles = tourRoles(counts);
  const role = roles[at - 1];
  const last = at > roles.length;
  if (hidden)
    return (
      <button type="button" className="tourReopen gold" onClick={() => setHidden(false)}>
        <BookOpen aria-hidden="true" />
        ดูการแนะนำบท
      </button>
    );
  const title = role ? roleLabels[role] : last ? "ครบทุกบทแล้ว" : "แนะนำบทในเกมนี้";
  const script = role
    ? roleScript(role, rules, counts)
    : last
      ? closingScript(daySeconds)
      : openingScript(roles.length);
  // The GM's words already give the team and the number of cards.
  const note = role
    ? gm
      ? `บทที่ ${at} จาก ${roles.length}`
      : `ฝ่าย${teams[teamOf(role)]} ${counts[role]} ใบ`
    : gm && !last && "อ่านข้อความนี้ให้ทุกคนฟัง";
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
        <button type="button" className="close" title="ซ่อน" aria-label="ซ่อนการแนะนำบท" onClick={() => setHidden(true)}>
          <X aria-hidden="true" />
        </button>
      )}
      {!gm && head}
      <div className="tourBody">
        {role && (
          <div className="tourCard">
            <RoleCard key={role} role={role} rules={rules} />
          </div>
        )}
        {gm ? (
          <section className="tourScript" aria-label="บทพูดของ GM">
            {head}
            {script.split("\n").map((line) => (
              <p key={line}>{line}</p>
            ))}
          </section>
        ) : (
          !role && <p>{last ? "GM กำลังจะเริ่มช่วงพูดคุย" : "ฟัง GM ใน Discord การ์ดจะเปลี่ยนตามที่ GM เปิด"}</p>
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
              ข้ามการแนะนำบท
            </button>
          )}
        </div>
      )}
    </ModalDialog>
  );
}
