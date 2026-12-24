import { useEffect, useRef, useState } from "react";
import { BookOpen, LoaderCircle, Square, Volume2 } from "lucide-react";
import { roleLabels, roleText, teamOf, teams, type Role, type Rules } from "../shared/roles";
import { sharedAudio } from "./audio-core";
import { playRoleReveal } from "./reveal-audio";
import { roleGuides } from "./role-guide";

const PLAY_ERROR = "เล่นเสียงพากย์ไม่สำเร็จ ลองกดอีกครั้ง";
type VoiceState = "idle" | "loading" | "playing";
/** Ends the voice that is playing or loading, so two clips never download or overlap at once. */
let stopCurrent: (() => void) | undefined;

/** Loads and plays one role's clip on demand inside a user tap (for iOS autoplay rules). */
function playRole(
  role: Role,
  onState: (state: VoiceState) => void,
  onEnd: (problem?: string) => void,
) {
  stopCurrent?.();
  const ctx = sharedAudio();
  const stopSound = ctx ? playRoleReveal(ctx, role, 0.24) : undefined;
  const clip = new Audio();
  clip.preload = "none";
  clip.src = `./assets/voices/${role}.mp3`;
  let ended = false;
  const finish = (problem?: string) => {
    if (ended) return;
    ended = true;
    clearTimeout(limit);
    clip.onplaying = null;
    clip.onended = null;
    clip.onerror = null;
    if (stopCurrent === stop) stopCurrent = undefined;
    onEnd(problem);
  };
  const stop = () => {
    finish();
    stopSound?.();
    clip.pause();
    clip.removeAttribute("src");
    clip.load();
  };
  const limit = setTimeout(stop, 20000);
  stopCurrent = stop;
  onState("loading");
  clip.onplaying = () => {
    if (!ended) onState("playing");
  };
  clip.onended = () => finish();
  clip.onerror = () => {
    stopSound?.();
    finish(PLAY_ERROR);
  };
  clip.play().then(
    () => {
      if (!ended) onState("playing");
    },
    (err: unknown) => {
      if (ended) return;
      stopSound?.();
      const msg = err instanceof Error && err.name === "AbortError" ? "" : PLAY_ERROR;
      finish(msg);
    },
  );
  return stop;
}

/** Plays or stops the voice of one card. Never automatic: a card read aloud gives the role away. */
export function VoiceButton({ role }: { role: Role }) {
  const [state, setState] = useState<VoiceState>("idle");
  const [problem, setProblem] = useState("");
  const stop = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => stop.current?.(), []);
  const active = state !== "idle";
  const toggle = () => {
    if (active) return stop.current?.();
    setProblem("");
    stop.current = playRole(
      role,
      (next) => setState(next),
      (trouble = "") => {
        stop.current = undefined;
        setState("idle");
        setProblem(trouble);
      },
    );
  };
  const label = state === "loading" ? "กำลังโหลด…" : state === "playing" ? "หยุดเสียง" : "ฟังเสียงพากย์";
  return (
    <>
      <button
        type="button"
        className={"voiceButton" + (active ? " is-playing" : "")}
        aria-pressed={active}
        onClick={toggle}
      >
        {state === "loading" ? (
          <LoaderCircle className="spin" aria-hidden="true" />
        ) : state === "playing" ? (
          <Square aria-hidden="true" />
        ) : (
          <Volume2 aria-hidden="true" />
        )}
        {label}
        <span className="visually-hidden"> {roleLabels[role]}</span>
      </button>
      <small className="voiceProblem" role="status">{problem}</small>
    </>
  );
}

export function GuideBody({ role }: { role: Role }) {
  const { when, tips, line } = roleGuides[role];
  return (
    <>
      <blockquote>“{line}”</blockquote>
      <p><strong>จังหวะของบท</strong> {when}</p>
      <ul>
        {tips.map((tip) => (
          <li key={tip}>{tip}</li>
        ))}
      </ul>
    </>
  );
}

/** The player's own card with its voice, and the guide that takes the card's place when asked for. */
export function RoleReview({ role, rules, children }: { role: Role; rules: Rules; children: React.ReactNode }) {
  const [guide, setGuide] = useState(false);
  return (
    <div className="roleReview">
      {guide ? (
        <section className={"cardGuide " + role} aria-label={"คู่มือ " + roleLabels[role]} tabIndex={0}>
          <h2>{roleLabels[role]}</h2>
          <small>ฝ่าย{teams[teamOf(role)]}</small>
          <p>{roleText(role, rules)}</p>
          <GuideBody role={role} />
        </section>
      ) : (
        children
      )}
      <div className="reviewTools">
        <VoiceButton role={role} />
        <button type="button" aria-pressed={guide} onClick={() => setGuide(!guide)}>
          <BookOpen aria-hidden="true" />
          {guide ? "ดูการ์ด" : "คู่มือบทนี้"}
        </button>
      </div>
      <small className="voiceHint">เสียงพากย์บอกบทของคุณ ใส่หูฟังหรือปิดไมค์ก่อนกด</small>
    </div>
  );
}
