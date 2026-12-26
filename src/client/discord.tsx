import { Mic as MicIcon, MicOff } from "lucide-react";
import { type Mic, micErrors, mutesAll, stillHears, talkStep, voiceCue } from "../shared/discord";
import { opensEyes } from "../shared/night";
import { type Role, roleLabels } from "../shared/roles";

type SetMic = (target: string, mute: boolean) => void;

/** For the GM: who to mute on Discord right now. */
export function DiscordPanel({ phase, silent }: { phase: string; silent: string[] }) {
  const cue = voiceCue(phase, silent);
  return (
    <section className="discordPanel" role="status">
      <small>ไมค์และเสียงใน Discord</small>
      <strong>{cue.title}</strong>
      {cue.hint && <span>{cue.hint}</span>}
    </section>
  );
}

/** For the player it happened to: the silence is the GM's doing, not a broken headset. */
export function VoiceOff({ off, hold }: { off?: boolean; /** Keep its line while empty, so nothing moves when it comes and goes. */ hold?: boolean }) {
  if (!off) return hold ? <div className="voiceOff" aria-hidden="true" /> : null;
  return (
    <div className="voiceOff" role="status">
      <MicOff aria-hidden="true" />
      GM ปิดไมค์และเสียง Discord ของคุณอยู่
    </div>
  );
}

type Table = { phase: string; mics?: Mic[]; silent?: string[]; people: { id: string; name: string; fate?: string; role?: string }[] };

/** For the GM: one button for the whole table, muting or opening. Shown when at least one player can be reached. */
export function MicAll({ s, setMic }: { s: Table; setMic: SetMic }) {
  if (!s.mics?.some((mic) => mic.discord)) return null;
  const ids = (found: Table["people"]) => found.map((p) => p.id);
  const silent = new Set(s.silent);
  const mute = mutesAll(
    s.phase,
    s.mics,
    ids(s.people.filter((p) => p.fate === "left")),
    ids(s.people.filter((p) => silent.has(p.name))),
  );
  const busy = s.mics.some((mic) => mic.busy);
  return (
    <button type="button" className="micAll" disabled={busy} aria-busy={busy} onClick={() => setMic("all", mute)}>
      {mute ? <MicOff aria-hidden="true" /> : <MicIcon aria-hidden="true" />}
      {mute ? "ปิดไมค์ทุกคน" : "เปิดไมค์ทุกคน"}
    </button>
  );
}

/** For the GM: the microphone on a player's own card. Red while muted and deafened. */
export function SeatMic({ mic, name, setMic }: { mic: Mic; name: string; setMic: SetMic }) {
  const label = mic.discord ? (mic.muted ? "เปิดไมค์และเสียง " : "ปิดไมค์และเสียง ") + name : name + " ยังไม่เชื่อม Discord";
  return (
    <div className="seatMic">
      <button
        type="button"
        className={mic.muted ? "muted" : undefined}
        disabled={!mic.discord || mic.busy}
        aria-busy={mic.busy}
        aria-label={label}
        title={mic.discord ? `${label} (${mic.discord})` : label}
        onClick={() => setMic(mic.id, !mic.muted)}
      >
        {mic.muted || !mic.discord ? <MicOff aria-hidden="true" /> : <MicIcon aria-hidden="true" />}
      </button>
      {mic.error ? (
        <em className="micError" role="status">
          {micErrors[mic.error]}
        </em>
      ) : (
        <em>{mic.discord ?? "ยังไม่เชื่อม"}</em>
      )}
    </div>
  );
}

/** For the GM while a role is awake: one press leaves only that role able to hear and speak, the next one ends it. */
export function MicRole({ s, role, setMic }: { s: Table; role: Role; setMic: SetMic }) {
  if (!s.mics?.some((mic) => mic.discord)) return null;
  const awake = new Set(s.people.filter((p) => opensEyes(p.role, role)).map((p) => p.id));
  const step = talkStep(s.mics, awake, s.people.filter((p) => p.fate === "left").map((p) => p.id));
  if (!step) return <small>บทนี้ไม่มีผู้เล่นที่คุยผ่าน Discord ได้</small>;
  const busy = s.mics.some((mic) => mic.busy);
  const failed = s.mics.find((mic) => (awake.has(mic.id) ? mic.error : stillHears(mic.error)))?.error;
  return (
    <>
      <button
        type="button"
        className="micAll"
        disabled={busy}
        aria-busy={busy}
        onClick={() => (step === "open" ? setMic("awake", false) : setMic("all", true))}
      >
        {step === "open" ? <MicIcon aria-hidden="true" /> : <MicOff aria-hidden="true" />}
        {step === "open" ? "คุยกับ" + roleLabels[role] : "ปิดไมค์ทุกคน"}
      </button>
      <small role="status">
        {failed && !busy
          ? micErrors[failed]
          : step === "open"
            ? "เปิดไมค์และเสียงให้บทนี้บทเดียว คนอื่นไม่ได้ยิน"
            : s.mics.some((mic) => mic.discord && awake.has(mic.id))
              ? "บทนี้พูดและได้ยินอยู่บทเดียว"
              : "ยังมีคนจากบทอื่นได้ยินอยู่"}
      </small>
    </>
  );
}
