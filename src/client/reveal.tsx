import { ClawMarks } from "./claw-marks";
import {
  useState,
  useRef,
  useEffect,
  type ReactNode,
  type RefObject,
} from "react";
import "./reveal.css";
import { RoleReview } from "./role-voice";
import { HoloLayers, startGyro } from "./holo";
import {
  playDealCue,
  playRoleReveal,
  startRitualBed,
  type DealCueKind,
} from "./reveal-audio";
type Seat = {
  id: string;
  name: string;
  role?: string;
  bot: boolean;
  accepted?: boolean;
  opened?: boolean;
};
import { details, roleText, type Role, type Rules } from "../shared/roles";
export function RoleCard({ role, rules }: { role: string; rules: Rules }) {
  const [en, th] = details[role as Role];
  const text = roleText(role as Role, rules);
  return (
    <div className={"tarot holoCard " + role}>
      <HoloLayers />
      <div className="portrait" />
      <div className="aura" aria-hidden>
        {role === "wolf" && <div className="wolfStrike"><ClawMarks /></div>}
        {Array.from({ length: 16 }, (_, i) => (
          <i
            key={i}
            style={{
              left: ((i * 37) % 99) + "%",
              animationDelay: -i * 0.29 + "s",
            }}
          >
            {role === "doctor" ? "✚" : role === "seer" ? "✦" : "•"}
          </i>
        ))}
      </div>
      <div className="tarotText">
        <small>✦　{en}　✦</small>
        <h2>{th}</h2>
        <div>{text}</div>
      </div>
    </div>
  );
}
export function Deal({
  remaining,
  players,
  me,
  gm,
  microphones,
  rules,
  act,
  audio,
  bell,
}: {
  remaining: number;
  players: Seat[];
  me: Seat;
  gm: boolean;
  /** The GM's buttons for everyone's microphone; nothing for players. */
  microphones?: React.ReactNode;
  rules: Rules;
  act: (action: string, target?: string, value?: number) => void;
  audio: RefObject<AudioContext | null>;
  bell: ReactNode;
}) {
  const deck = useRef<HTMLDivElement>(null);
  const [start] = useState(() => performance.now() + remaining - 30000);
  const [time, setTime] = useState(30000 - remaining);
  const ready = time >= 9000;
  const initial = useRef(players);
  useEffect(() => {
    let release: (() => void) | undefined,
      alive = true;
    if (deck.current)
      import("./deck").then(({ shuffle }) => {
        if (alive && deck.current)
          release = shuffle(
            deck.current,
            start,
            initial.current.map((a) => a.name),
            initial.current.findIndex((a) => a.id === me.id),
          );
      });
    let last = performance.now() - start - 50;
    const stopBed =
      !ready && audio.current && performance.now() - start < 8200
        ? startRitualBed(
            audio.current,
            Math.max(0.8, (9000 - (performance.now() - start)) / 1000),
          )
        : undefined;
    const count = initial.current.length;
    const sounds: { at: number; kind: DealCueKind; index: number }[] = [
      ...Array.from({ length: count }, (_, i) => ({
        at: i * 130,
        kind: "summon" as const,
        index: i,
      })),
      ...Array.from({ length: 24 }, (_, i) => ({
        at: 2000 + i * 120,
        kind: "riffle" as const,
        index: i,
      })),
      ...Array.from({ length: count }, (_, i) => ({
        at: 5100 + i * 140,
        kind: "deal" as const,
        index: i,
      })),
      { at: 7150, kind: "heart", index: 0 },
      { at: 7980, kind: "heart", index: 1 },
      { at: 8720, kind: "heart", index: 2 },
      { at: 8920, kind: "ready", index: 0 },
    ];
    const timer = setInterval(() => {
      const now = performance.now() - start;
      if (!ready && audio.current && now - last < 300) {
        for (const cue of sounds) {
          if (cue.at > last && cue.at <= now)
            playDealCue(audio.current, cue.kind, cue.index);
        }
      }
      last = now;
      setTime(now);
    }, 80);
    return () => {
      alive = false;
      clearInterval(timer);
      stopBed?.();
      release?.();
    };
  }, [start, me.id, audio, ready]);
  useEffect(() => {
    if (me.role && !me.accepted && audio.current)
      return playRoleReveal(audio.current, me.role);
  }, [me.role, me.accepted, audio]);
  return (
    <section className="deal" role="main">
      <div className="dealSound">{bell}</div>
      <div className="dealTitle">
        <small>✦　WEREWOLF　✦</small>
        <h2>{dealTitle(time, ready, gm, !!me.accepted)}</h2>
      </div>
      {!ready ? (
        <div key="shuffle" className="deckStage" ref={deck} />
      ) : gm ? (
        <DealList players={players} />
      ) : (
        <PlayerDeal rules={rules} me={me} act={act} audio={audio} />
      )}
      <DealFoot time={time} ready={ready} gm={gm} me={me} act={act} microphones={microphones} />
    </section>
  );
}

/** What the heading says while the cards are summoned, shuffled and dealt. */
function dealTitle(time: number, ready: boolean, gm: boolean, accepted: boolean) {
  if (!ready)
    return time < 2000
      ? "สำรับคืนหอน"
      : time < 5000
        ? "กำลังสับไพ่"
        : time < 7000
          ? "แจกไพ่ให้ทุกคน"
          : "ชะตาถูกกำหนดแล้ว";
  return gm ? "รอผู้เล่นเปิดการ์ด" : accepted ? "รับทราบแล้ว" : "บทบาทของคุณ";
}

/** The GM's list of who has opened a card and who has acknowledged their role. */
function DealList({ players }: { players: Seat[] }) {
  return (
    <div className="dealList">
      {players.map((a) => (
        <div key={a.id}>
          {a.role && (
            <div className={"dealThumb " + a.role} aria-hidden="true" />
          )}
          <strong>
            {a.name}
            {a.role && <small>{details[a.role as Role][1]}</small>}
          </strong>
          <span>
            {a.bot || a.accepted
              ? "✓ รับทราบแล้ว"
              : a.opened
                ? "เปิดแล้ว"
                : "ยังไม่เปิด"}
          </span>
        </div>
      ))}
    </div>
  );
}

/** The player's own card: face down until tapped, then their role. */
function PlayerDeal({
  me,
  rules,
  act,
  audio,
}: {
  me: Seat;
  rules: Rules;
  act: (action: string, target?: string, value?: number) => void;
  audio: RefObject<AudioContext | null>;
}) {
  return (
    <div className="dealView">
      {!me.role || me.accepted ? (
        <button
          type="button"
          className="deckBack full holoCard"
          aria-label={me.accepted ? "รอผู้เล่นคนอื่น" : "แตะเพื่อพลิกการ์ด"}
          disabled={me.accepted}
          onClick={() => {
            startGyro(); // the flip tap is the user gesture iOS needs for its motion prompt
            if (audio.current) playDealCue(audio.current, "flip");
            act("flip");
          }}
        >
          <HoloLayers />
          {me.accepted ? "รอผู้เล่นคนอื่น" : "แตะเพื่อพลิกการ์ด"}
        </button>
      ) : (
        <RoleReview role={me.role as Role} rules={rules}>
          <RoleCard role={me.role} rules={rules} />
        </RoleReview>
      )}
    </div>
  );
}

/** Under the cards: the way onward, and when the day starts by itself. */
function DealFoot({
  time,
  ready,
  gm,
  me,
  act,
  microphones,
}: {
  time: number;
  ready: boolean;
  gm: boolean;
  me: Seat;
  act: (action: string, target?: string, value?: number) => void;
  microphones?: React.ReactNode;
}) {
  return (
    <div className="dealFoot">
      {microphones}
      {ready && gm && (
        <div className="dealStart">
          <button type="button" className="gold" onClick={() => act("finishDeal", undefined, 0)}>
            ปลุกทีละบท
          </button>
          <button type="button" onClick={() => act("finishDeal")}>
            เริ่มช่วงกลางวัน
          </button>
        </div>
      )}
      {ready && !gm && me.role && !me.accepted && (
        <button type="button" className="gold" onClick={() => act("ack")}>
          รับทราบ
        </button>
      )}
      <small>
        {ready
          ? "GM เริ่มปลุกทีละบทใน " +
            Math.max(0, Math.ceil((30000 - time) / 1000)) +
            " วินาที"
          : "ปิดไมค์ใน Discord ระหว่างแจกไพ่"}
      </small>
    </div>
  );
}
