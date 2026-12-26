import { callOf } from "../shared/night";
import { roleLabels, type Role } from "../shared/roles";
import { wakeScript } from "./night-script";
import "./night-call.css";

type Awake = { id: string; name: string; role?: string; bot: boolean; dead: boolean; locked?: boolean; choice?: string };

/** The GM's night: who to wake now, the words to say, and whether they are done. */
export function NightCall({
  call,
  calls,
  round,
  players,
  playerName,
}: {
  call: Role;
  calls: Role[];
  round: number;
  players: Awake[];
  playerName: (id: string) => string;
}) {
  const members = players.filter((p) => callOf(p.role) === call);
  const alive = members.filter((p) => !p.dead);
  // The mason and the minion only look; the apprentice waits for the seer to fall.
  const waiting =
    call === "mason" || call === "minion"
      ? ""
      : call === "apprentice" && players.some((p) => p.role === "seer" && !p.dead)
        ? "ยังไม่ถึงเวลาตรวจ"
        : "ยังไม่ได้เลือก";
  return (
    <section className="nightCall" aria-label="ลำดับการปลุกคืนนี้">
      <div role="status" aria-live="polite">
        <h2>ปลุก{roleLabels[call]}</h2>
        {wakeScript(calls, calls.indexOf(call), round)
          .split("\n")
          .map((line) => (
            <p key={line}>{line}</p>
          ))}
      </div>
      {alive.length ? (
        <ul>
          {alive.map((p) => (
            <li key={p.id}>
              <b>{p.name}</b> {p.choice ? "เลือก " + playerName(p.choice) : waiting}
              {p.choice && !p.bot && !p.locked && " รอกดยืนยัน"}
            </li>
          ))}
        </ul>
      ) : (
        <p className="nobody">ไม่มีใครเหลือในบทนี้ อ่านตามปกติ เว้นจังหวะสักครู่ แล้วไปต่อ</p>
      )}
      <ol>
        {calls.map((r) => (
          <li key={r} aria-current={r === call ? "step" : undefined}>
            {roleLabels[r]}
          </li>
        ))}
      </ol>
    </section>
  );
}
