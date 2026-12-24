import { useEffect, useRef, useState } from "react";
import { BookOpen, Square, Volume2 } from "lucide-react";
import { roleLabels, roleText, teamOf, teams, type Role, type Rules } from "../shared/roles";
import { sharedAudio } from "./audio-core";
import { playRoleReveal } from "./reveal-audio";
import { roleGuides } from "./role-guide";

const PLAY_ERROR = "เล่นเสียงพากย์ไม่สำเร็จ ลองกดอีกครั้ง";
/** Ends the voice that is playing, so two characters never talk over each other. */
let stopCurrent: (() => void) | undefined;

/** Plays the role's subtle reveal cue and its neural Thai voice clip. Call inside a tap for iOS autoplay rules. */
function playRole(role: Role, onEnd: (problem?: string) => void) {
  stopCurrent?.();
  const ctx = sharedAudio();
  const stopSound = ctx ? playRoleReveal(ctx, role, 0.24) : undefined;
  const clip = new Audio(`./assets/voices/${role}.mp3`);
  clip.preload = "auto";
  let ended = false;
  const finish = (problem?: string) => {
    if (ended) return;
    ended = true;
    clearTimeout(limit);
    clip.onended = null;
    clip.onerror = null;
    if (stopCurrent === stop) stopCurrent = undefined;
    onEnd(problem);
  };
  const stop = () => {
    finish();
    stopSound?.();
    clip.pause();
    clip.currentTime = 0;
  };
  const limit = setTimeout(stop, 20000);
  stopCurrent = stop;
  clip.onended = () => finish();
  clip.onerror = () => {
    stopSound?.();
    finish(PLAY_ERROR);
  };
  clip.play().catch((err: unknown) => {
    if (ended) return;
    stopSound?.();
    const msg = err instanceof Error && err.name === "AbortError" ? "" : PLAY_ERROR;
    finish(msg);
  });
  return stop;
}

/** Plays or stops the voice of one card. Never automatic: a card read aloud gives the role away. */
export function VoiceButton({ role }: { role: Role }) {
  const [playing, setPlaying] = useState(false);
  const [problem, setProblem] = useState("");
  const stop = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => stop.current?.(), []);
  const toggle = () => {
    if (playing) return stop.current?.();
    setProblem("");
    setPlaying(true);
    stop.current = playRole(role, (trouble = "") => {
      stop.current = undefined;
      setPlaying(false);
      setProblem(trouble);
    });
  };
  return (
    <>
      <button type="button" className="voiceButton" onClick={toggle}>
        {playing ? <Square aria-hidden="true" /> : <Volume2 aria-hidden="true" />}
        {playing ? "หยุดเสียง" : "ฟังเสียงพากย์"}
        <span className="visually-hidden"> {roleLabels[role]}</span>
      </button>
      <small className="voiceProblem" role="status">{problem}</small>
    </>
  );
}

function GuideBody({ role }: { role: Role }) {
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

/** One role in "วิธีเล่น": the summary is what the card does, the body is how to play it. */
export function RoleGuideItem({ role, rules }: { role: Role; rules: Rules }) {
  const [open, setOpen] = useState(false);
  return (
    <details className="roleGuide" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        <span className={"dealThumb " + role} aria-hidden="true" />
        <span>
          <strong>{roleLabels[role]}</strong>
          <br />
          {roleText(role, rules)}
        </span>
      </summary>
      {open && (
        <div className="guideBody">
          <GuideBody role={role} />
          <VoiceButton role={role} />
        </div>
      )}
    </details>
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
