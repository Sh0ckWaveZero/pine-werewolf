import React, {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createRoot } from "react-dom/client";
import {
  BookOpen,
  Volume2,
  VolumeX,
  Maximize,
  Minimize,
  Crown,
  IdCard,
  Trophy,
  VenetianMask,
  LogIn,
  Plus,
  X,
  Copy,
  Mic,
  MicOff,
  Video,
  VideoOff,
  Send,
  LogOut,
  Moon,
  Sun,
  Users,
  UserRound,
  Timer,
  Check,
  Skull,
  Pause,
  Play,
  ChevronRight,
  Radio,
  MessageCircle,
  RotateCcw,
  ScrollText,
  Lock,
  WifiOff,
} from "lucide-react";
import "@fontsource/cinzel/latin-700.css";
import "@fontsource/noto-sans-thai/thai-400.css";
import "@fontsource/noto-sans-thai/thai-600.css";
import "./style.css";
import { Dropdown } from "./dropdown";
import { ChatExpand, ChatGrip, useChatSize } from "./chat-size";
import { TeamEditor, RoleNotice, PhaseExtras, MotionButton, useMotion, type Motion, HealButtons, prompts } from "./expansion";
import {
  DEFAULT_PLAYERS,
  MAX_PLAYERS,
  MIN_PLAYERS,
  roleCountsFor, decks, isWolf, details, ROLES, teams, teamOf, winnerNames, winnerReasons, deckError, roleText, rulesNames, type Counts, type Role, type Rules,
} from "../shared/roles";
import { seatRing } from "./seats";
import { PawPrint, Eye, Cross, House } from "lucide-react";
const roleIcons = { wolf: PawPrint, seer: Eye, doctor: Cross, villager: House };
import { useCountdown } from "./countdown";
import { playChatSound, unlockChatAudio } from "./chat-audio";
import { ClawMarks } from "./claw-marks";
import { startGyro } from "./holo";
import { Deal, RoleCard } from "./reveal";
import { VerdictReveal, VictoryFx, isVictorySide, type ClientVerdict } from "./verdict";
import { History, type GmRound } from "./history";
import { playSeatFlip } from "./verdict-audio";
import { Intro } from "./intro";
import { SeasonCanvas, SeasonPicker, useSeason } from "./season-picker";
import { phaseGuide } from "./phase-guide";
import { releases } from "./releases";
import { RoleReview } from "./role-voice";
const RoleCatalog = lazy(() => import("./role-catalog"));
import { reconnectDelay } from "./reconnect";
import { installAudioUnlock, sharedAudio } from "./audio-core";
import { playDealCue } from "./reveal-audio";
import {
  clearTabSession,
  findSavedRoom,
  loadSavedRooms,
  loadTabSession,
  pruneSavedRooms,
  removeSavedRoom,
  saveTabSession,
  upsertSavedRoom,
  type LiveRoomSummary,
} from "./session";
import { roleLabels as role } from "../shared/roles";
const phases: Record<string, string> = {
  lobby: "ห้องรอ",
  day: "กลางวัน",
  night: "กลางคืน",
  dawn: "รุ่งเช้า",
  vote: "ลงคะแนน",
  hunt: "นายพรานยิง",
  end: "จบเกม",
};
const playerNameOf = (
  s: { phase: string; people: { id: string; name: string }[] },
  id: string,
) => s.people.find((a) => a.id === id)?.name || abstainLabel(s.phase);
/** What declining to pick anyone means in this phase. */
const abstainLabel = (phase: string) =>
  phase === "hunt" ? "ไม่ยิง" : phase === "night" ? "เก็บยาพิษไว้" : "ข้ามโหวต";
const next: Record<string, string> = {
  night: "ประกาศผล",
  dawn: "เริ่มพูดคุย",
  day: "เปิดโหวต",
  vote: "เปิดผลโหวต",
  hunt: "ประกาศผลการยิง",
};
type Person = {
  camera?: boolean;
  id: string;
  name: string;
  bot: boolean;
  ready: boolean;
  online: boolean;
  allowed: boolean;
  opened?: boolean;
  accepted?: boolean;
  role?: string;
  choice?: string;
  locked?: boolean;
  dead: boolean;
  fate?: "wolf" | "vote" | "power" | "left";
  mute: boolean;
};
export type State = {
  power?: Counts;
  counts?: Counts;
  away?: boolean;
  recalled?: boolean;
  recall?: string;
  blockedVote?: boolean;
  partner?: string;
  member?: boolean;
  lost?: boolean;
  disqualified?: string[];
  trial?: string;
  juryVote?: boolean;
  rules?: Rules;
  /** Set while the witch is awake, after everyone else's night. */
  stage?: "witch";
  prey?: string[];
  heal?: string;
  signal?: string;
  ghostRemaining?: number;
  canSignal?: boolean;
  cupidReady?: boolean;
  notice?: string;
  id: string;
  gm: boolean;
  code: string;
  /** Seats in the room, the GM not included. */
  size?: number;
  deck?: number;
  phase: string;
  dealRemaining?: number;
  introRemaining?: number;
  rev: number;
  round: number;
  /** GM only: whether the GM's night-time mic and camera reach the whole table. */
  gmPublic?: boolean;
  /** The tied players' ids, while a second ballot is open. */
  runoff?: string[];
  left: number;
  remainingMs?: number;
  paused: boolean;
  news: string;
  winner: string;
  /** Ids on the winning side, sent once the game is over. */
  winners?: string[];
  verdict?: ClientVerdict;
  history?: GmRound[];
  info: string;
  targets: string[];
  /** Ballots in during a vote, never for whom. */
  voteProgress?: { cast: number; total: number };
  canChat: boolean;
  chat: {
    /** Every message carries the server's sequence number, so the list keys on it. */
    id: number;
    from?: string;
    name: string;
    text: string;
    secret: boolean;
    at?: number;
  }[];
  people: Person[];
};
type MediaLike = {
  readonly streams: Map<string, MediaStream>;
  readonly speaking: ReadonlySet<string>;
  sync(
    self: string,
    peers: string[],
    allowed: boolean,
    resume?: boolean,
    audience?: string[],
    stopTracks?: boolean,
  ): void;
  connect(url: string, token: string): Promise<void>;
  toggle(kind: "audio" | "video"): Promise<void>;
  close(): void;
};
function createLazyMedia(
  sendMsg: (m: object) => void,
  changed: () => void,
  error: (msg: string) => void,
): MediaLike {
  const empty = new Map<string, MediaStream>();
  const nobody: ReadonlySet<string> = new Set();
  let inner: MediaLike | null = null;
  let loading: Promise<MediaLike> | null = null;
  let lastSync:
    | [string, string[], boolean, boolean?, string[]?, boolean?]
    | null = null;
  let closed = false;
  function load(): Promise<MediaLike> {
    if (inner) return Promise.resolve(inner);
    if (!loading) {
      loading = import("./live-media").then(({ LiveMedia }) => {
        const instance = new LiveMedia(sendMsg, changed, error);
        if (closed) {
          instance.close();
        } else {
          inner = instance;
          if (lastSync) instance.sync(...lastSync);
          changed();
        }
        return instance;
      });
    }
    return loading;
  }
  return {
    get streams() {
      return inner ? inner.streams : empty;
    },
    get speaking() {
      return inner ? inner.speaking : nobody;
    },
    sync(self, peers, allowed, resume, audience, stopTracks) {
      if (closed) return;
      lastSync = [self, peers, allowed, resume, audience, stopTracks];
      if (inner) inner.sync(self, peers, allowed, resume, audience, stopTracks);
      else void load();
    },
    async connect(url, token) {
      if (closed) return;
      const instance = await load();
      if (!closed) await instance.connect(url, token);
    },
    async toggle(kind) {
      if (closed) return;
      const instance = await load();
      if (!closed) await instance.toggle(kind);
    },
    close() {
      closed = true;
      lastSync = null;
      inner?.close();
    },
  };
}
installAudioUnlock();
let ws: WebSocket, media: MediaLike, ctx: AudioContext | undefined;
function send(m: object) {
  if (ws?.readyState === 1) ws.send(JSON.stringify(m));
}
function ambient() {
  if (ctx) {
    ctx.close();
    ctx = undefined;
    return false;
  }
  ctx = new AudioContext();
  for (const freq of [110, 164.81, 220.3, 261.63, 329.63]) {
    const o = ctx.createOscillator(),
      gain = ctx.createGain(),
      lfo = ctx.createOscillator(),
      depth = ctx.createGain();
    o.frequency.value = freq;
    gain.gain.value = 0.012;
    depth.gain.value = 0.011;
    lfo.frequency.value = 0.05 + Math.random() * 0.1;
    lfo.connect(depth).connect(gain.gain);
    o.connect(gain).connect(ctx.destination);
    lfo.start();
    o.start();
  }
  return true;
}
function DeadIcon({ fate }: { fate?: string }) {
  return fate === "wolf" ? <ClawMarks /> : <Skull aria-hidden="true" />;
}
function Scene({ fire = false, lit = true }) {
  const ref = useRef<HTMLDivElement>(null);
  const handle = useRef<{ setLit: (on: boolean) => void } | null>(null);
  const litRef = useRef(lit);
  useEffect(() => {
    litRef.current = lit;
  });
  useEffect(() => {
    let stop: (() => void) | undefined,
      active = true;
    // Without WebGL 2, or when the chunk fails to load, the page keeps its still background.
    import("./scene")
      .then((s) => {
        if (!active) return;
        const mounted = s.mount(ref.current!, fire, litRef.current);
        if (!mounted) return;
        stop = mounted.stop;
        handle.current = mounted;
      })
      .catch(() => {});
    return () => {
      active = false;
      handle.current = null;
      stop?.();
    };
  }, [fire]);
  useEffect(() => handle.current?.setLit(lit), [lit]);
  return <div ref={ref} className={fire ? "fire" : "sky"} aria-hidden />;
}
function hasLiveAudio(p: Person): boolean {
  return !!media.streams
    .get(p.id)
    ?.getAudioTracks()
    .some((t) => t.enabled && t.readyState === "live");
}
/** True while this player is talking and the rules let their mic through. */
function isSpeaking(p: Person): boolean {
  return !p.mute && p.allowed && hasLiveAudio(p) && media.speaking.has(p.id);
}
/** Why the rules keep this seat's mic and camera shut right now. */
function lockReason(p: Person, phase: string): string {
  if (p.dead) return "เสียชีวิต ใช้ไมค์และกล้องไม่ได้";
  if (phase === "night" || phase === "dawn") return "ช่วงกลางคืน ห้ามพูด";
  if (phase === "intro" || phase === "deal") return "กำลังแจกบท ปิดไมค์และกล้อง";
  return "ปิดตามกติกาช่วงนี้";
}
/** Mic and camera on a seat: on, off by choice, shut by the rules, or muted by the GM. */
function SeatMedia({
  p,
  self,
  phase,
  inline = false,
}: {
  p: Person;
  self: boolean;
  phase: string;
  inline?: boolean;
}) {
  const state = (on: boolean) =>
    p.mute ? "muted" : !p.allowed ? "blocked" : on ? "on" : "off";
  const kinds = [
    {
      key: "mic",
      st: state(hasLiveAudio(p)),
      name: "ไมค์",
      On: Mic,
      Off: MicOff,
    },
    {
      key: "cam",
      st: state(hasLiveVideo(p, self)),
      name: "กล้อง",
      On: Video,
      Off: VideoOff,
    },
  ] as const;
  const why = {
    on: "เปิดอยู่",
    off: "ปิดอยู่",
    blocked: lockReason(p, phase),
    muted: "GM ระงับ",
  };
  return (
    <div className={inline ? "seatMedia inline" : "seatMedia"}>
      {kinds.map(({ key, st, name, On, Off }) => (
        <i
          key={key}
          className={
            key === "mic" && st === "on" && isSpeaking(p) ? "on speaking" : st
          }
          title={`${name}: ${key === "mic" && st === "on" && isSpeaking(p) ? "กำลังพูด" : why[st]}`}
          role="img"
          aria-label={`${p.name} ${name}: ${why[st]}`}
        >
          {st === "on" ? <On aria-hidden="true" /> : <Off aria-hidden="true" />}
          {(st === "blocked" || st === "muted") && (
            <Lock className="lock" aria-hidden="true" />
          )}
        </i>
      ))}
    </div>
  );
}
function hasLiveVideo(p: Person, self: boolean): boolean {
  const stream = media.streams.get(p.id);
  return !!(
    p.allowed &&
    (self || p.camera) &&
    stream
      ?.getVideoTracks()
      .some((t) => t.enabled && !t.muted && t.readyState === "live")
  );
}
function VoicePlayback({ people, self }: { people: Person[]; self: string }) {
  const speakers = useRef(new Map<string, HTMLAudioElement>());
  const [blocked, setBlocked] = useState(false);
  function play(el: HTMLAudioElement) {
    void el.play().catch((error) => {
      if (error.name === "NotAllowedError" && el.srcObject) setBlocked(true);
    });
  }
  useEffect(() => {
    const active = new Set<string>();
    for (const p of people) {
      if (!p.allowed || !p.online || p.id === self) continue;
      const track = media.streams
        .get(p.id)
        ?.getAudioTracks()
        .find((t) => t.readyState === "live");
      if (!track) continue;
      active.add(p.id);
      const el = speakers.current.get(p.id) ?? new Audio();
      speakers.current.set(p.id, el);
      if ((el.srcObject as MediaStream | null)?.getAudioTracks()[0] !== track) {
        el.srcObject = new MediaStream([track]);
        play(el);
      } else if (el.paused && !blocked) play(el);
    }
    for (const [id, el] of speakers.current)
      if (!active.has(id)) {
        el.pause();
        el.srcObject = null;
        speakers.current.delete(id);
      }
    if (!active.size && blocked) setBlocked(false);
  });
  useEffect(
    () => () => {
      for (const el of speakers.current.values()) {
        el.pause();
        el.srcObject = null;
      }
      speakers.current.clear();
    },
    [],
  );
  return blocked ? (
    <button
      className="gold"
      onClick={() => {
        setBlocked(false);
        speakers.current.forEach(play);
      }}
    >
      <Volume2 />
      แตะเพื่อฟังเสียงผู้เล่น
    </button>
  ) : null;
}
function Feed({
  p,
  self,
  card = false,
  flipped = false,
}: {
  p: Person;
  self: boolean;
  card?: boolean;
  flipped?: boolean;
}) {
  const ref = useRef<HTMLVideoElement>(null),
    stream = media.streams.get(p.id);
  useEffect(() => {
    const v = ref.current!;
    if (v.srcObject !== stream) v.srcObject = stream ?? null;
    if (stream) v.play().catch(() => {});
  });
  const [, redraw] = useState(0);
  const videoTrack = stream?.getVideoTracks()[0];
  useEffect(() => {
    if (!videoTrack) return;
    const update = () => redraw((n) => n + 1);
    videoTrack.addEventListener("mute", update);
    videoTrack.addEventListener("unmute", update);
    if (!videoTrack.muted) update();
    return () => {
      videoTrack.removeEventListener("mute", update);
      videoTrack.removeEventListener("unmute", update);
    };
  }, [videoTrack]);
  const show = hasLiveVideo(p, self);
  return (
    <>
      <video
        ref={ref}
        autoPlay
        playsInline
        muted
        data-remote={!self && p.allowed ? "yes" : undefined}
        width={320}
        height={240}
        aria-hidden="true"
        style={{ opacity: show ? 1 : 0 }}
      />
      {!show && <SeatPicture p={p} card={card} flipped={flipped} />}
    </>
  );
}
/** What a seat shows while no camera is on: the role card, a face-down card, or a mark for the dead. */
function SeatPicture({
  p,
  card,
  flipped,
}: {
  p: Person;
  card: boolean;
  flipped: boolean;
}) {
  if (card && p.role)
    return (
      <>
        <div
          className={"seatRole " + p.role + (p.dead ? " deadCard" : "")}
          aria-hidden="true"
        >
          <div className={"seatCard3d" + (flipped ? " isFlipped" : "")}>
            <div className="seatCardFace front">
              <div className="seatRoleQuad" />
            </div>
            <div className="seatCardFace back" />
          </div>
        </div>
        {p.dead && (
          <span className="seatDeadMark" aria-hidden="true">
            <DeadIcon fate={p.fate} />
          </span>
        )}
      </>
    );
  if (card)
    return (
      <>
        <div
          className={"seatRole hidden" + (p.dead ? " deadCard" : "")}
          aria-hidden="true"
        />
        {p.dead && (
          <span className="seatDeadMark" aria-hidden="true">
            <DeadIcon fate={p.fate} />
          </span>
        )}
      </>
    );
  if (p.dead) return <DeadIcon fate={p.fate} />;
  return <UserRound aria-hidden="true" />;
}
const supportsPopover =
  typeof HTMLElement !== "undefined" &&
  Object.hasOwn(HTMLElement.prototype, "popover");
const gameRoot = new URL("./", location.href);
const invite = new URLSearchParams(location.search).get("room") || "";
function ModalDialog({
  className,
  labelledBy,
  describedBy,
  ariaLabel,
  onClose,
  children,
}: {
  className?: string;
  labelledBy?: string;
  describedBy?: string;
  ariaLabel?: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const onCloseRef = useRef(onClose);

  // The latest close callback for the dialog's close listener, written after
  // commit so render stays pure.
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    const dialog = ref.current!;
    let active = true;

    if (!dialog.open) dialog.showModal();
    const target =
      dialog.querySelector<HTMLElement>("[data-autofocus], [autofocus]") ??
      dialog.querySelector<HTMLElement>(
        "button.gold, input:not([type=hidden])",
      );
    target?.focus();

    const handleCancel = (e: Event) => {
      e.preventDefault();
    };
    const handleClose = () => {
      if (active) onCloseRef.current();
    };
    dialog.addEventListener("cancel", handleCancel);
    dialog.addEventListener("close", handleClose);

    return () => {
      active = false;
      dialog.removeEventListener("cancel", handleCancel);
      dialog.removeEventListener("close", handleClose);
      if (dialog.open) dialog.close();
    };
  }, []);

  return (
    <dialog
      ref={ref}
      className={className}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      aria-label={ariaLabel}
      {...({ closedby: "none" } as Record<string, string>)}
    >
      {children}
    </dialog>
  );
}
function ChoiceModal({
  title,
  name,
  cancel,
  confirmChoice,
}: {
  title: string;
  name: string;
  cancel: () => void;
  confirmChoice: () => void;
}) {
  const titleId = useId();
  const nameId = useId();
  return (
    <ModalDialog
      className="choice"
      labelledBy={titleId}
      describedBy={nameId}
      onClose={cancel}
    >
      <section>
        <button
          type="button"
          className="close"
          aria-label="ปิด"
          onClick={cancel}
        >
          <X aria-hidden="true" />
        </button>
        <div className="ornament">
          <i />
          <span>✦</span>
          <img src="./assets/wolf-moon.svg" alt="" width={64} height={64} />
          <span>✦</span>
          <i />
        </div>
        <h1 id={titleId}>{title}</h1>
        <strong id={nameId}>{name}</strong>
        <div className="choiceActions">
          <button type="button" onClick={cancel}>
            ยกเลิก
          </button>
          <button
            type="button"
            className="gold"
            data-autofocus=""
            onClick={confirmChoice}
          >
            <Check aria-hidden="true" />
            ยืนยัน
          </button>
        </div>
      </section>
    </ModalDialog>
  );
}

type Season = ReturnType<typeof useSeason>;
type Countdown = ReturnType<typeof useCountdown>;
type Toast = (msg: string) => void;
type SetModal = React.Dispatch<React.SetStateAction<string>>;
type SetChoice = React.Dispatch<React.SetStateAction<string>>;
type SetConfirmKind = React.Dispatch<React.SetStateAction<"" | "leave" | "next">>;
/** Why the verdict card is on screen: a new verdict opened it, or the GM asked to see it again. */
type VerdictCard = "auto" | "manual" | null;
type SetVerdictCard = React.Dispatch<React.SetStateAction<VerdictCard>>;

/** Whether one of a player's own tracks of a kind is live and enabled. */
function mediaEnabled(id: string, kind: string) {
  return !!media.streams
    .get(id)
    ?.getTracks()
    .some((t) => t.kind === kind && t.enabled && t.readyState === "live");
}
/** Asks the server which saved rooms are still live, when a socket is open. */
function probeSavedRooms(
  setLiveRooms: React.Dispatch<React.SetStateAction<LiveRoomSummary[]>>,
) {
  const saved = loadSavedRooms();
  if (saved.length === 0) {
    setLiveRooms([]);
    return;
  }
  if (ws?.readyState === 1) {
    send({
      type: "probe",
      sessions: saved.map(({ code, token }) => ({ code, token })),
    });
  }
}
/** Everything the room's pieces need to know about the current state, worked out in one place. */
function roomFacts(s: State | undefined) {
  const me = s?.people.find((a) => a.id === s.id),
    players = s?.people.slice(1) ?? [],
    gm = s?.people[0],
    // An older server does not send the size; its rooms have eight seats.
    seats = s?.size ?? DEFAULT_PLAYERS,
    ring = seatRing(seats),
    humans = players.filter((a) => !a.bot).length,
    lobby = s?.phase === "lobby",
    end = s?.phase === "end",
    daylight =
      s?.phase === "dawn" ||
      s?.phase === "day" ||
      s?.phase === "vote" ||
      s?.phase === "hunt",
    actionable = s?.phase === "night" || s?.phase === "vote" || s?.phase === "hunt",
    targetIds = new Set(s?.targets ?? []),
    readyCount = players.filter((player) => player.ready && player.online).length,
    allPlayersReady = players.length === seats && readyCount === seats;
  const playerName = (id: string) =>
    s?.people.find((a) => a.id === id)?.name || abstainLabel(s?.phase ?? "");
  const act = (type: string, target?: string, value?: boolean | number) =>
    send({ type, target, value, rev: s?.rev });
  return {
    me,
    players,
    gm,
    seats,
    deck: s?.deck ?? 0,
    counts: s?.counts ?? roleCountsFor(seats, s?.deck),
    custom: !!s?.counts,
    rules: s?.rules ?? ("classic" as Rules),
    power: s?.power,
    ring,
    humans,
    lobby,
    end,
    daylight,
    actionable,
    targetIds,
    readyCount,
    allPlayersReady,
    playerName,
    act,
  };
}
export type Room = ReturnType<typeof roomFacts>;
/** What the game socket needs from the app to pass on what the server says. */
type SocketHost = {
  setStatus: React.Dispatch<React.SetStateAction<boolean>>;
  setAv: React.Dispatch<React.SetStateAction<string>>;
  refresh: React.Dispatch<React.SetStateAction<number>>;
  toast: Toast;
  setLiveRooms: React.Dispatch<React.SetStateAction<LiveRoomSummary[]>>;
  setState: React.Dispatch<React.SetStateAction<State | undefined>>;
  setFormError: React.Dispatch<React.SetStateAction<string>>;
  setModal: SetModal;
  modalRef: React.RefObject<string>;
  resumingRef: React.RefObject<{ code: string; auto: boolean } | null>;
};
/** Opens the game socket and keeps it reconnecting. Returns what closes it for good. */
function openGameSocket(h: SocketHost) {
  const activeCodeRef = { current: "" },
    lastMediaPhaseRef = { current: { room: "", phase: "" } };
  let stopped = false;
  let reconnectAttempt = 0;
  let reconnectTimer: number | undefined;
  let stableTimer: number | undefined;
  function clearStableTimer() {
    if (stableTimer !== undefined) {
      window.clearTimeout(stableTimer);
      stableTimer = undefined;
    }
  }
  function scheduleReconnect(delay: number) {
    if (stopped) return;
    if (reconnectTimer !== undefined) window.clearTimeout(reconnectTimer);
    reconnectTimer = window.setTimeout(() => {
      reconnectTimer = undefined;
      connect();
    }, delay);
  }
  function connect() {
    if (stopped) return;
    const endpoint = new URL("ws", gameRoot);
    endpoint.protocol = location.protocol === "https:" ? "wss:" : "ws:";
    const socket = (ws = new WebSocket(endpoint));
    let requested = false;
    const current = (media = createLazyMedia(
      send,
      () => h.refresh((n) => n + 1),
      h.toast,
    ));
    h.setAv("connecting");
    socket.onopen = () => {
      if (stopped) {
        socket.close(1000, "Page closed");
        return;
      }
      h.setStatus(true);
      clearStableTimer();
      stableTimer = window.setTimeout(() => {
        stableTimer = undefined;
        if (!stopped && ws === socket && socket.readyState === WebSocket.OPEN)
          reconnectAttempt = 0;
      }, 10_000);
      const currentInvite =
        new URLSearchParams(location.search).get("room") || "";
      const tabSaved = loadTabSession();
      if (tabSaved && (!currentInvite || currentInvite === tabSaved.code)) {
        h.resumingRef.current = { code: tabSaved.code, auto: true };
        send({ type: "resume", code: tabSaved.code, token: tabSaved.token });
      } else {
        probeSavedRooms(h.setLiveRooms);
      }
    };
    socket.onmessage = (e) => {
      if (stopped || ws !== socket) return;
      const m = JSON.parse(e.data);
      if (m.type === "state" || m.type === "probeResult") {
        reconnectAttempt = 0;
        clearStableTimer();
      }
      if (m.type === "probeResult") {
        const list = Array.isArray(m.rooms)
          ? (m.rooms as LiveRoomSummary[])
          : [];
        pruneSavedRooms(list.map((r) => r.code));
        h.setLiveRooms(list);
        return;
      }
      if (m.type === "error") {
        if (h.resumingRef.current) {
          const failed = h.resumingRef.current;
          h.resumingRef.current = null;
          clearTabSession();
          removeSavedRoom(failed.code);
          h.setLiveRooms((list) => list.filter((r) => r.code !== failed.code));
          h.setState(undefined);
          if (!failed.auto) {
            if (
              h.modalRef.current === "create" ||
              h.modalRef.current === "join"
            ) {
              h.setFormError(m.error);
            } else {
              h.toast(m.error);
            }
          } else {
            probeSavedRooms(h.setLiveRooms);
          }
        } else {
          if (h.modalRef.current === "create" || h.modalRef.current === "join") {
            h.setFormError(m.error);
          } else {
            h.toast(m.error);
          }
        }
        return;
      }
      if (m.type === "tick") {
        h.setState((old) =>
          old ? { ...old, left: m.left, remainingMs: m.remainingMs } : old,
        );
        return;
      }
      if (m.type === "ticket") {
        current
          .connect(m.url, m.token)
          .then(() => {
            if (ws === socket) send({ type: "mediaJoined" });
          })
          .catch(() => {
            if (ws === socket) h.setAv("error");
          });
        return;
      }
      if (m.type === "mediaStatus") {
        h.setAv(m.ok ? "ready" : m.offline ? "offline" : "error");
        return;
      }
      if (m.type !== "state") return;
      h.resumingRef.current = null;
      activeCodeRef.current = m.code;
      const me = m.people.find((p: Person) => p.id === m.id);
      saveTabSession({ code: m.code, token: m.token });
      upsertSavedRoom({
        code: m.code,
        token: m.token,
        name: me?.name,
        gm: !!m.gm,
      });
      h.setLiveRooms([]);
      const stopWolfTracks =
        isWolf(me.role) &&
        !me.dead &&
        lastMediaPhaseRef.current.room === m.code &&
        lastMediaPhaseRef.current.phase === "vote" &&
        m.phase === "night";
      media.sync(
        m.id,
        m.away ? [] : m.people
          .filter((p: Person) => p.id !== m.id && p.online && !p.bot)
          .map((p: Person) => p.id),
        me.allowed,
        m.gm,
        // Apply the private night audience before changing or stopping any local tracks.
        isWolf(me.role) &&
          !me.dead &&
          (m.phase === "night" || m.phase === "dawn")
          ? [
              m.people[0].id,
              ...m.people
                .filter(
                  (p: Person) =>
                    p.allowed &&
                    !p.dead &&
                    p.id !== m.id &&
                    p.id !== m.people[0].id,
                )
                .map((p: Person) => p.id),
            ]
          : m.gm && m.phase === "night" && !m.gmPublic
            ? m.people
                .filter((p: Person) => isWolf(p.role) && !p.dead && !p.bot)
                .map((p: Person) => p.id)
            : undefined,
        // A mic left open for public introductions must not carry into the
        // private wolf channel. Players can choose to turn it back on.
        stopWolfTracks,
      );
      lastMediaPhaseRef.current = { room: m.code, phase: m.phase };
      if (!requested) {
        requested = true;
        send({ type: "mediaTicket" });
      }
      if (m.phase === "intro") h.setModal("");
      h.setState(m);
      // The reveal stays open while players chat after the game; it clears with the phase.
      h.setModal((v) =>
        v === "rules" ||
        (v === "role" && m.phase !== "lobby") ||
        (v === "history" && m.phase === "end")
          ? v
          : "",
      );
    };
    socket.onclose = (e) => {
      clearStableTimer();
      if (ws !== socket) {
        current.close();
        return;
      }
      h.setStatus(false);
      current.close();
      if (stopped) return;
      if (e.code === 4001) {
        clearTabSession();
        if (activeCodeRef.current) removeSavedRoom(activeCodeRef.current);
        activeCodeRef.current = "";
        h.setState(undefined);
        history.replaceState(null, "", gameRoot);
        location.reload();
        return;
      }
      if (e.code === 4003) {
        clearTabSession();
        activeCodeRef.current = "";
        h.setLiveRooms([]);
        h.setState(undefined);
        history.replaceState(null, "", gameRoot);
        h.toast("เปิดห้องนี้ในแท็บอื่นแล้ว");
        scheduleReconnect(250);
        return;
      }
      scheduleReconnect(reconnectDelay(reconnectAttempt++));
    };
  }
  connect();
  return () => {
    stopped = true;
    if (reconnectTimer !== undefined) window.clearTimeout(reconnectTimer);
    clearStableTimer();
    if (ws && ws.readyState < WebSocket.CLOSING)
      ws.close(1000, "Page closed");
    media?.close();
  };
}

/** One notice at a time, announced to assistive technology and dismissed by itself. */
function useToast() {
  const [notice, note] = useState(""),
    [liveNotice, setLiveNotice] = useState("");
  const timer = useRef(0),
    liveTimer = useRef(0),
    toastRef = useRef<HTMLDivElement>(null),
    lastFocusRef = useRef<HTMLElement | null>(null);
  const dismissToast = useCallback((manual = false) => {
    clearTimeout(timer.current);
    const el = toastRef.current as
      (HTMLDivElement & { hidePopover?: () => void }) | null;
    if (el && supportsPopover) {
      try {
        if (el.matches(":popover-open")) el.hidePopover?.();
      } catch {}
    }
    note("");
    if (manual) {
      const prior = lastFocusRef.current;
      lastFocusRef.current = null;
      if (prior && prior.isConnected) prior.focus();
    }
  }, []);
  const scheduleDismiss = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      if (toastRef.current?.contains(document.activeElement)) return;
      dismissToast(false);
    }, 3500);
  }, [dismissToast]);
  const toast = useCallback((msg: string) => {
    if (!toastRef.current?.contains(document.activeElement)) {
      lastFocusRef.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
    }
    note(msg);
    if ("ariaNotify" in document) {
      (
        document as unknown as { ariaNotify: (text: string) => void }
      ).ariaNotify(msg);
    } else {
      clearTimeout(liveTimer.current);
      setLiveNotice("");
      liveTimer.current = window.setTimeout(() => setLiveNotice(msg), 20);
    }
    scheduleDismiss();
  }, [scheduleDismiss]);
  useEffect(() => {
    const el = toastRef.current as
      | (HTMLDivElement & {
          showPopover?: () => void;
          hidePopover?: () => void;
        })
      | null;
    if (!notice || !supportsPopover || !el) return;
    try {
      if (!el.matches(":popover-open")) el.showPopover?.();
    } catch {}
    return () => {
      try {
        if (el.matches(":popover-open")) el.hidePopover?.();
      } catch {}
    };
  }, [notice]);
  return {
    notice,
    liveNotice,
    toastRef,
    timer,
    toast,
    dismissToast,
    scheduleDismiss,
  };
}
/** The saved rooms on the start page: returning to one, hiding one, and refreshing them when the tab comes back. */
function useSavedRooms(
  toast: Toast,
  setFormError: React.Dispatch<React.SetStateAction<string>>,
) {
  const [liveRooms, setLiveRooms] = useState<LiveRoomSummary[]>([]);
  const inRoomRef = useRef(false),
    resumingRef = useRef<{ code: string; auto: boolean } | null>(null);
  function resumeRoom(targetCode: string) {
    const saved = findSavedRoom(targetCode);
    if (!saved) {
      const normalized = targetCode.trim().toUpperCase();
      setLiveRooms((list) => list.filter((r) => r.code !== normalized));
      toast("เซสชันห้องนี้หมดอายุแล้ว");
      return;
    }
    resumingRef.current = { code: saved.code, auto: false };
    setFormError("");
    send({ type: "resume", code: saved.code, token: saved.token });
  }
  function dismissSavedRoom(targetCode: string) {
    const normalized = targetCode.trim().toUpperCase();
    removeSavedRoom(normalized);
    setLiveRooms((list) => list.filter((r) => r.code !== normalized));
  }
  useEffect(() => {
    const refreshRooms = () => {
      if (!inRoomRef.current && ws?.readyState === 1) probeSavedRooms(setLiveRooms);
    };
    window.addEventListener("focus", refreshRooms);
    window.addEventListener("storage", refreshRooms);
    return () => {
      window.removeEventListener("focus", refreshRooms);
      window.removeEventListener("storage", refreshRooms);
    };
  }, []);
  return {
    liveRooms,
    setLiveRooms,
    resumeRoom,
    dismissSavedRoom,
    inRoomRef,
    resumingRef,
  };
}
/** Keeps the browser tab's title in step with the room and its phase. */
function useDocumentTitle(s: State | undefined) {
  useEffect(() => {
    document.title = s
      ? `ห้อง ${s.code} · ${phases[s.phase] ?? s.phase} | Werewolf · คืนหอนหลอนหมาป่า`
      : "Werewolf · คืนหอนหลอนหมาป่า";
  }, [s?.code, s?.phase]);
}
/** The phone's chat and GM sheets: whether each is open, the page lock, the log's scroll, and what is unread. */
function useChatSheet(s: State, muted: boolean) {
  const [mobileChatOpen, setOpen] = useState(false),
    [mobileInfoOpen, setMobileInfoOpen] = useState(false);
  const log = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const latestId = s.chat.length ? (s.chat[s.chat.length - 1].id ?? 0) : 0;
  // The newest message when the room opened on this screen, and whenever the chat sheet was
  // opened or closed since. Messages up to it are read; later ones from other people count
  // as unread while the sheet is closed. The hook lives in GameRoom, which starts afresh
  // with every room, so the first value is that room's starting point.
  const [seenId, setSeenId] = useState(latestId);
  const unreadChat = mobileChatOpen
    ? 0
    : s.chat.filter((c) => c.from && c.from !== s.id && c.id > seenId).length;
  const openSheet = useCallback(() => {
    opener.current = document.activeElement as HTMLElement | null;
    setSeenId(latestId);
    setOpen(true);
  }, [latestId]);
  const openInfo = useCallback(() => {
    opener.current = document.activeElement as HTMLElement | null;
    setMobileInfoOpen(true);
  }, []);
  const closeChat = useCallback(() => {
    setSeenId(latestId);
    setOpen(false);
  }, [latestId]);
  /** Closes whatever sheets are open. Only an open chat sheet counts its messages as read. */
  const closeSheets = useCallback(() => {
    if (mobileChatOpen) closeChat();
    setMobileInfoOpen(false);
  }, [mobileChatOpen, closeChat]);
  const lastChatId = s?.chat.length ? s.chat[s.chat.length - 1]?.id : undefined;
  useEffect(() => {
    // A hidden sheet has no layout, so scroll again once it is shown.
    const toEnd = () => {
      if (log.current) log.current.scrollTop = log.current.scrollHeight;
    };
    toEnd();
    const frame = requestAnimationFrame(toEnd);
    return () => cancelAnimationFrame(frame);
  }, [s?.chat.length, lastChatId, mobileChatOpen]);
  useEffect(() => {
    // Freeze the page behind the open chat sheet (the CSS only applies on phones).
    document.documentElement.classList.toggle("chatLock", mobileChatOpen || mobileInfoOpen);
    return () => document.documentElement.classList.remove("chatLock");
  }, [mobileChatOpen, mobileInfoOpen]);
  useEffect(() => {
    if (!mobileChatOpen && !mobileInfoOpen) return;
    const dismiss = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      closeSheets();
    };
    window.addEventListener("keydown", dismiss);
    return () => window.removeEventListener("keydown", dismiss);
  }, [mobileChatOpen, mobileInfoOpen, closeSheets]);
  // On phones an open sheet covers the room, so the keyboard moves into it, and back to the button
  // that opened it afterwards. The room behind is inert meanwhile.
  const wide = useWide();
  const sheetOpen = !wide && (mobileChatOpen || mobileInfoOpen);
  const sheet = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!sheetOpen) return;
    const close = [...(sheet.current?.querySelectorAll<HTMLElement>(".minimizeChat") ?? [])];
    close.find((button) => button.checkVisibility())?.focus();
    return () => opener.current?.focus();
  }, [sheetOpen]);
  // The receive sound for a message from someone else. Messages that were already in the
  // room on arriving stay silent.
  const heard = useRef({ code: "", id: 0 });
  useEffect(() => {
    const before = heard.current.code === s.code ? heard.current.id : latestId;
    heard.current = { code: s.code, id: latestId };
    const newestOther = [...s.chat]
      .reverse()
      .find((c) => c.from && c.from !== s.id && c.id > before);
    if (newestOther) playChatSound(newestOther.secret ? "secret" : "receive", muted);
  }, [s.code, s.id, s.chat, latestId, muted]);
  return {
    mobileChatOpen,
    mobileInfoOpen,
    setMobileInfoOpen,
    sheet,
    sheetOpen,
    openInfo,
    openSheet,
    closeChat,
    closeSheets,
    unreadChat,
    log,
  };
}
type ChatPanels = ReturnType<typeof useChatSheet>;
/** A small cue when this player's own ready flag turns on. */
function useReadyCue(s: State | undefined, room: Room, muted: boolean) {
  const { lobby, me } = room;
  const previousOwnReady = useRef<{ code: string; ready: boolean | null }>({
    code: "",
    ready: null,
  });
  useEffect(() => {
    if (!s || !lobby || s.gm || !me) {
      previousOwnReady.current = { code: s?.code ?? "", ready: null };
      return;
    }
    const ready = !!me.ready;
    const previous = previousOwnReady.current;
    if (
      previous.code === s.code &&
      previous.ready === false &&
      ready &&
      !muted
    ) {
      const audioContext = sharedAudio();
      if (audioContext) playDealCue(audioContext, "ready");
    }
    previousOwnReady.current = { code: s.code, ready };
  }, [s?.code, lobby, s?.gm, me?.ready, muted]);
}
/** Keeps the server told whether this player's camera is sending. */
function useCameraSync(s: State | undefined, room: Room, online: boolean) {
  const { me } = room;
  const camera = s && !!mediaEnabled(s.id, "video");
  useEffect(() => {
    if (s && online && !!me?.camera !== camera)
      send({ type: "camera", value: camera });
  }, [camera, online, s?.id, me?.camera]);
}

/** The season, sound and fullscreen switches, shared by the menu and the room. */
function Tools({
  season,
  sound,
  onToggleSound,
  full,
}: {
  season: Season;
  sound: boolean;
  onToggleSound: () => void;
  full: boolean;
}) {
  return (
    <div className="tools">
      <SeasonPicker
        pref={season.pref}
        active={season.active}
        choose={season.choose}
      />
      <button
        type="button"
        title={sound ? "ปิดเสียงบรรยากาศ" : "เปิดเสียงบรรยากาศ"}
        aria-label={sound ? "ปิดเสียงบรรยากาศ" : "เปิดเสียงบรรยากาศ"}
        onClick={onToggleSound}
      >
        {sound ? (
          <Volume2 aria-hidden="true" />
        ) : (
          <VolumeX aria-hidden="true" />
        )}
      </button>
      {document.fullscreenEnabled && (
        <button
          type="button"
          title="เต็มหน้าจอ"
          aria-label={full ? "ออกจากเต็มหน้าจอ" : "เต็มหน้าจอ"}
          onClick={() =>
            full
              ? document.exitFullscreen()
              : document.documentElement.requestFullscreen()
          }
        >
          {full ? (
            <Minimize aria-hidden="true" />
          ) : (
            <Maximize aria-hidden="true" />
          )}
        </button>
      )}
    </div>
  );
}
/** The start page: saved rooms to return to, and the three ways in. */
function HomeMenu({
  liveRooms,
  online,
  resumeRoom,
  dismissSavedRoom,
  setModal,
}: {
  liveRooms: LiveRoomSummary[];
  online: boolean;
  resumeRoom: (code: string) => void;
  dismissSavedRoom: (code: string) => void;
  setModal: SetModal;
}) {
  return (
    <main>
      <Scene />
      <div className="menu">
        <div className="ornament">
          <i />
          <span>✦</span>
          <img src="./assets/wolf-moon.svg" alt="" width={64} height={64} />
          <span>✦</span>
          <i />
        </div>
        <h1>Werewolf</h1>
        <div className="subtitle">คืนหอนหลอนหมาป่า</div>
        {liveRooms.length > 0 && (
          <div className="resumeList">
            {liveRooms.slice(0, 2).map((r) => (
              <div key={r.code} className="resumeCard">
                <div className="resumeTop">
                  <span className="resumeBadge">ห้อง {r.code}</span>
                  <button
                    type="button"
                    className="resumeDismiss"
                    aria-label="ซ่อนห้องเดิม"
                    title="ซ่อนห้องเดิม"
                    onClick={() => dismissSavedRoom(r.code)}
                  >
                    <X aria-hidden="true" />
                  </button>
                </div>
                <div className="resumeInfo">
                  <strong>
                    {r.name}
                    {r.gm ? " · GM" : ""}
                  </strong>
                  <small>
                    {phases[r.phase] ?? r.phase}
                    {r.round ? ` · รอบ ${r.round}` : ""} · {r.players}/
                    {r.size ?? DEFAULT_PLAYERS} คน
                    {r.activeHere ? " · เปิดอยู่แท็บอื่น" : ""}
                  </small>
                </div>
                <button
                  type="button"
                  className="gold"
                  disabled={!online}
                  onClick={() => resumeRoom(r.code)}
                >
                  <RotateCcw aria-hidden="true" />
                  กลับเข้าห้องเดิม
                </button>
              </div>
            ))}
          </div>
        )}
        <div className="actions">
          <button
            type="button"
            className="gold"
            onClick={() => setModal("create")}
          >
            <Plus aria-hidden="true" />
            สร้างห้อง
          </button>
          <button type="button" onClick={() => setModal("join")}>
            <LogIn aria-hidden="true" />
            เข้าร่วมห้อง
          </button>
          <button
            type="button"
            className="plain"
            onClick={() => setModal("rules")}
          >
            <BookOpen aria-hidden="true" />
            วิธีเล่น
          </button>
        </div>
      </div>
      <footer>
        <span>
          <b className={online ? "on" : ""} aria-hidden="true" />
          {online ? "เชื่อมต่อแล้ว" : "กำลังเชื่อมต่อ"}
        </span>
        <WhatsNewButton open={() => setModal("news")} />
        <span>
          <Users aria-hidden="true" />
          {MIN_PLAYERS}–{MAX_PLAYERS} ผู้เล่น + 1 Game Master
        </span>
      </footer>
    </main>
  );
}
/** The room's name bar with the invite link, the rules and the season. */
function RoomHeader({
  s,
  toast,
  setInviteLink,
  setModal,
  season,
  room,
  av,
  online,
  setChoice,
  setConfirmKind,
  inert,
}: ControlsProps & {
  inert: boolean;
  toast: Toast;
  setInviteLink: React.Dispatch<React.SetStateAction<string>>;
  setModal: SetModal;
  season: Season;
}) {
  const wide = useWide();
  return (
    <header inert={inert}>
      <strong>Werewolf</strong>
      <button
        type="button"
        onClick={async () => {
          const link = new URL("?room=" + s.code, gameRoot).href;
          try {
            await navigator.clipboard.writeText(link);
            toast("คัดลอกลิงก์เชิญแล้ว");
          } catch {
            setInviteLink(link);
          }
        }}
      >
        ห้อง {s.code} <Copy aria-hidden="true" />
      </button>
      <button
        type="button"
        title="วิธีเล่น"
        aria-label="วิธีเล่น"
        onClick={() => setModal("rules")}
      >
        <BookOpen aria-hidden="true" />
      </button>
      <SeasonPicker
        className="headerSeason"
        pref={season.pref}
        active={season.active}
        choose={season.choose}
      />
      {wide && (
        <RoomControls s={s} room={room} av={av} online={online} setChoice={setChoice} setConfirmKind={setConfirmKind} />
      )}
    </header>
  );
}
/** Shown over the board while the socket is down and reconnecting. */
function ConnectionBanner({ online }: { online: boolean }) {
  if (online) return null;
  return (
    <div className="connBanner" role="status">
      <WifiOff aria-hidden="true" />
      ขาดการเชื่อมต่อ · กำลังเชื่อมใหม่…
    </div>
  );
}
/** Above the seats: the phase and clock, what to do now, the seer's last result and the ready button. */
type PhaseProps = {
  s: State;
  room: Room;
  panels: ChatPanels;
  setModal: SetModal;
  online: boolean;
  countdown: Countdown;
};
function PhaseBar(props: PhaseProps) {
  const sky = useMotion();
  return (
    <>
      <PhaseExtras s={props.s} room={props.room} motion={sky.motion} />
      <PhaseStatus {...props} sky={sky} />
      {props.room.end && props.s.winner ? <EndBanner {...props} /> : <PhaseGuide {...props} />}
      <SeerResult {...props} />
      <LobbyReady {...props} />
    </>
  );
}
/** The phase name, the round or the ballots in, and the clock and sheet buttons. */
function PhaseStatus(props: PhaseProps & { sky: Motion }) {
  return (
    <>
      <div className="phase">
        <PhaseInfo {...props} />
        <PhaseTools {...props} />
      </div>
    </>
  );
}
/** The phase with its icon, and under it the round, the vote count or the seats filled. */
function PhaseInfo({ s, room }: PhaseProps) {
  const { players, seats, lobby, end } = room;
  return (
    <div className="phaseInfo">
      <span className="phaseName" role="heading" aria-level={1}>
        {s.phase === "night" || lobby ? (
          <Moon aria-hidden="true" />
        ) : (
          <Sun aria-hidden="true" />
        )}
        {s.runoff ? "โหวตใหม่" : phases[s.phase]}
      </span>
      {lobby ? (
        <span className="phaseMeta">
          {players.length}/{seats} คน
        </span>
      ) : !end ? (
        <>
          <span className="phaseMeta">รอบ {s.round}</span>
          {s.phase === "vote" && s.voteProgress && (
            <span className="phaseMeta voteProgress" role="status">
              โหวตแล้ว {s.voteProgress.cast}/{s.voteProgress.total}
            </span>
          )}
        </>
      ) : null}
    </div>
  );
}
/** On the right of the phase: the sheets and the role card on phones, then the clock and its bell. */
function PhaseTools({ s, room, panels, setModal, countdown, sky }: PhaseProps & { sky: Motion }) {
  return (
    <>
      <div className="phaseTools">
        <SheetButtons s={s} room={room} panels={panels} setModal={setModal} />
        <MotionButton {...sky} />
      {!!s.left && (
        <span className={"clock " + countdown.level}>
          <Timer aria-hidden="true" />
          {s.paused
            ? "พักเกม"
            : Math.floor(countdown.displayLeft / 60) +
              ":" +
              String(countdown.displayLeft % 60).padStart(2, "0")}
        </span>
      )}
      {countdown.button}
      </div>
    </>
  );
}
/** The role card and the GM and chat sheets, which phones reach from here. */
function SheetButtons({
  s,
  room,
  panels,
  setModal,
}: {
  s: State;
  room: Room;
  panels: ChatPanels;
  setModal: SetModal;
}) {
  const { me, lobby } = room;
  const { mobileInfoOpen, openInfo, mobileChatOpen, openSheet, unreadChat } = panels;
  return (
    <>
      {!s.gm && !lobby && me?.role && (
        <button
          type="button"
          className="roleCardToggle"
          title={"ดูการ์ด · " + role[me.role]}
          aria-label={"ดูการ์ด · " + role[me.role]}
          onClick={() => {
            startGyro(); // no-op once started; covers a reload after the deal
            setModal("role");
          }}
        >
          {/* The same icon for every role, so the button gives nothing away over a shoulder. */}
          <IdCard aria-hidden="true" />
        </button>
      )}
      {!s.gm && (
        <button
          type="button"
          className="mobileInfoToggle"
          aria-label="เปิดข้อมูล GM"
          aria-expanded={mobileInfoOpen}
          onClick={openInfo}
        >
          <Crown aria-hidden="true" />
        </button>
      )}
      <button
        type="button"
        className="mobileChatToggle"
        aria-label="เปิดแชต"
        aria-expanded={mobileChatOpen}
        onClick={openSheet}
      >
        <MessageCircle aria-hidden="true" />
        {unreadChat > 0 && <span className="unreadBadge">{unreadChat > 99 ? "99+" : unreadChat}</span>}
      </button>
    </>
  );
}

/** The result, in place of the guide once the game is over: who won, why, and how this player did. */
function EndBanner({ s, room }: PhaseProps) {
  const won = !!s.winners?.includes(s.id);
  const names = room.players.filter((a) => s.winners?.includes(a.id)).map((a) => a.name);
  return (
    <div className={"endBanner " + s.winner} role="status">
      <Trophy aria-hidden="true" />
      <div>
        <strong>{winnerNames[s.winner]}ชนะ</strong>
        <span>{winnerReasons[s.winner]}</span>
        {names.length > 0 && <span>ผู้ชนะ · {names.join(", ")}</span>}
      </div>
      {!s.gm && room.me && s.winners && <b className={won ? "won" : "lost"}>{won ? "คุณชนะ" : "คุณแพ้"}</b>}
    </div>
  );
}
/** What this person should do now, with the button to lock in their choice. */
function PhaseGuide({ s, room, online }: PhaseProps) {
  const { me, players, lobby, seats, actionable, act } = room;
  const guide = s
    ? phaseGuide({
        phase: s.phase,
        gm: s.gm,
        dead: !!me?.dead,
        role: s.phase === "night" && !s.targets.length && !(s.rules === "original" && me?.role === "witch") ? undefined : me?.role,
        blockedVote: s.blockedVote,
        original: s.rules === "original",
        stage: s.stage,
        hasPrey: !!s.prey?.length,
        shooting: s.phase === "hunt" && s.targets.length > 0,
        ready: !!me?.ready,
        paused: s.paused,
        choiceName: me?.choice ? playerNameOf(s, me.choice) : "",
        playerCount: players.length,
        seats,
        runoffNames: s.runoff?.map((id) => playerNameOf(s, id)),
      })
    : null;
  return (
    <>
      {guide?.title && !(lobby && !s.gm && online) && (
        <div
          className={"phaseGuide " + guide.tone}
          role="status"
          aria-live="polite"
        >
          <strong>{guide.title}</strong>
          <span>{guide.hint}</span>
      <HealButtons s={s} room={room} />
      <LockButton s={s} room={room} online={online} />
        </div>
      )}
    </>
  );
}
/** Lets a player lock in the choice they made, or take it back. */
function LockButton({
  s,
  room,
  online,
}: {
  s: State;
  room: Room;
  online: boolean;
}) {
  const { me, actionable, act } = room;
  return (
    <>
          {!s.gm &&
            actionable &&
            me?.choice && s.cupidReady !== false &&
            s.targets.length > 0 &&
            !s.stage &&
            !s.paused &&
            online && (
              <button
                type="button"
                className={"lockBtn" + (me.locked ? " locked" : "")}
                aria-pressed={!!me.locked}
                onClick={() => act("lock", undefined, !me.locked)}
              >
                <Check aria-hidden="true" />
                {me.locked
                  ? "ยืนยันแล้ว · แตะเพื่อแก้"
                  : s.phase === "vote"
                    ? "ยืนยันโหวต"
                    : s.phase === "hunt"
                    ? "ยืนยันการยิง"
                    : "ยืนยัน · พร้อมแล้ว"}
              </button>
            )}
    </>
  );
}
/** The seer's latest answer, for the seer's eyes only. */
function SeerResult({ s }: PhaseProps) {
  const seerResult = (() => {
    const text = s && !s.gm ? s.info : "";
    const at = text ? text.lastIndexOf(": ") : -1;
    if (at < 1) return undefined;
    return {
      name: text.slice(0, at),
      result: text.slice(at + 2),
      wolf: text.slice(at + 2).trim().startsWith("เป็นหมาป่า"),
    };
  })();
  return (
    <>
      {!seerResult && s?.info && <div className="seerResult clear" role="status">{s.info}</div>}
      {seerResult && (
        <div
          className={"seerResult " + (seerResult.wolf ? "wolf" : "clear")}
          role="status"
          aria-live="polite"
        >
          <Eye aria-hidden="true" />
          <span>
            <small>ผลตรวจล่าสุด</small>
            <strong>{seerResult.name}</strong>
          </span>
          <b>{seerResult.result}</b>
        </div>
      )}
    </>
  );
}
/** The ready button and how many are ready, for players waiting in the lobby. */
function LobbyReady({ s, room, online }: PhaseProps) {
  const { me, lobby, seats, readyCount, act } = room;
  return (
    <>
      {lobby && !s.gm && online && (
        <div className="lobbyReady">
          <button
            type="button"
            className={me?.ready ? "readyOn" : "readyGold"}
            onClick={() => act("ready")}
          >
            {me?.ready && <Check aria-hidden="true" />}
            {me?.ready ? "พร้อมแล้ว · ยกเลิกพร้อม" : "พร้อมเล่น"}
          </button>
          <span>
            พร้อมแล้ว {readyCount}/{seats} คน
          </span>
        </div>
      )}
    </>
  );
}
/** The seats around the campfire: one per player, tap to vote or to turn a card. */
function SeatRing({
  s,
  room,
  flippedSeats,
  toggleSeatFlip,
  setConfirmKind,
  setChoice,
  countdown,
}: {
  s: State;
  room: Room;
  flippedSeats: Record<string, boolean>;
  toggleSeatFlip: (id: string) => void;
  setConfirmKind: SetConfirmKind;
  setChoice: SetChoice;
  countdown: Countdown;
}) {
  const { players, lobby, end, actionable, targetIds, ring, daylight, act, playerName } =
    room;
  return (
    <div
      className="circle"
      style={
        {
          "--cols": ring.columns,
          "--rows": ring.rows,
        } as React.CSSProperties
      }
    >
      {countdown.overlay}
      <Scene fire lit={!daylight} />
      {ring.cells.map(([row, column], i) => {
        const a = players[i],
          target = actionable && a && targetIds.has(a.id),
          canTarget = !!(a && target && !s.paused),
          showingCard = !!(
            a &&
            !lobby &&
            a.role &&
            !hasLiveVideo(a, a.id === s.id)
          ),
          isFlipped = !!(a && showingCard && flippedSeats[a.id]);
        return (
          <div
            key={a ? a.id : "seat-" + row + "-" + column}
            className={
              "seat" +
              (a?.id === s.id ? " self" : "") +
              (target ? " target" : "") +
              (a && s.runoff && !s.runoff.includes(a.id) ? " notTied" : "") +
              (a?.dead ? " dead" : "") +
              (end && a && s.winners ? (s.winners.includes(a.id) ? " won" : " lost") : "") +
              (a && isSpeaking(a) ? " speaking" : "")
            }
            style={{ gridArea: `${row} / ${column}` }}
          >
            {a ? (
              <>
                <button
                  type="button"
                  disabled={!canTarget && !showingCard}
                  className={
                    showingCard && !canTarget
                      ? "flippable"
                      : undefined
                  }
                  title={
                    showingCard && !canTarget
                      ? isFlipped
                        ? "แตะเพื่อเปิดการ์ดบทบาท"
                        : "แตะเพื่อคว่ำการ์ดซ่อนบทบาท"
                      : undefined
                  }
                  aria-pressed={
                    showingCard && !canTarget ? isFlipped : undefined
                  }
                  onClick={() => {
                    if (canTarget) {
                      setConfirmKind("");
                      setChoice(a.id);
                    } else if (showingCard) {
                      toggleSeatFlip(a.id);
                    }
                  }}
                >
                  <Feed
                    p={a}
                    self={a.id === s.id}
                    card={!lobby}
                    flipped={isFlipped}
                  />
                  <span>
                    {a.name}
                    {a.id === s.id ? " (คุณ)" : ""}
                  </span>
                </button>
                <SeatMedia
                  p={a}
                  self={a.id === s.id}
                  phase={s.phase}
                />
                {end && s.winners?.includes(a.id) && (
                  <b className="winTag">
                    <Trophy aria-hidden="true" /> ชนะ
                  </b>
                )}
                <small>
                  {end && a.role
                    ? role[a.role] + (s.disqualified?.includes(a.id) ? " · ถูกลงโทษ" : a.dead ? " · ตาย" : " · รอด")
                    : !a.online
                      ? "ออฟไลน์"
                      : lobby
                        ? a.ready
                          ? "✓ พร้อม"
                          : "ยังไม่พร้อม"
                        : a.dead
                          ? "เสียชีวิต"
                          : isFlipped
                            ? "ซ่อนบทบาท"
                            : a.role
                              ? role[a.role]
                              : ""}
                  {a.choice ? " → " + playerName(a.choice) : ""}
                </small>
                {s.gm && !a.bot && (
                  <button
                    type="button"
                    className="mini"
                    title={a.mute ? "เปิดไมค์/กล้อง" : "ปิดไมค์/กล้อง"}
                    aria-label={`${a.mute ? "เปิดไมค์/กล้อง" : "ปิดไมค์/กล้อง"} ${a.name}`}
                    onClick={() => act("mute", a.id, !a.mute)}
                  >
                    {a.mute ? (
                      <MicOff aria-hidden="true" />
                    ) : (
                      <Mic aria-hidden="true" />
                    )}
                  </button>
                )}
                {s.gm && lobby && (
                  <button
                    type="button"
                    className="mini remove"
                    title="นำออก"
                    aria-label={`นำ ${a.name} ออก`}
                    onClick={() => act("remove", a.id)}
                  >
                    <X aria-hidden="true" />
                  </button>
                )}
              </>
            ) : (
              <div className="empty">
                <UserRound aria-hidden="true" />
                ที่นั่ง {i + 1}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
const wideScreen = matchMedia("(min-width: 901px)");
const watchWide = (changed: () => void) => {
  wideScreen.addEventListener("change", changed);
  return () => wideScreen.removeEventListener("change", changed);
};
/** True on the two-column layout, where the room controls sit in the header. */
const useWide = () => useSyncExternalStore(watchWide, () => wideScreen.matches);
type ControlsProps = {
  s: State;
  room: Room;
  av: string;
  online: boolean;
  setChoice: SetChoice;
  setConfirmKind: SetConfirmKind;
};
/** Mic, camera and leave: in the header on wide screens, under the seats in thumb reach on phones. */
function RoomControls({ s, room, av, online, setChoice, setConfirmKind }: ControlsProps) {
  const { me } = room;
  const enabled = (k: string) => mediaEnabled(s.id, k);
  return (
    <div className="controls">
      <div className="mediaControls">
        {(["audio", "video"] as const).map((k) => (
          <button
            key={k}
            type="button"
            className={enabled(k) ? "active" : ""}
            disabled={!me?.allowed || !online || av !== "ready"}
            onClick={() => media.toggle(k)}
          >
            {k === "audio" ? (
              enabled(k) ? (
                <Mic aria-hidden="true" />
              ) : (
                <MicOff aria-hidden="true" />
              )
            ) : enabled(k) ? (
              <Video aria-hidden="true" />
            ) : (
              <VideoOff aria-hidden="true" />
            )}
            {k === "audio" ? "ไมค์" : "กล้อง"}
          </button>
        ))}
      </div>
      <button
        type="button"
        className="leaveBtn"
        title="ออกจากห้อง"
        aria-label="ออกจากห้อง"
        onClick={() => {
          setChoice("");
          setConfirmKind("leave");
        }}
      >
        <LogOut aria-hidden="true" />
        <span>ออกจากห้อง</span>
      </button>
    </div>
  );
}
/** Below the seats: the media connection, the wolves' pack note, and mic, camera and leave. */
function BoardFooter({
  s,
  room,
  av,
  online,
  setChoice,
  setConfirmKind,
}: {
  s: State;
  room: Room;
  av: string;
  online: boolean;
  setChoice: SetChoice;
  setConfirmKind: SetConfirmKind;
}) {
  const { me, players, act } = room;
  const wide = useWide();
  const enabled = (k: string) => mediaEnabled(s.id, k);
  return (
    <>
      {av === "offline" ? (
        <small style={{ textAlign: "center" }}>
          เล่นผ่านแชตได้ · รอเชื่อมต่อ LiveKit Cloud
        </small>
      ) : av === "error" ? (
        <button type="button" onClick={() => location.reload()}>
          เชื่อมต่อ LiveKit ไม่สำเร็จ · ลองใหม่
        </button>
      ) : av !== "ready" ? (
        <small style={{ textAlign: "center" }}>
          กำลังเชื่อมต่อ LiveKit…
        </small>
      ) : null}
      <VoicePlayback people={s.people} self={s.id} />
      {s.phase === "night" && isWolf(me?.role) && !me?.dead && (
        <div className="packNote">
          {players
            .filter((p) => p.id !== s.id && p.allowed && !p.dead)
            .map((p) => (
              <span key={p.id}>
                {p.bot
                  ? "คู่หมาป่าเป็นบอต จึงคุยตอบไม่ได้"
                  : !p.online
                    ? p.name + " ออฟไลน์"
                    : "คุยกับ " + p.name + " · ผู้คุมได้ยินด้วย"}
              </span>
            ))}
          {me.mute
            ? "ผู้คุมปิดไมค์ไว้"
            : enabled("audio")
              ? "เปิดไมค์ทีมแล้ว"
              : "กดไมค์เพื่อพูด หรือใช้แชตทีมหมาป่า"}
        </div>
      )}
      {s.gm && s.phase === "night" && (
        <div className="packNote gmVoice">
          <span role="status">
            {s.gmPublic
              ? "ทุกคนได้ยินและเห็นคุณ"
              : "เฉพาะหมาป่าได้ยินและเห็นคุณ"}
          </span>
          <button
            type="button"
            disabled={!online}
            onClick={() => act("gmPublic", undefined, !s.gmPublic)}
          >
            {s.gmPublic ? "กลับไปคุยเฉพาะหมาป่า" : "ประกาศให้ทุกคนได้ยิน"}
          </button>
        </div>
      )}
      {!wide && (
        <RoomControls s={s} room={room} av={av} online={online} setChoice={setChoice} setConfirmKind={setConfirmKind} />
      )}
    </>
  );
}
/** The side panel's top: the GM, the roles in play, the latest news and the GM's controls. */
type HostProps = {
  s: State;
  room: Room;
  panels: ChatPanels;
  online: boolean;
  setModal: SetModal;
  gmSeenVerdict: number;
  setGmSeenVerdict: React.Dispatch<React.SetStateAction<number>>;
  setVerdictCard: SetVerdictCard;
  setChoice: SetChoice;
  setConfirmKind: SetConfirmKind;
};
function GameMasterPanel(props: HostProps) {
  const { s } = props;
  const { end } = props.room;
  return (
    <>
      <div className="gmInfo">
        <GameMasterInfo {...props} />
        <RoleRoster {...props} />
        <RoomNews {...props} />
      </div>
      <ControlPanel {...props} />
      {s.gm && s.history && (
        <History rounds={s.history} ended={end} />
      )}
    </>
  );
}
/** Who runs the game, with their camera and mic. */
function GameMasterInfo({ s, room, panels }: HostProps) {
  const { gm } = room;
  const { setMobileInfoOpen } = panels;
  return (
    <>
   <h2 className="infoHeading">
     <Crown aria-hidden="true" />
     ข้อมูล GM
     <button
       type="button"
       className="minimizeChat"
       aria-label="ปิดข้อมูล GM"
       title="ปิด"
       onClick={() => setMobileInfoOpen(false)}
     >
       <X aria-hidden="true" />
     </button>
   </h2>
   <div className="host">
     <div className={gm && isSpeaking(gm) ? "speaking" : undefined}>
       <Feed p={gm!} self={s.gm} />
     </div>
     <section>
       <small>
         <Crown aria-hidden="true" /> GAME MASTER
       </small>
       {gm?.name}
       {s.gm ? " (คุณ)" : gm?.online ? "" : " · ออฟไลน์"}
       {gm && (
         <SeatMedia p={gm} self={s.gm} phase={s.phase} inline />
       )}
     </section>
   </div>
    </>
  );
}
/** Which roles are in this game, and how many of each. */
function RoleRoster({ room }: HostProps) {
  const { lobby, seats } = room;
  return (
    <div className="roleRoster">
      <span className="roleRosterTitle">
        {lobby ? "บทในเกม" : "บทที่แจกตอนเริ่มเกม"}
      </span>
      <div className="roleRosterGrid">
        {Object.entries(room.counts).filter(([,count]) => count).map(([key, count]) => {
          const Icon = roleIcons[key as keyof typeof roleIcons] ?? (isWolf(key) ? PawPrint : VenetianMask);
          return (
            <span key={key} className="roleChip">
              <Icon aria-hidden="true" />
              <span>{role[key]}</span>
              <b>×{count}</b>
            </span>
          );
        })}
      </div>
    </div>
  );
}
/** The connection state, the latest news, the replay button and, after the game, the result. */
function RoomNews({
  s,
  room,
  online,
  setModal,
  gmSeenVerdict,
  setGmSeenVerdict,
  setVerdictCard,
}: HostProps) {
  const { end } = room;
  return (
    <>
      {!online && <p role="status">กำลังเชื่อมต่อใหม่…</p>}
      {s.news && <p aria-live="polite">{s.news}</p>}
      {s.verdict && (
        <button
          type="button"
          className={
            "verdictReplay" +
            (s.gm && gmSeenVerdict !== s.verdict.seq ? " fresh" : "")
          }
          onClick={() => {
            setGmSeenVerdict(s.verdict!.seq);
            setVerdictCard("manual");
          }}
        >
          <ScrollText aria-hidden="true" />
          เปิดการ์ดผลรอบนี้
        </button>
      )}
      {end && s.history && (
        <button
          type="button"
          className="verdictReplay"
          onClick={() => setModal("history")}
        >
          <ScrollText aria-hidden="true" />
          ดูประวัติเกม · Recap
        </button>
      )}
    </>
  );
}
/** The GM's controls, or a player's button to abstain from the vote. */
function ControlPanel({ s, room, setChoice, setConfirmKind }: HostProps) {
  const { lobby, end, actionable, act } = room;
  return (
    <>
      {s.gm ? (
        <div className="panel">
          {lobby ? (
            <LobbyControls room={room} />
          ) : end ? (
            <button
              type="button"
              className="gold"
              onClick={() => act("reset")}
            >
              กลับห้องรอ
            </button>
          ) : (
            <GameControls
              s={s}
              room={room}
              setChoice={setChoice}
              setConfirmKind={setConfirmKind}
            />
          )}
        </div>
      ) : lobby || !(actionable && s.targets.includes("abstain")) ? null : (
        <section>
          <button
            type="button"
            onClick={() => {
              setConfirmKind("");
              setChoice("abstain");
            }}
          >
            {abstainLabel(s.phase)}
          </button>
        </section>
      )}
    </>
  );
}
/** In the lobby: the seat picker, the bot filler and the start button. */
function LobbyControls({ room }: { room: Room }) {
  const { seats, humans, players, allPlayersReady, act } = room;
  return (
    <>
          <div className="seatSizer">
            <span>ที่นั่ง</span>
            <div role="group" aria-label="จำนวนที่นั่ง">
              {Array.from(
                { length: MAX_PLAYERS - MIN_PLAYERS + 1 },
                (_, i) => MIN_PLAYERS + i,
              ).map((n) => (
                <button
                  key={n}
                  type="button"
                  className={seats === n ? "on" : undefined}
                  aria-pressed={seats === n}
                  aria-label={`${n} ที่นั่ง`}
                  disabled={n < humans}
                  onClick={() => act("size", undefined, n)}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
          <div className="deckPicker">
            <span aria-hidden="true">ชุดบทบาท</span>
            <Dropdown
              label="ชุดบทบาท"
              value={room.custom ? "" : String(room.deck)}
              placeholder="จัดเอง"
              options={decks.map((title, i) => ({ value: String(i), label: title }))}
              onChange={(v) => act("deck", undefined, Number(v))}
            />
          </div>
          <div className="deckPicker">
            <span aria-hidden="true">กติกา</span>
            <Dropdown
              label="กติกา"
              value={room.rules}
              options={Object.entries(rulesNames).map(([value, label]) => ({ value, label }))}
              onChange={(v) => act("rules", v)}
            />
          </div>
          <TeamEditor room={room} />
          {players.filter(a => !a.bot && a.online).map(a => (
            <button type="button" key={a.id} onClick={() => act("transfer", a.id)}>
              <Crown aria-hidden="true" /> โอน Moderator ให้ {a.name}
            </button>
          ))}
          {players.length < seats && (
            <button type="button" onClick={() => act("bots")}>
              <Plus aria-hidden="true" />
              เติมบอตให้ครบ {seats} คน
            </button>
          )}
          <button
            type="button"
            className="gold gmStart"
            disabled={!allPlayersReady || !!deckError(room.counts, seats)}
            onClick={() => act("start")}
          >
            <Play aria-hidden="true" />
            เริ่มเกม
          </button>
    </>
  );
}
/** In play: pause, more time, the next phase and everyone's mic and camera. */
function GameControls({
  s,
  room,
  setChoice,
  setConfirmKind,
}: {
  s: State;
  room: Room;
  setChoice: SetChoice;
  setConfirmKind: SetConfirmKind;
}) {
  const { players, act } = room;
  return (
    <>
          <div>
            <button type="button" onClick={() => act("pause")}>
              {s.paused ? (
                <Play aria-hidden="true" />
              ) : (
                <Pause aria-hidden="true" />
              )}
              {s.paused ? "เล่นต่อ" : "พักเกม"}
            </button>
            <button type="button" onClick={() => act("extend")}>
              +30 วิ
            </button>
          </div>
          <button
            type="button"
            className="gold"
            disabled={s.paused}
            onClick={() => {
              setChoice("");
              setConfirmKind("next");
            }}
          >
            {next[s.phase]}
            <ChevronRight aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() =>
              act("mute", "all", !players.every((a) => a.mute))
            }
          >
            {players.every((a) => a.mute)
              ? "เปิดไมค์/กล้องทุกคน"
              : "ปิดไมค์/กล้องทุกคน"}
          </button>
    </>
  );
}
/** The side panel's chat: the village or wolf pack log and the message box. */
function ChatPanel({
  s,
  room,
  panels,
  draft,
  write,
  countdown,
}: {
  s: State;
  room: Room;
  panels: ChatPanels;
  draft: string;
  write: React.Dispatch<React.SetStateAction<string>>;
  countdown: Countdown;
}) {
  const { me, gm } = room;
  const { log, closeChat, sheet } = panels;
  const size = useChatSize(sheet, log, closeChat);
  return (
    <>
      <ChatGrip size={size} />
      <h2 className="chatHeading">
        <Radio aria-hidden="true" />
        {s.phase === "night" && (s.gm || isWolf(me?.role))
          ? "แชตทีมหมาป่า"
          : "แชตหมู่บ้าน"}
        <ChatExpand size={size} />
        <button
          type="button"
          className="minimizeChat"
          aria-label="ปิดแชต"
          title="ปิดแชต"
          onClick={closeChat}
        >
          <X aria-hidden="true" />
        </button>
      </h2>
      <div
        className="log"
        ref={log}
        role="log"
        aria-live="polite"
        aria-relevant="additions"
      >
        {s.chat.length === 0 ? (
          <div className="chatEmpty">ยังไม่มีข้อความ…</div>
        ) : (
          s.chat.map((c, i) => {
            const mine = !!c.from && c.from === s.id;
            const prev = i > 0 ? s.chat[i - 1] : undefined;
            const grouped =
              !!prev &&
              prev.from === c.from &&
              prev.secret === c.secret &&
              (c.at ?? 0) - (prev.at ?? 0) < 90_000;
            const isGm = !!c.from && c.from === gm?.id;
            return (
              <div
                key={c.id}
                className={
                  "chatRow " +
                  (mine ? "mine" : "other") +
                  (c.secret ? " secret" : "") +
                  (grouped ? " grouped" : "")
                }
              >
                {!grouped && (
                  <div className="chatMeta">
                    {c.secret && <span className="chatTag">ลับ</span>}
                    <b className="chatAuthor">{mine ? "คุณ" : c.name}</b>
                    {!mine && isGm && (
                      <span className="chatGm">GM</span>
                    )}
                  </div>
                )}
                <div className="chatBubble">{c.text}</div>
              </div>
            );
          })
        )}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const trimmed = draft.trim();
          if (!trimmed || !s.canChat) return;
          unlockChatAudio();
          playChatSound("send", countdown.muted);
          send({ type: "chat", text: trimmed, rev: s.rev });
          write("");
        }}
      >
        <input
          disabled={!s.canChat}
          onFocus={() => unlockChatAudio()}
          aria-label={
            s.phase === "night" && (s.gm || isWolf(me?.role))
              ? "ข้อความแชตทีมหมาป่า"
              : "ข้อความแชตหมู่บ้าน"
          }
          placeholder={s.canChat ? "พิมพ์ข้อความ…" : "แชตปิดชั่วคราว"}
          maxLength={250}
          value={draft}
          onChange={(e) => write(e.target.value)}
        />
        <button
          type="submit"
          disabled={!s.canChat}
          title="ส่ง"
          aria-label="ส่งข้อความ"
        >
          <Send aria-hidden="true" />
        </button>
      </form>
    </>
  );
}
/** Everything on screen while a room is open: the name bar, the board, and the side panel. */
function GameRoom({
  s,
  room,
  online,
  av,
  countdown,
  toast,
  setInviteLink,
  setModal,
  season,
  setChoice,
  setConfirmKind,
  flippedSeats,
  toggleSeatFlip,
  gmSeenVerdict,
  setGmSeenVerdict,
  setVerdictCard,
  draft,
  write,
}: {
  s: State;
  room: Room;
  online: boolean;
  av: string;
  countdown: Countdown;
  toast: Toast;
  setInviteLink: React.Dispatch<React.SetStateAction<string>>;
  setModal: SetModal;
  season: Season;
  setChoice: SetChoice;
  setConfirmKind: SetConfirmKind;
  flippedSeats: Record<string, boolean>;
  toggleSeatFlip: (id: string) => void;
  gmSeenVerdict: number;
  setGmSeenVerdict: React.Dispatch<React.SetStateAction<number>>;
  setVerdictCard: SetVerdictCard;
  draft: string;
  write: React.Dispatch<React.SetStateAction<string>>;
}) {
  const panels = useChatSheet(s, countdown.muted);
  const { mobileChatOpen, mobileInfoOpen, closeSheets, sheetOpen, sheet } = panels;
  return (
    <div
      className={"room " + s.phase}
      inert={s.phase === "intro" || s.phase === "deal"}
    >
      <RoomHeader
        s={s}
        toast={toast}
        setInviteLink={setInviteLink}
        setModal={setModal}
        season={season}
        room={room}
        av={av}
        online={online}
        setChoice={setChoice}
        setConfirmKind={setConfirmKind}
        inert={sheetOpen}
      />
      <div className="layout">
        <div className="board" role="main" inert={sheetOpen}>
          <ConnectionBanner online={online} />
          <PhaseBar
            s={s}
            room={room}
            panels={panels}
            setModal={setModal}
            online={online}
            countdown={countdown}
          />
          <SeatRing
            s={s}
            room={room}
            flippedSeats={flippedSeats}
            toggleSeatFlip={toggleSeatFlip}
            setConfirmKind={setConfirmKind}
            setChoice={setChoice}
            countdown={countdown}
          />
          <BoardFooter
            s={s}
            room={room}
            av={av}
            online={online}
            setChoice={setChoice}
            setConfirmKind={setConfirmKind}
          />
        </div>
        {(mobileChatOpen || mobileInfoOpen) && (
          <div
            className="chatBackdrop"
            aria-hidden="true"
            onClick={closeSheets}
          />
        )}
        <aside
          ref={sheet}
          className="mobileChatSheet"
          aria-label="ข้อมูลห้องและแชต"
          data-open={mobileChatOpen}
          data-info={mobileInfoOpen}
          data-gm={!!s.gm}
        >
        <GameMasterPanel
          s={s}
          room={room}
          panels={panels}
          online={online}
          setModal={setModal}
          gmSeenVerdict={gmSeenVerdict}
          setGmSeenVerdict={setGmSeenVerdict}
          setVerdictCard={setVerdictCard}
          setChoice={setChoice}
          setConfirmKind={setConfirmKind}
        />
        <ChatPanel
          s={s}
          room={room}
          panels={panels}
          draft={draft}
          write={write}
          countdown={countdown}
        />
        </aside>
      </div>
    </div>
  );
}
/** What covers the room: the victory effect, the verdict card, the deal, the intro and the questions. */
type LayerProps = {
  s: State | undefined;
  room: Room;
  choice: string;
  confirmKind: "" | "leave" | "next";
  online: boolean;
  sound: boolean;
  verdictCard: VerdictCard;
  setVerdictCard: SetVerdictCard;
  countdown: Countdown;
  setChoice: SetChoice;
  setConfirmKind: SetConfirmKind;
};
function GameLayer(props: LayerProps) {
  return (
    <>
      <StageEffects {...props} />
      {props.s && <RoleNotice s={props.s} room={props.room} />}
      <DealAndIntro {...props} />
      <ChoiceDialog {...props} />
      <LeaveDialog {...props} />
      <NextPhaseDialog {...props} />
    </>
  );
}
/** The effect at the game's end and the card that shows each verdict. */
function StageEffects({ s, room, verdictCard, setVerdictCard, countdown }: LayerProps) {
  const { end } = room;
  return (
    <>
      {/* The GM gets no verdict card, so the burst that players see there opens the GM's end screen. */}
      {s && end && isVictorySide(s.winner) && (
        <VictoryFx side={s.winner} intense={s.gm} settle={s.gm} />
      )}
      {s?.verdict && verdictCard && !s.away && !s.notice && s.phase !== "intro" && s.phase !== "deal" && (
        <VerdictReveal
          key={s.verdict.seq}
          verdict={s.verdict}
          initialFlipped={false}
          autoClose={verdictCard === "auto"}
          muted={countdown.muted}
          onClose={() => setVerdictCard(null)}
        />
      )}
    </>
  );
}
/** The deal, then the intro that counts the players and the wolves. */
function DealAndIntro({ s, room, online, sound, countdown }: LayerProps) {
  const { me, players, act } = room;
  return (
    <>
      {s?.phase === "deal" && me && (
        <Deal
          key={s.rev}
          remaining={s.dealRemaining!}
          me={me}
          players={players}
          gm={s.gm}
          rules={room.rules}
          act={act}
          bell={countdown.button}
          audio={countdown.audio}
        />
      )}
      {s?.phase === "intro" && (
        <Intro
          remaining={s.introRemaining ?? 7000}
          players={players.length}
          wolves={room.counts.drunk ? undefined : room.counts.wolf + room.counts.cub + room.counts.wolfman}
          audio={sound ? ctx : undefined}
          skip={s.gm && online ? () => act("skipIntro") : undefined}
        />
      )}
    </>
  );
}
/** Asks the player to confirm the seat or the abstention they tapped. */
function ChoiceDialog({ s, room, choice, online, setChoice }: LayerProps) {
  const { me, actionable, act, playerName } = room;
  return (
    <>
      {choice && actionable && s?.targets.includes(choice) && !s.paused && online && (
        <ChoiceModal
          title={
            choice === "abstain"
              ? s.phase === "hunt" ? "ไม่ยิงใครเลย?" : s.phase === "night" ? "ไม่ใช้ยาพิษคืนนี้?" : "ยืนยันการข้ามโหวต?"
              : s.phase === "hunt"
                ? "ยิงผู้เล่นคนนี้?"
              : s.phase === "vote"
                ? "โหวตให้ผู้เล่นคนนี้ออก?"
                : isWolf(me?.role)
                  ? "เลือกผู้เล่นคนนี้เป็นเหยื่อ?"
                  : me?.role === "doctor"
                    ? "ปกป้องผู้เล่นคนนี้?"
                    : prompts[me?.role as Role] ?? (me?.role === "witch" ? "ใช้ยาพิษกับผู้เล่นคนนี้?" : me?.role === "hunter" ? "เล็งผู้เล่นคนนี้?" : me?.role === "spellcaster" ? "ปิดเสียงผู้เล่นคนนี้?" : "ตรวจสอบผู้เล่นคนนี้?")
          }
          name={choice === "abstain" ? abstainLabel(s.phase) : playerName(choice)}
          cancel={() => setChoice("")}
          confirmChoice={() => {
            act("choose", choice);
            setChoice("");
          }}
        />
      )}
    </>
  );
}
/** Asks the GM or a player to confirm leaving, which closes the room for the GM. */
function LeaveDialog({ s, room, confirmKind, setConfirmKind }: LayerProps) {
  const { lobby, act } = room;
  return (
    <>
      {s && confirmKind === "leave" && (
        <ChoiceModal
          title={s.gm ? "ต้องการปิดห้อง?" : "ต้องการออกจากห้อง?"}
          name={
            s.gm
              ? "ปิดห้องสำหรับทุกคน"
              : lobby
                ? "ออกจากห้องนี้"
                : "ออกจากเกมถาวร (ตกรอบ กลับเข้าห้องเดิมไม่ได้)"
          }
          cancel={() => setConfirmKind("")}
          confirmChoice={() => {
            setConfirmKind("");
            act("leave");
          }}
        />
      )}
    </>
  );
}
/** Asks the GM to confirm ending the phase early. */
function NextPhaseDialog({ s, room, confirmKind, online, setConfirmKind }: LayerProps) {
  const { act } = room;
  return (
    <>
      {s && confirmKind === "next" && !s.paused && online && next[s.phase] && (
        <ChoiceModal
          title="จบช่วงนี้ก่อนเวลา?"
          name={next[s.phase]}
          cancel={() => setConfirmKind("")}
          confirmChoice={() => {
            setConfirmKind("");
            act("next");
          }}
        />
      )}
    </>
  );
}
/** Shown when the clipboard is blocked: the invite link to copy by hand. */
function InviteLinkModal({
  inviteLink,
  setInviteLink,
  toast,
}: {
  inviteLink: string;
  setInviteLink: React.Dispatch<React.SetStateAction<string>>;
  toast: Toast;
}) {
  const inviteInputId = useId();
  return (
    <ModalDialog
      key="invite"
      className="modal"
      labelledBy="inviteTitle"
      onClose={() => setInviteLink("")}
    >
      <button
        type="button"
        className="close"
        title="ปิด"
        aria-label="ปิด"
        onClick={() => setInviteLink("")}
      >
        <X aria-hidden="true" />
      </button>
      <h1 id="inviteTitle">ลิงก์เชิญเข้าห้อง</h1>
      <p>คัดลอกลิงก์ด้านล่างเพื่อส่งให้ผู้เล่นเข้าร่วมห้อง</p>
      <label htmlFor={inviteInputId}>
        ลิงก์เชิญ
        <input
          id={inviteInputId}
          type="url"
          readOnly
          value={inviteLink}
          onFocus={(e) => e.currentTarget.select()}
        />
      </label>
      <button
        type="button"
        className="gold"
        data-autofocus=""
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(inviteLink);
            toast("คัดลอกลิงก์เชิญแล้ว");
            setInviteLink("");
          } catch {
            const input = document.getElementById(
              inviteInputId,
            ) as HTMLInputElement | null;
            input?.focus();
            input?.select();
          }
        }}
      >
        <Copy aria-hidden="true" />
        คัดลอกลิงก์
      </button>
    </ModalDialog>
  );
}
function RoleCardModal({ role, rules, setModal }: { role: string; rules: Rules; setModal: SetModal }) {
  return (
    <ModalDialog
      key="role"
      className="roleDialog"
      ariaLabel="การ์ดบทบาทของคุณ"
      onClose={() => setModal("")}
    >
      <div className="cardReview">
        <RoleReview role={role as Role} rules={rules}>
          <RoleCard role={role} rules={rules} />
        </RoleReview>
        <button
          type="button"
          data-autofocus=""
          onClick={() => setModal("")}
        >
          ปิดการ์ด
        </button>
      </div>
    </ModalDialog>
  );
}
const SEEN_RELEASE = "ww-seen-release";
/** The version on the menu, with a dot until this device has opened the notes for it. */
function WhatsNewButton({ open }: { open: () => void }) {
  const { version } = releases[0];
  const [seen, setSeen] = useState(() => localStorage.getItem(SEEN_RELEASE) === version);
  return (
    <button
      type="button"
      className="whatsNew"
      onClick={() => {
        localStorage.setItem(SEEN_RELEASE, version);
        setSeen(true);
        open();
      }}
    >
      v{version} · มีอะไรใหม่
      {!seen && <i aria-hidden="true" />}
    </button>
  );
}
/** The release notes for players, with a tab per version once there is more than one. */
function WhatsNewModal({ setModal }: { setModal: SetModal }) {
  const [shown, setShown] = useState(releases[0]);
  const close = () => setModal("");
  return (
    <ModalDialog key="news" className="modal newsModal" labelledBy="newsTitle" onClose={close}>
      <h1 id="newsTitle">มีอะไรใหม่ · v{shown.version}</h1>
      {releases.length > 1 && (
        <div className="newsVersions">
          {releases.map((r, i) => (
            <button key={r.version} type="button" aria-pressed={r === shown} onClick={() => setShown(r)}>
              v{r.version}
              {i === 0 && <small>ล่าสุด</small>}
            </button>
          ))}
        </div>
      )}
      <small>{shown.date}</small>
      <ul>
        {shown.items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
      {shown.note && <p>{shown.note}</p>}
      <div className="newsFoot">
        <button type="button" className="gold" onClick={close}>
          ปิด
        </button>
      </div>
    </ModalDialog>
  );
}
function RulesModal({ rules, setModal }: { rules: Rules; setModal: SetModal }) {
  const original = rules === "original";
  const [tab, setTab] = useState<"rules" | "roles">("rules");
  return (
    <ModalDialog
      key="rules"
      className="modal rulesModal"
      labelledBy="rulesTitle"
      onClose={() => setModal("")}
    >
      <header className="rulesHead">
        <h1 id="rulesTitle">วิธีเล่น · {rulesNames[rules]}</h1>
        <button type="button" className="close" title="ปิด" aria-label="ปิด" onClick={() => setModal("")}>
          <X aria-hidden="true" />
        </button>
        <div className="rulesTabs" role="group" aria-label="หัวข้อ">
          {/* Focus starts up here: focusing a button at the end would open the guide scrolled to the bottom. */}
          <button type="button" data-autofocus="" aria-pressed={tab === "rules"} onClick={() => setTab("rules")}>
            กติกา
          </button>
          <button type="button" aria-pressed={tab === "roles"} onClick={() => setTab("roles")}>
            บทบาท {ROLES.length} บท
          </button>
        </div>
      </header>
      {/* The key gives each tab its own scroll position, starting at the top. */}
      <section key={tab} className="rulesBody" aria-label={tab === "rules" ? "กติกา" : "บทบาท"} tabIndex={0}>
        {tab === "roles" ? (
          <Suspense fallback={<p className="roleLoading">กำลังโหลดคู่มือบทบาท…</p>}>
            <RoleCatalog rules={rules} />
          </Suspense>
        ) : (
          <div className="rulesText">
      <p>
        ผู้สร้างห้องเป็น Moderator (GM) โดยอัตโนมัติ ไม่ได้รับการ์ดและไม่นับเป็นผู้เล่น โอนหน้าที่ให้ผู้เล่นในห้องรอเพื่อสลับที่กันได้ GM เลือกจำนวนที่นั่ง {MIN_PLAYERS}–{MAX_PLAYERS} ได้ ส่งลิงก์ให้ผู้เล่น หรือเติมบอต
        แล้วเริ่มเมื่อทุกที่นั่งพร้อม
      </p>
      <h2>เริ่มเกม</h2>
      <p>
        หลังแจกบท เกมเริ่มด้วยช่วงกลางวัน 180 วินาทีขึ้นไปให้ทุกคนพูดคุยกัน แล้วลงคะแนน 30 วินาที จากนั้นเข้าสู่คืนที่ 1
      </p>
      <h2>กลางคืน</h2>
      <p>
        ฝูงหมาป่าใช้แชตลับเลือกเหยื่อ ชุดคลาสสิกในห้อง 4–5 คนมีหมาป่า 1 ตัว ห้อง 6–8 คนมี 2 ตัว และห้อง 9–12 คนมี 3 ตัว
        {original && " ทั้งฝูงต้องเลือกเหยื่อคนเดียวกัน ถ้าเลือกไม่ตรงกันจะไม่มีใครตาย จากนั้นแม่มดตื่น 20 วินาทีเพื่อเลือกใช้ยา ช่วงนี้มีทุกคืนถ้าชุดไพ่มีแม่มดหรือคนเมา แม้แม่มดจะตายแล้ว "}
        หากลูกหมาป่าตาย ให้ฝูงเลือกเหยื่อต่างกันเพื่อโจมตีได้สองคนในคืนถัดไป หากเหลือหมาป่าตัวเดียวให้เลือกสองที่นั่งต่อกัน
      </p>
      <h2>กลางวัน</h2>
      <p>คุยกันเพื่อหาหมาป่า แล้วแตะที่นั่งเพื่อโหวต ผู้ที่ได้คะแนนเกินครึ่งของ{original ? "ผู้มีสิทธิ์โหวตทั้งหมด" : "น้ำหนักคะแนนที่ลง"}จะถูกขับออก{original && " การข้ามโหวตจึงนับเป็นการไว้ชีวิต"} ถ้าเสมอจะโหวตใหม่ 1 รอบ เลือกได้เฉพาะคนที่คะแนนเสมอกัน ถ้ายังเสมออีกหรือเสียงไม่ถึงครึ่งจะไม่มีใครถูกขับออก คนที่ถูกขับออกหรือถูกฆ่าจะไม่ถูกเปิดเผยบทบาทจนกว่าจะจบเกม ยกเว้นเจ้าชายที่รอดครั้งแรก</p>
      <p>
        {original && "เมื่อนายพรานตายจะมีเวลา 30 วินาทีเลือกยิงก่อนตัดสินผลแพ้ชนะ "}ตรวจผู้ชนะตามลำดับ ช่างฟอกหนังที่ถูก{original ? "ฆ่า" : "โหวตออก"} → คู่รักต่างฝ่ายสองคนสุดท้าย → ลัทธิที่ชวนทุกคนสำเร็จ → แวมไพร์อย่างน้อยครึ่งโต๊ะ → หมาป่าอย่างน้อยครึ่งโต๊ะ → ชาวบ้านเมื่อกำจัดฝ่ายล่ากับผู้นำลัทธิหมด
      </p>
      <h2>สมาคมลับ</h2>
      <p>{original ? "ห้ามทุกคนบอกใบ้หรือพูดถึงสมาคมลับ" : "สมาชิกสมาคมลับห้ามบอกใบ้หรือเปิดเผยตัว"} เมื่อ Moderator ระบุผู้ละเมิด สมาชิกที่เหลือจะลงมติลับในคืนถัดไป ต้องมีเสียงลงโทษเกินครึ่งของผู้มีสิทธิ์ ผู้ถูกลงโทษตายและแพ้ทันที</p>
          </div>
        )}
      </section>
      <div className="rulesFoot">
        <button type="button" className="gold" onClick={() => setModal("")}>
          เข้าใจแล้ว
        </button>
      </div>
    </ModalDialog>
  );
}
function HistoryModal({ history, setModal }: { history: GmRound[]; setModal: SetModal }) {
  return (
    <ModalDialog
      key="history"
      className="modal historyModal"
      ariaLabel="ประวัติเกมทั้งหมด"
      onClose={() => setModal("")}
    >
      {/* Focusing the X keeps a long log at its first round; the button at the end would scroll it to the bottom. */}
      <button
        type="button"
        className="close"
        data-autofocus=""
        title="ปิด"
        aria-label="ปิด"
        onClick={() => setModal("")}
      >
        <X aria-hidden="true" />
      </button>
      <History rounds={history} ended reveal />
      <button
        type="button"
        className="gold"
        onClick={() => setModal("")}
      >
        กลับไปที่ห้อง
      </button>
    </ModalDialog>
  );
}
/** Create a room as the GM, or join one by code. */
function RoomFormModal({
  modal,
  liveRooms,
  code,
  name,
  setName,
  setCode,
  formError,
  setFormError,
  online,
  resumeRoom,
  setModal,
}: {
  modal: string;
  liveRooms: LiveRoomSummary[];
  code: string;
  name: string;
  setName: React.Dispatch<React.SetStateAction<string>>;
  setCode: React.Dispatch<React.SetStateAction<string>>;
  formError: string;
  setFormError: React.Dispatch<React.SetStateAction<string>>;
  online: boolean;
  resumeRoom: (code: string) => void;
  setModal: SetModal;
}) {
  const nameId = useId(),
    codeId = useId(),
    formErrorId = useId();
  const matchingSaved = liveRooms.find(
    (r) => r.code === code.trim().toUpperCase(),
  );
  return (
    <ModalDialog
      key={modal}
      className="modal"
      labelledBy="roomModalTitle"
      onClose={() => setModal("")}
    >
      <button
        type="button"
        className="close"
        title="ปิด"
        aria-label="ปิด"
        onClick={() => setModal("")}
      >
        <X aria-hidden="true" />
      </button>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setFormError("");
          send({ type: modal, name, code: code.toUpperCase() });
        }}
      >
        <h1 id="roomModalTitle">
          {modal === "create" ? "สร้างห้อง" : "เข้าร่วมห้อง"}
        </h1>
      <ResumePrompt
        modal={modal}
        matchingSaved={matchingSaved}
        resumeRoom={resumeRoom}
        online={online}
      />
        <label htmlFor={nameId}>
          ชื่อ{modal === "create" ? " GM" : "ผู้เล่น"}
          <input
            id={nameId}
            name="name"
            autoComplete="nickname"
            data-autofocus=""
            required
            value={name}
            maxLength={20}
            placeholder="ชื่อของคุณ"
            aria-invalid={formError ? true : undefined}
            aria-describedby={formError ? formErrorId : undefined}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        {modal === "join" && (
          <label htmlFor={codeId}>
            รหัสห้อง
            <input
              id={codeId}
              name="roomCode"
              autoComplete="one-time-code"
              required
              maxLength={6}
              minLength={6}
              value={code}
              aria-invalid={formError ? true : undefined}
              aria-describedby={formError ? formErrorId : undefined}
              onChange={(e) => setCode(e.target.value.trim().toUpperCase())}
            />
          </label>
        )}
        {formError && (
          <p id={formErrorId} className="formError" role="alert">
            {formError}
          </p>
        )}
        <button
          type="submit"
          disabled={!online || !name.trim()}
          className="gold"
        >
          {modal === "create" ? "สร้างห้องเป็น Game Master" : "เข้าห้อง"}
          <ChevronRight aria-hidden="true" />
        </button>
      </form>
    </ModalDialog>
  );
}
/** In the join form: a session this browser already has in the room typed. */
function ResumePrompt({
  modal,
  matchingSaved,
  resumeRoom,
  online,
}: {
  modal: string;
  matchingSaved: LiveRoomSummary | undefined;
  resumeRoom: (code: string) => void;
  online: boolean;
}) {
  return (
    <>
      {modal === "join" && matchingSaved && (
        <div className="modalResume">
          <strong>พบเซสชันเดิมในห้องนี้</strong>
          <small>
            {matchingSaved.name}
            {matchingSaved.gm ? " · GM" : ""} ·{" "}
            {phases[matchingSaved.phase] ?? matchingSaved.phase}
            {matchingSaved.round ? ` · รอบ ${matchingSaved.round}` : ""}
          </small>
          <button
            type="button"
            className="gold"
            disabled={!online}
            onClick={() => resumeRoom(matchingSaved.code)}
          >
            <RotateCcw aria-hidden="true" />
            กลับเข้าห้องเดิม
          </button>
        </div>
      )}
    </>
  );
}
function ToastRegion({
  notice,
  liveNotice,
  toastRef,
  timer,
  dismissToast,
  scheduleDismiss,
}: {
  notice: string;
  liveNotice: string;
  toastRef: React.RefObject<HTMLDivElement | null>;
  timer: React.RefObject<number>;
  dismissToast: (manual?: boolean) => void;
  scheduleDismiss: () => void;
}) {
  return (
    <div className="toastRegion" role="region" aria-label="การแจ้งเตือน">
      <p className="visually-hidden">การแจ้งเตือน</p>
      <div className="visually-hidden" aria-live="polite" aria-atomic="true">
        {liveNotice}
      </div>
      {notice && (
        <div
          ref={toastRef}
          className="toast"
          {...(supportsPopover
            ? ({ popover: "manual" } as Record<string, string>)
            : {})}
          onFocus={() => clearTimeout(timer.current)}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null))
              scheduleDismiss();
          }}
        >
          <span>{notice}</span>
          <button
            type="button"
            className="toastClose"
            aria-label="ปิดการแจ้งเตือน"
            onClick={() => dismissToast(true)}
          >
            <X aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}

/** The dialogs reached from the name bar and the menu buttons. */
function MenuDialogs({
  s,
  room,
  modal,
  setModal,
  inviteLink,
  setInviteLink,
  toast,
  liveRooms,
  code,
  name,
  setName,
  setCode,
  formError,
  setFormError,
  online,
  resumeRoom,
}: {
  s: State | undefined;
  room: Room;
  modal: string;
  setModal: SetModal;
  inviteLink: string;
  setInviteLink: React.Dispatch<React.SetStateAction<string>>;
  toast: Toast;
  liveRooms: LiveRoomSummary[];
  code: string;
  name: string;
  setName: React.Dispatch<React.SetStateAction<string>>;
  setCode: React.Dispatch<React.SetStateAction<string>>;
  formError: string;
  setFormError: React.Dispatch<React.SetStateAction<string>>;
  online: boolean;
  resumeRoom: (code: string) => void;
}) {
  return (
    <>
      {inviteLink && (
        <InviteLinkModal
          inviteLink={inviteLink}
          setInviteLink={setInviteLink}
          toast={toast}
        />
      )}
      {modal === "role" && room.me?.role && (
        <RoleCardModal role={room.me.role} rules={room.rules} setModal={setModal} />
      )}
      {modal === "news" && <WhatsNewModal setModal={setModal} />}
      {modal === "rules" && <RulesModal rules={s?.rules ?? "original"} setModal={setModal} />}
      {modal === "history" && s?.history && (
        <HistoryModal history={s.history} setModal={setModal} />
      )}
      {(modal === "create" || modal === "join") && (
        <RoomFormModal
          modal={modal}
          liveRooms={liveRooms}
          code={code}
          name={name}
          setName={setName}
          setCode={setCode}
          formError={formError}
          setFormError={setFormError}
          online={online}
          resumeRoom={resumeRoom}
          setModal={setModal}
        />
      )}
    </>
  );
}
function App() {
  const [choice, setChoice] = useState(""),
    [confirmKind, setConfirmKind] = useState<"" | "leave" | "next">(""),
    [inviteLink, setInviteLink] = useState("");
  const [s, state] = useState<State>(),
    [modal, setModal] = useState(invite ? "join" : ""),
    [name, setName] = useState(""),
    [code, setCode] = useState(invite),
    [formError, setFormError] = useState(""),
    [sound, audio] = useState(false),
    [full, fullscreen] = useState(false),
    season = useSeason(),
    [online, status] = useState(false),
    [av, setAv] = useState("connecting"),
    [draft, write] = useState(""),
    [gmSeenVerdict, setGmSeenVerdict] = useState(0),
    [verdictCard, setVerdictCard] = useState<VerdictCard>(null),
    [flippedSeats, setFlippedSeats] = useState<Record<string, boolean>>({}),
    [, refresh] = useState(0);
  const lastVerdictSeqRef = useRef<number | null>(null),
    verdictRoomRef = useRef("");
  useEffect(() => {
    setChoice("");
    setConfirmKind((v) => (v === "next" ? "" : v));
  }, [s?.rev, s?.id, online, s?.paused]);
  // A question about ending one phase must not end the next one, such as a second ballot.
  useEffect(() => setConfirmKind((kind) => (kind === "next" ? "" : kind)), [s?.rev]);
  useEffect(() => {
    if (!s) {
      setConfirmKind("");
      setInviteLink("");
    }
  }, [s]);
  useEffect(() => setFormError(""), [modal, name, code]);
  const modalRef = useRef(modal);
  const readyCountId = useId();
  const { notice, liveNotice, toastRef, timer, toast, dismissToast, scheduleDismiss } =
    useToast();
  const {
    liveRooms,
    setLiveRooms,
    resumeRoom,
    dismissSavedRoom,
    inRoomRef,
    resumingRef,
  } = useSavedRooms(toast, setFormError);
  // The latest room and modal for socket and window listeners, written after
  // commit so render stays pure.
  useEffect(() => {
    modalRef.current = modal;
    inRoomRef.current = !!s;
  });
  useDocumentTitle(s);
  useEffect(() => {
    document.onfullscreenchange = () =>
      fullscreen(!!document.fullscreenElement);
    return () => {
      document.onfullscreenchange = null;
    };
  }, []);
  // Opened once: the socket reconnects by itself and closes for good when the page goes away.
  useEffect(
    () =>
      openGameSocket({
        setStatus: status,
        setAv,
        refresh,
        toast,
        setLiveRooms,
        setState: state,
        setFormError,
        setModal,
        modalRef,
        resumingRef,
      }),
    [toast, setLiveRooms, resumingRef],
  );
  const room = roomFacts(s);
  const { lobby, end } = room;
  const countdown = useCountdown(
    s?.left ?? 0,
    s?.rev ?? 0,
    !!s && online && !s.paused,
    s?.phase ?? "",
    s?.winner ?? "",
    s?.remainingMs,
  );
  useReadyCue(s, room, countdown.muted);
  useCameraSync(s, room, online);
  useEffect(() => write(""), [s?.phase]);
  // Tell the table when someone drops or comes back. A tab that was offline itself missed
  // those changes, so it starts again from the next one it sees live.
  const presence = useRef(new Map<string, { name: string; online: boolean }>());
  const presenceRoom = useRef("");
  useEffect(() => {
    if (online) presence.current.clear();
  }, [online]);
  useEffect(() => {
    const before = presence.current,
      sameRoom = presenceRoom.current === s?.code;
    presence.current = new Map(
      (s?.people ?? [])
        .filter((a) => !a.bot && a.id !== s?.id && a.fate !== "left")
        .map((a) => [a.id, { name: a.name, online: a.online }]),
    );
    presenceRoom.current = s?.code ?? "";
    // Joining and leaving show on the seats already; only a drop or a return is news.
    if (!s || !sameRoom || !before.size) return;
    for (const [id, now] of presence.current) {
      const was = before.get(id);
      if (!was || was.online === now.online) continue;
      toast(now.name + (now.online ? " กลับมาแล้ว" : " หลุดการเชื่อมต่อ"));
    }
  }, [s?.code, s?.id, s?.people, toast]);
  useEffect(() => {
    setFlippedSeats({});
  }, [s?.code, lobby, end]);
  function toggleSeatFlip(id: string) {
    setFlippedSeats((prev) => ({ ...prev, [id]: !prev[id] }));
    playSeatFlip(countdown.muted);
  }
  useEffect(() => {
    if (!s) {
      verdictRoomRef.current = "";
      lastVerdictSeqRef.current = null;
      setVerdictCard(null);
      return;
    }
    if (verdictRoomRef.current !== s.code) {
      verdictRoomRef.current = s.code;
      lastVerdictSeqRef.current = s.verdict?.seq ?? 0;
      setVerdictCard(null);
      return;
    }
    if (!s.verdict) {
      lastVerdictSeqRef.current = 0;
      setVerdictCard(null);
      return;
    }
    if (lastVerdictSeqRef.current === null) {
      lastVerdictSeqRef.current = s.verdict.seq;
      return;
    }
    if (s.verdict.seq > lastVerdictSeqRef.current) {
      lastVerdictSeqRef.current = s.verdict.seq;
      // The GM runs the game, so a card that locks the screen for ~20s would block the controls.
      // The GM gets a highlighted replay button instead, and the card only when the game ends.
      if (s.gm && s.phase !== "end") return;
      // The hunter has seconds to shoot; do not cover the seats.
      if (s.phase === "hunt" && s.targets.length) return;
      if (s.phase !== "intro" && s.phase !== "deal") {
        setChoice("");
        setConfirmKind("");
        setVerdictCard("auto");
      }
    }
  }, [s?.code, s?.phase, s?.verdict, s?.gm]);
  return (
    <>
      {season.active && <SeasonCanvas kind={season.active} calm={!!s} />}
      <Tools
        season={season}
        sound={sound}
        onToggleSound={() => audio(ambient())}
        full={full}
      />
      {!s ? (
        <HomeMenu
          liveRooms={liveRooms}
          online={online}
          resumeRoom={resumeRoom}
          dismissSavedRoom={dismissSavedRoom}
          setModal={setModal}
        />
      ) : (
        <GameRoom
          s={s}
          room={room}
          key={s.code}
          online={online}
          av={av}
          countdown={countdown}
          toast={toast}
          setInviteLink={setInviteLink}
          setModal={setModal}
          season={season}
          setChoice={setChoice}
          setConfirmKind={setConfirmKind}
          flippedSeats={flippedSeats}
          toggleSeatFlip={toggleSeatFlip}
          gmSeenVerdict={gmSeenVerdict}
          setGmSeenVerdict={setGmSeenVerdict}
          setVerdictCard={setVerdictCard}
          draft={draft}
          write={write}
        />
      )}
      <GameLayer
        s={s}
        room={room}
        choice={choice}
        confirmKind={confirmKind}
        online={online}
        sound={sound}
        verdictCard={verdictCard}
        setVerdictCard={setVerdictCard}
        countdown={countdown}
        setChoice={setChoice}
        setConfirmKind={setConfirmKind}
      />
      <MenuDialogs
        s={s}
        room={room}
        modal={modal}
        setModal={setModal}
        inviteLink={inviteLink}
        setInviteLink={setInviteLink}
        toast={toast}
        liveRooms={liveRooms}
        code={code}
        name={name}
        setName={setName}
        setCode={setCode}
        formError={formError}
        setFormError={setFormError}
        online={online}
        resumeRoom={resumeRoom}
      />
      <ToastRegion
        notice={notice}
        liveNotice={liveNotice}
        toastRef={toastRef}
        timer={timer}
        dismissToast={dismissToast}
        scheduleDismiss={scheduleDismiss}
      />
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
