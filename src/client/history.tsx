import { useId, useState, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import type { GmRound, GmVote } from "../shared/game";
export type { GmRound };
import "./history.css";

type GmNight = NonNullable<GmRound["night"]>;
type HistoryRow = { term: string; lines: ReactNode[]; outcome?: boolean };

import { roleLabels } from "../shared/roles";

function roleSpan(role: string): ReactNode {
  return (
    <span className={"historyRole " + role}>{roleLabels[role] ?? role}</span>
  );
}

function groupByTarget(
  items: { name: string; target?: string }[],
): [string, string[]][] {
  const groups: [string, string[]][] = [];
  const byTarget = new Map<string, string[]>();
  for (const { name, target } of items) {
    if (!target) continue;
    const names = byTarget.get(target);
    if (names) names.push(name);
    else {
      const fresh = [name];
      byTarget.set(target, fresh);
      groups.push([target, fresh]);
    }
  }
  return groups;
}

function nightLines(night: GmNight): string[] {
  const lines: string[] = [];
  for (const [target, names] of groupByTarget(night.wolves))
    lines.push(`หมาป่า ${names.join(", ")} เลือก ${target}`);
  for (const wolf of night.wolves)
    if (!wolf.target) lines.push(`${wolf.name} ไม่ได้เลือก`);
  if (night.actions) lines.push(...night.actions);
  if (night.doctor)
    lines.push(
      night.doctor.target
        ? `บอดี้การ์ด ${night.doctor.name} ป้องกัน ${night.doctor.target}`
        : `บอดี้การ์ด ${night.doctor.name} ไม่ได้เลือก`,
    );
  if (night.seer)
    lines.push(
      night.seer.target
        ? night.seer.wolf === undefined
          ? `ผู้หยั่งรู้ ${night.seer.name} ตรวจ ${night.seer.target}`
          : `ผู้หยั่งรู้ ${night.seer.name} ตรวจ ${night.seer.target} (${night.seer.wolf ? "เป็นฝ่ายล่า" : "ไม่ใช่ฝ่ายล่า"})`
        : `ผู้หยั่งรู้ ${night.seer.name} ไม่ได้เลือก`,
    );
  return lines;
}

function dawnLine(night: GmNight): ReactNode {
  if (night.fallen) return night.fallen.map(a => a.name + " (" + roleLabels[a.role] + ")").join(", ") + " เสียชีวิต";
  if (night.killed)
    return (
      <>
        {night.killed.name} ({roleSpan(night.killed.role)}) ตาย
      </>
    );
  if (night.saved) return "ไม่มีใครตายเพราะบอดี้การ์ดป้องกันทัน";
  if (night.tie?.length) return "ไม่มีใครตายเพราะหมาป่าเลือกไม่ตรงกัน";
  // The wolves picked someone who then left, so they did choose although nobody died.
  if (night.wolves.some((wolf) => wolf.target)) return "ไม่มีใครตาย";
  return "ไม่มีใครตายเพราะหมาป่าไม่ได้เลือก";
}

function voteLines(vote: GmVote): string[] {
  const lines: string[] = [];
  for (const [target, names] of groupByTarget(vote.votes))
    lines.push(`→ ${target}: ${names.join(", ")}`);
  if (vote.abstained.length)
    lines.push(`ข้ามโหวต: ${vote.abstained.join(", ")}`);
  if (vote.skipped.length)
    lines.push(`ไม่ได้โหวต: ${vote.skipped.join(", ")}`);
  return lines;
}

function voteOutcomeLine(vote: GmVote): ReactNode {
  if (vote.spared) return vote.spared + " เป็นเจ้าชาย รอดจากการโหวต";
  if (vote.exiled)
    return (
      <>
        {vote.exiled.name} ถูกขับออก ({roleSpan(vote.exiled.role)}){vote.shot && " และยิง " + vote.shot}
      </>
    );
  if (vote.tied?.length)
    return `เสมอ: ${vote.tied.join(", ")} — ไม่มีใครถูกขับออก`;
  if (vote.noMajority) return "เสียงไม่ถึงครึ่ง — ไม่มีใครถูกขับออก";
  return "ไม่มีคะแนน — ไม่มีใครถูกขับออก";
}

function summary(round: GmRound): string {
  const parts: string[] = [];
  if (round.night)
    parts.push(
      round.night.fallen ? round.night.fallen.map(a => a.name).join(", ") + " ตาย" : round.night.killed ? round.night.killed.name + " ตาย" : "ไม่มีใครตาย",
    );
  if (round.vote)
    parts.push(
      round.vote.exiled
        ? round.vote.exiled.name + " ถูกขับออก"
        : round.vote.tied?.length
          ? "โหวตเสมอ"
          : round.vote.noMajority
            ? "เสียงไม่ถึงครึ่ง"
            : "ไม่มีใครถูกขับออก",
    );
  if (round.left?.length) parts.push(round.left.length + " คนออกจากเกม");
  return parts.length ? parts.join(" และ") : "ยังไม่มีผล";
}

function roundRows(round: GmRound, live: boolean): HistoryRow[] {
  const rows: HistoryRow[] = [];
  if (round.night) {
    rows.push({ term: "คืน", lines: nightLines(round.night) });
    rows.push({ term: "ผลเช้า", lines: [dawnLine(round.night)] });
  } else if (!round.opening && live) {
    rows.push({ term: "คืน", lines: ["ยังไม่ประกาศผล"] });
  }
  if (round.firstVote) {
    rows.push({ term: "โหวต", lines: voteLines(round.firstVote) });
    rows.push({
      term: "ผลโหวต",
      lines: [`เสมอ: ${round.firstVote.tied?.join(", ")} — โหวตใหม่`],
      outcome: true,
    });
  }
  const voteTerm = round.firstVote ? "โหวตใหม่" : "โหวต";
  if (round.vote) {
    rows.push({ term: voteTerm, lines: voteLines(round.vote) });
    rows.push({
      term: "ผลโหวต",
      lines: [voteOutcomeLine(round.vote)],
      outcome: true,
    });
  } else if (live && (round.night || round.opening)) {
    rows.push({ term: voteTerm, lines: ["ยังไม่ประกาศผล"] });
  }
  if (round.left?.length)
    rows.push({ term: "ออกจากเกม", lines: [round.left.join(", ")] });
  if (round.events?.length) rows.push({term:"เหตุการณ์",lines:round.events});
  return rows;
}

function roundKey(round: GmRound): string {
  return round.opening ? "opening" : "r" + round.round;
}

function RoundCard({
  round,
  live,
  open,
  onToggle,
}: {
  round: GmRound;
  live: boolean;
  open: boolean;
  onToggle: (key: string, next: boolean) => void;
}) {
  const headId = useId();
  const bodyId = useId();
  const key = roundKey(round);
  return (
    <li className={"historyRound" + (open ? " open" : "") + (live ? " current" : "")}>
      <h3>
        <button
          type="button"
          className="historyHead"
          aria-expanded={open}
          aria-controls={bodyId}
          id={headId}
          onClick={() => onToggle(key, !open)}
        >
          <span className="historyRoundName">
            {round.opening ? "กลางวันแรก" : "รอบ " + round.round}
          </span>
          {live && <span className="historyLive">กำลังเล่น</span>}
          <span className="historyBrief">{summary(round)}</span>
          <ChevronRight className="historyChevron" aria-hidden="true" />
        </button>
      </h3>
      {open && (
        <dl
          id={bodyId}
          aria-labelledby={headId}
          className="historyBody"
        >
          {roundRows(round, live).map((row, rowIndex) => (
            <div className="historyRow" key={rowIndex}>
              <dt className="historyTerm">{row.term}</dt>
              <dd className="historyLines">
                {row.lines.map((line, lineIndex) => (
                  <div
                    className={
                      "historyLine" + (row.outcome ? " historyOutcome" : "")
                    }
                    key={lineIndex}
                  >
                    {line}
                  </div>
                ))}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </li>
  );
}

export function History({
  rounds,
  ended,
  reveal,
}: {
  rounds: GmRound[];
  ended: boolean;
  reveal?: boolean;
}) {
  const [toggles, setToggles] = useState<Record<string, boolean>>({});
  const titleId = useId();
  const handleToggle = (key: string, next: boolean) =>
    setToggles((current) => ({ ...current, [key]: next }));
  return (
    <section className="history" aria-labelledby={titleId}>
      <h2 id={titleId} className="historyTitle">
        ประวัติเกม
      </h2>
      <ul className="historyList">
        {(reveal ? rounds : [...rounds].reverse()).map((round, index) => (
          <RoundCard
            key={roundKey(round)}
            round={round}
            live={!round.vote && !ended}
            open={toggles[roundKey(round)] ?? (reveal || index === 0)}
            onToggle={handleToggle}
          />
        ))}
      </ul>
    </section>
  );
}
