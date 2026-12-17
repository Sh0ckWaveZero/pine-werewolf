import {
  useState,
  useRef,
  useEffect,
  type ReactNode,
  type RefObject,
} from "react";
import "./reveal.css";
type Seat = {
  id: string;
  name: string;
  role?: string;
  bot: boolean;
  accepted?: boolean;
  opened?: boolean;
};
const details: Record<string, string[]> = {
  wolf: ["Werewolf", "หมาป่า", "ร่วมกับฝูงเลือกเหยื่อหนึ่งคนในแต่ละคืน"],
  seer: ["Seer", "ผู้หยั่งรู้", "ตรวจผู้เล่นหนึ่งคนในแต่ละคืนว่าเป็นหมาป่าหรือไม่"],
  doctor: ["Doctor", "หมอ", "ปกป้องหนึ่งคนต่อคืน ห้ามเลือกคนเดิมสองคืนติดกัน"],
  villager: ["Villager", "ชาวบ้าน", "จับพิรุธและโหวตหาหมาป่าในตอนกลางวัน"],
};
export function RoleCard({ role }: { role: string }) {
  const [en, th, text] = details[role];
  return (
    <div className={"tarot " + role}>
      <div className="portrait" />
      <div className="aura" aria-hidden>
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
function fx(c: AudioContext, kind: string) {
  const at = c.currentTime;
  function note(
    freq: number,
    end: number,
    delay: number,
    len: number,
    gain: number,
  ) {
    const o = c.createOscillator(),
      g = c.createGain(),
      t = at + delay;
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(end, t + len);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + Math.min(0.025, len / 4));
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(g).connect(c.destination);
    o.start(t);
    o.stop(t + len);
  }
  function noise(delay: number, len: number, hz: number) {
    const b = c.createBuffer(1, Math.ceil(c.sampleRate * len), c.sampleRate),
      d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++)
      d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 2;
    const n = c.createBufferSource(),
      f = c.createBiquadFilter(),
      g = c.createGain();
    n.buffer = b;
    f.type = "bandpass";
    f.frequency.value = hz;
    g.gain.value = 0.14;
    n.connect(f).connect(g).connect(c.destination);
    n.start(at + delay);
  }
  if (kind === "paper") noise(0, 0.14, 2450);
  if (kind === "heart") {
    note(125, 49, 0, 0.25, 0.14);
    note(100, 50, 0.16, 0.18, 0.09);
  }
  if (kind === "wolf") {
    noise(0, 0.4, 700);
    for (const ratio of [1, 2, 3]) {
      const o = c.createOscillator(),
        g = c.createGain();
      o.frequency.setValueAtTime(185 * ratio, at);
      o.frequency.exponentialRampToValueAtTime(468 * ratio, at + 0.48);
      o.frequency.linearRampToValueAtTime(420 * ratio, at + 1.08);
      o.frequency.exponentialRampToValueAtTime(195 * ratio, at + 2.3);
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(0.09 / ratio ** 2, at + 0.46);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 2.35);
      o.connect(g).connect(c.destination);
      o.start();
      o.stop(at + 2.4);
    }
  }
  if (kind === "seer")
    [740, 988, 1480, 1760].forEach((v, i) => note(v, v, i * 0.14, 1.5, 0.055));
  if (kind === "doctor")
    [330, 415, 494, 660].forEach((v, i) =>
      note(v * 0.91, v, i * 0.16, 1.45, 0.07),
    );
  if (kind === "villager") {
    noise(0, 2, 240);
    for (let i = 0; i < 28; i++)
      noise(
        Math.random() * 1.9,
        0.02 + Math.random() * 0.08,
        900 + Math.random() * 3000,
      );
  }
}
export function Deal({
  remaining,
  players,
  me,
  gm,
  act,
  audio,
  bell,
}: {
  remaining: number;
  players: Seat[];
  me: Seat;
  gm: boolean;
  act: (action: string) => void;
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
    const sounds = [
      ...Array.from({ length: 8 }, (_, i) => i * 130),
      ...Array.from({ length: 24 }, (_, i) => 2000 + i * 120),
      ...Array.from({ length: 8 }, (_, i) => 5100 + i * 140),
      7150,
      7980,
      8720,
    ];
    const timer = setInterval(() => {
      const now = performance.now() - start;
      if (
        audio.current &&
        now - last < 300 &&
        sounds.some((t) => t > last && t <= now)
      )
        fx(audio.current, now > 7000 ? "heart" : "paper");
      last = now;
      setTime(now);
    }, 80);
    return () => {
      alive = false;
      clearInterval(timer);
      release?.();
    };
  }, [start, me.id, audio, ready]);
  useEffect(() => {
    if (me.role && !me.accepted && audio.current) fx(audio.current, me.role);
  }, [me.role, audio]);
  const title = !ready
    ? time < 2000
      ? "สำรับแห่งลานสน"
      : time < 5000
        ? "กำลังสับไพ่"
        : time < 7000
          ? "แจกไพ่ให้ทุกคน"
          : "ชะตาถูกกำหนดแล้ว"
    : gm
      ? "รอผู้เล่นเปิดการ์ด"
      : me.accepted
        ? "รับทราบแล้ว"
        : "บทบาทของคุณ";
  return (
    <section className="deal">
      <div className="dealSound">{bell}</div>
      <div className="dealTitle">
        <small>✦　WEREWOLF　✦</small>
        <h2>{title}</h2>
      </div>
      {!ready ? (
        <div key="shuffle" className="deckStage" ref={deck} />
      ) : gm ? (
        <div className="dealList">
          {players.map((a) => (
            <div key={a.id}>
              <strong>{a.name}</strong>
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
      ) : (
        <div className="dealView">
          {!me.role || me.accepted ? (
            <button
              className="deckBack full"
              aria-label={me.accepted ? "รอผู้เล่นคนอื่น" : "แตะเพื่อพลิกการ์ด"}
              disabled={me.accepted}
              onClick={() => act("flip")}
            >
              {me.accepted ? "รอผู้เล่นคนอื่น" : "แตะเพื่อพลิกการ์ด"}
            </button>
          ) : (
            <RoleCard role={me.role} />
          )}
        </div>
      )}
      <div className="dealFoot">
        {ready && gm && (
          <button className="gold" onClick={() => act("finishDeal")}>
            เริ่มคืนแรก
          </button>
        )}
        {ready && !gm && me.role && !me.accepted && (
          <button className="gold" onClick={() => act("ack")}>
            รับทราบ
          </button>
        )}
        <small>
          {ready
            ? "เข้าสู่คืนแรกอัตโนมัติใน " +
              Math.max(0, Math.ceil((30000 - time) / 1000)) +
              " วินาที"
            : "กล้องและไมค์ปิดชั่วคราวระหว่างแจกไพ่"}
        </small>
      </div>
    </section>
  );
}
