import React, { useEffect, useId, useState, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  BookOpen,
  Volume2,
  VolumeX,
  Maximize,
  Minimize,
  Crown,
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
} from "lucide-react";
import "@fontsource/cinzel/latin-700.css";
import "@fontsource/noto-sans-thai/thai-400.css";
import "@fontsource/noto-sans-thai/thai-600.css";
import "./style.css";
import { roleCounts } from "../shared/roles";
import { PawPrint, Eye, Cross, House } from "lucide-react";
const roleIcons = { wolf: PawPrint, seer: Eye, doctor: Cross, villager: House };
import { useCountdown } from "./countdown";
import { playChatSound, unlockChatAudio } from "./chat-audio";
import { ClawMarks } from "./claw-marks";
import { startGyro } from "./holo";
import { Deal, RoleCard } from "./reveal";
import { VerdictReveal, VictoryFx, type ClientVerdict } from "./verdict";
import { History, type GmRound } from "./history";
import { playSeatFlip } from "./verdict-audio";
import { Intro } from "./intro";
import { SeasonCanvas, SeasonPicker, useSeason } from "./season-picker";
import { phaseGuide } from "./phase-guide";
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
const role: Record<string, string> = {
  wolf: "หมาป่า",
  doctor: "หมอ",
  seer: "ผู้หยั่งรู้",
  villager: "ชาวบ้าน",
};
const phases: Record<string, string> = {
  lobby: "ห้องรอ",
  day: "กลางวัน",
  night: "กลางคืน",
  dawn: "รุ่งเช้า",
  vote: "ลงคะแนน",
  end: "จบเกม",
};
const playerNameOf = (
  s: { people: { id: string; name: string }[] },
  id: string,
) => s.people.find((a) => a.id === id)?.name || "ข้ามโหวต";
const next: Record<string, string> = {
  night: "ประกาศผล",
  dawn: "เริ่มพูดคุย",
  day: "เปิดโหวต",
  vote: "เปิดผลโหวต",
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
  fate?: "wolf" | "vote" | "left";
  mute: boolean;
};
type State = {
  id: string;
  gm: boolean;
  code: string;
  phase: string;
  dealRemaining?: number;
  introRemaining?: number;
  rev: number;
  round: number;
  quietNight?: boolean;
  left: number;
  remainingMs?: number;
  paused: boolean;
  news: string;
  winner: string;
  verdict?: ClientVerdict;
  history?: GmRound[];
  info: string;
  targets: string[];
  canChat: boolean;
  chat: {
    id?: number;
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
  litRef.current = lit;
  useEffect(() => {
    let stop: (() => void) | undefined,
      active = true;
    import("./scene").then((s) => {
      if (!active) return;
      const mounted = s.mount(ref.current!, fire, litRef.current);
      if (!mounted) return;
      stop = mounted.stop;
      handle.current = mounted;
    });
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
      {!show &&
        (card && p.role ? (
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
        ) : card ? (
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
        ) : p.dead ? (
          <DeadIcon fate={p.fate} />
        ) : (
          <UserRound aria-hidden="true" />
        ))}
    </>
  );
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
  onCloseRef.current = onClose;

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
function App() {
  const [choice, setChoice] = useState(""),
    [confirmKind, setConfirmKind] = useState<"" | "leave" | "next">(""),
    [inviteLink, setInviteLink] = useState("");
  const [mobileChatOpen, setMobileChatOpen] = useState(false),
    [mobileInfoOpen, setMobileInfoOpen] = useState(false),
    [unreadChat, setUnreadChat] = useState(0);

  const [s, state] = useState<State>(),
    [modal, setModal] = useState(invite ? "join" : ""),
    [name, setName] = useState(""),
    [code, setCode] = useState(invite),
    [notice, note] = useState(""),
    [liveNotice, setLiveNotice] = useState(""),
    [formError, setFormError] = useState(""),
    [sound, audio] = useState(false),
    [full, fullscreen] = useState(false),
    season = useSeason(),
    [online, status] = useState(false),
    [av, setAv] = useState("connecting"),
    [draft, write] = useState(""),
    [liveRooms, setLiveRooms] = useState<LiveRoomSummary[]>([]),
    [verdictModal, setVerdictModal] = useState<{
      verdict: ClientVerdict;
      initialFlipped: boolean;
      auto?: boolean;
    } | null>(null),
    [gmSeenVerdict, setGmSeenVerdict] = useState(0),
    [flippedSeats, setFlippedSeats] = useState<Record<string, boolean>>({}),
    [, refresh] = useState(0);
  useEffect(() => {
    setChoice("");
    setConfirmKind((v) => (v === "next" ? "" : v));
  }, [s?.rev, s?.id, online, s?.paused]);
  useEffect(() => {
    if (!s) {
      setConfirmKind("");
      setInviteLink("");
    }
  }, [s]);
  useEffect(() => setFormError(""), [modal, name, code]);
  const modalRef = useRef(modal);
  modalRef.current = modal;
  const nameId = useId(),
    codeId = useId(),
    formErrorId = useId(),
    inviteInputId = useId(),
    readyCountId = useId();
  const timer = useRef(0),
    liveTimer = useRef(0),
    toastRef = useRef<HTMLDivElement>(null),
    lastFocusRef = useRef<HTMLElement | null>(null),
    log = useRef<HTMLDivElement>(null),
    lastSeenChatIdRef = useRef<number | null>(null),
    chatRoomRef = useRef(""),
    activeCodeRef = useRef(""),
    lastMediaPhaseRef = useRef({ room: "", phase: "" }),
    resumingRef = useRef<{ code: string; auto: boolean } | null>(null),
    inRoomRef = useRef(false),
    lastVerdictSeqRef = useRef<number | null>(null),
    verdictRoomRef = useRef("");
  inRoomRef.current = !!s;
  function probeSavedRooms() {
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
  function dismissToast(manual = false) {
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
  }
  function scheduleDismiss() {
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      if (toastRef.current?.contains(document.activeElement)) return;
      dismissToast(false);
    }, 3500);
  }
  function toast(msg: string) {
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
  }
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
  useEffect(() => {
    document.title = s
      ? `ห้อง ${s.code} · ${phases[s.phase] ?? s.phase} | Werewolf · คืนหอนหลอนหมาป่า`
      : "Werewolf · คืนหอนหลอนหมาป่า";
  }, [s?.code, s?.phase]);
  useEffect(() => {
    document.onfullscreenchange = () =>
      fullscreen(!!document.fullscreenElement);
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
        () => refresh((n) => n + 1),
        toast,
      ));
      setAv("connecting");
      socket.onopen = () => {
        if (stopped) {
          socket.close(1000, "Page closed");
          return;
        }
        status(true);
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
          resumingRef.current = { code: tabSaved.code, auto: true };
          send({ type: "resume", code: tabSaved.code, token: tabSaved.token });
        } else {
          probeSavedRooms();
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
          setLiveRooms(list);
          return;
        }
        if (m.type === "error") {
          if (resumingRef.current) {
            const failed = resumingRef.current;
            resumingRef.current = null;
            clearTabSession();
            removeSavedRoom(failed.code);
            setLiveRooms((list) => list.filter((r) => r.code !== failed.code));
            state(undefined);
            if (!failed.auto) {
              if (
                modalRef.current === "create" ||
                modalRef.current === "join"
              ) {
                setFormError(m.error);
              } else {
                toast(m.error);
              }
            } else {
              probeSavedRooms();
            }
          } else {
            if (modalRef.current === "create" || modalRef.current === "join") {
              setFormError(m.error);
            } else {
              toast(m.error);
            }
          }
          return;
        }
        if (m.type === "tick") {
          state((old) =>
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
              if (ws === socket) setAv("error");
            });
          return;
        }
        if (m.type === "mediaStatus") {
          setAv(m.ok ? "ready" : m.offline ? "offline" : "error");
          return;
        }
        if (m.type !== "state") return;
        resumingRef.current = null;
        activeCodeRef.current = m.code;
        const me = m.people.find((p: Person) => p.id === m.id);
        saveTabSession({ code: m.code, token: m.token });
        upsertSavedRoom({
          code: m.code,
          token: m.token,
          name: me?.name,
          gm: !!m.gm,
        });
        setLiveRooms([]);
        const stopWolfTracks =
          me.role === "wolf" &&
          !me.dead &&
          lastMediaPhaseRef.current.room === m.code &&
          lastMediaPhaseRef.current.phase === "vote" &&
          m.phase === "night";
        media.sync(
          m.id,
          m.people
            .filter((p: Person) => p.id !== m.id && p.online && !p.bot)
            .map((p: Person) => p.id),
          me.allowed,
          m.gm,
          // Apply the private night audience before changing or stopping any local tracks.
          me.role === "wolf" &&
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
        if (m.phase === "intro") setModal("");
        state(m);
        // The reveal stays open while players chat after the game; it clears with the phase.
        setModal((v) =>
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
        status(false);
        current.close();
        if (stopped) return;
        if (e.code === 4001) {
          clearTabSession();
          if (activeCodeRef.current) removeSavedRoom(activeCodeRef.current);
          activeCodeRef.current = "";
          state(undefined);
          history.replaceState(null, "", gameRoot);
          location.reload();
          return;
        }
        if (e.code === 4003) {
          clearTabSession();
          activeCodeRef.current = "";
          setLiveRooms([]);
          state(undefined);
          history.replaceState(null, "", gameRoot);
          toast("เปิดห้องนี้ในแท็บอื่นแล้ว");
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
      document.onfullscreenchange = null;
    };
  }, []);
  useEffect(() => {
    const refreshRooms = () => {
      if (!inRoomRef.current && ws?.readyState === 1) probeSavedRooms();
    };
    window.addEventListener("focus", refreshRooms);
    window.addEventListener("storage", refreshRooms);
    return () => {
      window.removeEventListener("focus", refreshRooms);
      window.removeEventListener("storage", refreshRooms);
    };
  }, []);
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
      setMobileChatOpen(false);
      setMobileInfoOpen(false);
    };
    window.addEventListener("keydown", dismiss);
    return () => window.removeEventListener("keydown", dismiss);
  }, [mobileChatOpen, mobileInfoOpen]);
  useEffect(() => write(""), [s?.phase]);
  const me = s?.people.find((a) => a.id === s.id),
    players = s?.people.slice(1) ?? [],
    gm = s?.people[0],
    seerResult = (() => {
      const text = s && !s.gm ? s.info : "";
      const at = text ? text.lastIndexOf(": ") : -1;
      if (at < 1) return undefined;
      return {
        name: text.slice(0, at),
        wolf: text.slice(at + 2).trim() === "เป็นหมาป่า",
      };
    })(),
    lobby = s?.phase === "lobby",
    end = s?.phase === "end",
    daylight =
      s?.phase === "dawn" ||
      s?.phase === "day" ||
      s?.phase === "vote",
    actionable = s?.phase === "night" || s?.phase === "vote",
    readyCount = players.filter((player) => player.ready && player.online).length,
    allPlayersReady = players.length === 8 && readyCount === 8;
  const countdown = useCountdown(
    s?.left ?? 0,
    s?.rev ?? 0,
    !!s && online && !s.paused,
    s?.phase ?? "",
    s?.winner ?? "",
    s?.remainingMs,
  );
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
      !countdown.muted
    ) {
      const audioContext = sharedAudio();
      if (audioContext) playDealCue(audioContext, "ready");
    }
    previousOwnReady.current = { code: s.code, ready };
  }, [s?.code, lobby, s?.gm, me?.ready, countdown.muted]);
  const guide = s
    ? phaseGuide({
        phase: s.phase,
        gm: s.gm,
        dead: !!me?.dead,
        role: me?.role,
        ready: !!me?.ready,
        paused: s.paused,
        choiceName: me?.choice ? playerNameOf(s, me.choice) : "",
        playerCount: players.length,
        quietNight: !!s.quietNight,
      })
    : null;
  useEffect(() => {
    setFlippedSeats({});
  }, [s?.code, lobby, end]);
  function toggleSeatFlip(id: string) {
    setFlippedSeats((prev) => ({ ...prev, [id]: !prev[id] }));
    playSeatFlip(countdown.muted);
  }
  useEffect(() => {
    if (!s) {
      chatRoomRef.current = "";
      lastSeenChatIdRef.current = null;
      setMobileChatOpen(false);
      setUnreadChat(0);
      return;
    }
    const latestId = s.chat.length ? (s.chat[s.chat.length - 1].id ?? 0) : 0;
    if (s.chat.length === 0) setUnreadChat(0);
    if (chatRoomRef.current !== s.code) {
      chatRoomRef.current = s.code;
      lastSeenChatIdRef.current = latestId;
      setUnreadChat(0);
      return;
    }
    if (lastSeenChatIdRef.current === null) {
      lastSeenChatIdRef.current = latestId;
      return;
    }
    const prevId = lastSeenChatIdRef.current;
    const incoming = s.chat.filter((c) => (c.id ?? 0) > prevId);
    lastSeenChatIdRef.current = Math.max(prevId, latestId);
    const newestOther = [...incoming]
      .reverse()
      .find((c) => c.from && c.from !== s.id);
    if (newestOther) {
      playChatSound(newestOther.secret ? "secret" : "receive", countdown.muted);
    }
    if (!mobileChatOpen) {
      setUnreadChat((count) => count + incoming.filter((c) => c.from && c.from !== s.id).length);
    }
  }, [s?.code, s?.id, s?.chat, countdown.muted, mobileChatOpen]);
  useEffect(() => {
    if (!s) {
      verdictRoomRef.current = "";
      lastVerdictSeqRef.current = null;
      setVerdictModal(null);
      return;
    }
    if (verdictRoomRef.current !== s.code) {
      verdictRoomRef.current = s.code;
      lastVerdictSeqRef.current = s.verdict?.seq ?? 0;
      setVerdictModal(null);
      return;
    }
    if (!s.verdict) {
      lastVerdictSeqRef.current = 0;
      setVerdictModal(null);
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
      if (s.phase !== "intro" && s.phase !== "deal") {
        setChoice("");
        setConfirmKind("");
        setVerdictModal({
          verdict: s.verdict,
          initialFlipped: false,
          auto: true,
        });
      }
    }
  }, [s?.code, s?.phase, s?.verdict?.seq]);
  const act = (type: string, target?: string, value?: boolean) =>
    send({ type, target, value, rev: s?.rev });
  const enabled = (k: string) =>
    media.streams
      .get(s!.id)
      ?.getTracks()
      .some((t) => t.kind === k && t.enabled && t.readyState === "live");
  const camera = s && !!enabled("video");
  useEffect(() => {
    if (s && online && !!me?.camera !== camera)
      send({ type: "camera", value: camera });
  }, [camera, online, s?.id, me?.camera]);
  const playerName = (id: string) =>
    s?.people.find((a) => a.id === id)?.name || "ข้ามโหวต";
  const matchingSaved = liveRooms.find(
    (r) => r.code === code.trim().toUpperCase(),
  );
  return (
    <>
      {season.active && <SeasonCanvas kind={season.active} calm={!!s} />}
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
          onClick={() => audio(ambient())}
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
      {!s ? (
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
                        {r.round ? ` · รอบ ${r.round}` : ""} · {r.players}/8 คน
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
            <span>
              <Users aria-hidden="true" />8 ผู้เล่น + 1 Game Master
            </span>
          </footer>
        </main>
      ) : (
        <div
          className={"room " + s.phase}
          inert={s.phase === "intro" || s.phase === "deal"}
        >
          <header>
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
          </header>
          <div className="layout">
            <div className="board">
              <div className="phase">
                <div className="phaseInfo">
                  <span className="phaseName">
                    {s.phase === "night" || lobby ? (
                      <Moon aria-hidden="true" />
                    ) : (
                      <Sun aria-hidden="true" />
                    )}
                    {phases[s.phase]}
                  </span>
                  {lobby ? (
                    <span className="phaseMeta">{players.length}/8 คน</span>
                  ) : !end ? (
                    <span className="phaseMeta">รอบ {s.round}</span>
                  ) : null}
                </div>
                <div className="phaseTools">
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
                      {(() => {
                        const Icon = roleIcons[me.role as keyof typeof roleIcons];
                        return <Icon aria-hidden="true" />;
                      })()}
                    </button>
                  )}
                  {!s.gm && (
                    <button
                      type="button"
                      className="mobileInfoToggle"
                      aria-label="เปิดข้อมูล GM"
                      aria-expanded={mobileInfoOpen}
                      onClick={() => setMobileInfoOpen(true)}
                    >
                      <Crown aria-hidden="true" />
                    </button>
                  )}
                  <button
                    type="button"
                    className="mobileChatToggle"
                    aria-label="เปิดแชต"
                    aria-expanded={mobileChatOpen}
                    onClick={() => { setMobileChatOpen(true); setUnreadChat(0); }}
                  >
                    <MessageCircle aria-hidden="true" />
                    {unreadChat > 0 && <span className="unreadBadge">{unreadChat > 99 ? "99+" : unreadChat}</span>}
                  </button>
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
              </div>
              {guide?.title && !(lobby && !s.gm && online) && (
                <div
                  className={"phaseGuide " + guide.tone}
                  role="status"
                  aria-live="polite"
                >
                  <strong>{guide.title}</strong>
                  <span>{guide.hint}</span>
                  {!s.gm &&
                    actionable &&
                    me?.choice &&
                    s.targets.length > 0 &&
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
                            : "ยืนยัน · พร้อมแล้ว"}
                      </button>
                    )}
                </div>
              )}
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
                  <b>{seerResult.wolf ? "เป็นหมาป่า" : "ไม่ใช่หมาป่า"}</b>
                </div>
              )}
              {lobby && !s.gm && online && (
                <div className="lobbyReady">
                  <button
                    type="button"
                    className={me?.ready ? "readyOn" : "readyGold"}
                    aria-label={me?.ready ? "ยกเลิกพร้อม" : undefined}
                    aria-pressed={!!me?.ready}
                    onClick={() => act("ready")}
                  >
                    {me?.ready && <Check aria-hidden="true" />}
                    {me?.ready ? "พร้อมแล้ว · ยกเลิกพร้อม" : "พร้อมเล่น"}
                  </button>
                  <span>พร้อมแล้ว {readyCount}/8 คน</span>
                </div>
              )}
              <div className="circle">
                {countdown.overlay}
                <Scene fire lit={!daylight} />
                {Array.from({ length: 8 }, (_, i) => {
                  const a = players[i],
                    target = actionable && a && s.targets.includes(a.id),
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
                      key={a?.id || i}
                      className={
                        "seat pos" +
                        i +
                        (a?.id === s.id ? " self" : "") +
                        (target ? " target" : "") +
                        (a?.dead ? " dead" : "") +
                        (a && isSpeaking(a) ? " speaking" : "")
                      }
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
                          <small>
                            {end && a.role
                              ? role[a.role]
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
              {s.phase === "night" && me?.role === "wolf" && !me.dead && (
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
            </div>
            {(mobileChatOpen || mobileInfoOpen) && (
              <div
                className="chatBackdrop"
                aria-hidden="true"
                onClick={() => {
                  setMobileChatOpen(false);
                  setMobileInfoOpen(false);
                }}
              />
            )}
            <aside
              className="mobileChatSheet"
              data-open={mobileChatOpen}
              data-info={mobileInfoOpen}
              data-gm={!!s.gm}
            >
              <div className="gmInfo">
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
              <div className="roleRoster">
                <span className="roleRosterTitle">
                  {lobby ? "บทในเกม" : "บทที่แจกตอนเริ่มเกม"}
                </span>
                <div className="roleRosterGrid">
                  {Object.entries(roleCounts).map(([key, count]) => {
                    const Icon = roleIcons[key as keyof typeof roleIcons];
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
                    setVerdictModal({
                      verdict: s.verdict!,
                      initialFlipped: false,
                    });
                  }}
                >
                  <ScrollText aria-hidden="true" />
                  เปิดการ์ดผลรอบนี้
                </button>
              )}
              {end && (
                <p className={"winner " + s.winner} role="status">
                  {s.winner === "wolves" ? "หมาป่า" : "ชาวบ้าน"}ชนะ
                </p>
              )}
              {end && s.history && !s.gm && (
                <button
                  type="button"
                  className="verdictReplay"
                  onClick={() => setModal("history")}
                >
                  <ScrollText aria-hidden="true" />
                  ดูประวัติเกม
                </button>
              )}
              </div>
              {s.gm ? (
                <div className="panel">
                  {lobby ? (
                    <>
                      {players.length < 8 && (
                        <button type="button" onClick={() => act("bots")}>
                          <Plus aria-hidden="true" />
                          เติมบอตให้ครบ 8 คน
                        </button>
                      )}
                      <button
                        type="button"
                        className="gold gmStart"
                        disabled={!allPlayersReady}
                        onClick={() => act("start")}
                      >
                        <Play aria-hidden="true" />
                        เริ่มเกม
                      </button>
                    </>
                  ) : end ? (
                    <button
                      type="button"
                      className="gold"
                      onClick={() => act("reset")}
                    >
                      กลับห้องรอ
                    </button>
                  ) : (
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
                    ข้ามโหวต
                  </button>
                </section>
              )}
              {s.gm && s.history && (
                <History rounds={s.history} ended={end} />
              )}
              <h2 className="chatHeading">
                <Radio aria-hidden="true" />
                {s.phase === "night" && (s.gm || me?.role === "wolf")
                  ? "แชตทีมหมาป่า"
                  : "แชตหมู่บ้าน"}
                <button
                  type="button"
                  className="minimizeChat"
                  aria-label="ปิดแชต"
                  title="ปิดแชต"
                  onClick={() => setMobileChatOpen(false)}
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
                        key={c.id ?? i}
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
                    s.phase === "night" && (s.gm || me?.role === "wolf")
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
            </aside>
          </div>
        </div>
      )}
      {s && end && (s.winner === "wolves" || s.winner === "villagers") && (
        <VictoryFx side={s.winner} intense={false} />
      )}
      {s && verdictModal && s.phase !== "intro" && s.phase !== "deal" && (
        <VerdictReveal
          key={
            verdictModal.verdict.seq +
            "-" +
            (verdictModal.initialFlipped ? 1 : 0)
          }
          verdict={verdictModal.verdict}
          initialFlipped={verdictModal.initialFlipped}
          autoClose={!!verdictModal.auto}
          muted={countdown.muted}
          onClose={() => setVerdictModal(null)}
        />
      )}
      {s?.phase === "deal" && me && (
        <Deal
          key={s.rev}
          remaining={s.dealRemaining!}
          me={me}
          players={players}
          gm={s.gm}
          act={act}
          bell={countdown.button}
          audio={countdown.audio}
        />
      )}
      {s?.phase === "intro" && (
        <Intro
          remaining={s.introRemaining ?? 7000}
          audio={sound ? ctx : undefined}
          skip={s.gm && online ? () => act("skipIntro") : undefined}
        />
      )}
      {choice && actionable && s?.targets.includes(choice) && !s.paused && online && (
        <ChoiceModal
          title={
            choice === "abstain"
              ? "ยืนยันการข้ามโหวต?"
              : s.phase === "vote"
                ? "โหวตให้ผู้เล่นคนนี้ออก?"
                : me?.role === "wolf"
                  ? "เลือกผู้เล่นคนนี้เป็นเหยื่อ?"
                  : me?.role === "doctor"
                    ? "ปกป้องผู้เล่นคนนี้?"
                    : "ตรวจสอบผู้เล่นคนนี้?"
          }
          name={choice === "abstain" ? "ข้ามโหวต" : playerName(choice)}
          cancel={() => setChoice("")}
          confirmChoice={() => {
            act("choose", choice);
            setChoice("");
          }}
        />
      )}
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
      {s && inviteLink && (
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
      )}
      {modal === "role" && me?.role && (
        <ModalDialog
          key="role"
          className="roleDialog"
          ariaLabel="การ์ดบทบาทของคุณ"
          onClose={() => setModal("")}
        >
          <div className="cardReview">
            <RoleCard role={me.role} />
            <button
              type="button"
              data-autofocus=""
              onClick={() => setModal("")}
            >
              ปิดการ์ด
            </button>
          </div>
        </ModalDialog>
      )}
      {modal === "rules" && (
        <ModalDialog
          key="rules"
          className="modal"
          labelledBy="rulesTitle"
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
          <h1 id="rulesTitle">วิธีเล่น</h1>
          <p>GM (ผู้ดำเนินเกม) สร้างห้อง ส่งลิงก์ให้ผู้เล่น 8 คน หรือเติมบอต แล้วเริ่มเมื่อทุกคนพร้อม</p>
          <h2>เริ่มเกม</h2>
          <p>
            หลังแจกบท เกมเริ่มด้วยช่วงกลางวัน 180 วินาทีให้ทุกคนพูดคุยกัน แล้วลงคะแนน 30 วินาที จากนั้นเข้าสู่คืนที่ 1
          </p>
          <h2>กลางคืน</h2>
          <p>
            คืนแรกเป็นคืนทำความรู้จัก หมาป่าได้รู้จักพวกกันและคุยกันได้ แต่ยังไม่มีใครลงมือและไม่มีใครตาย
            ตั้งแต่คืนที่สอง หมาป่า 2 คนปรึกษากันในแชตลับเพื่อเลือกเหยื่อ หมอช่วยได้ 1 คน (ห้ามเลือกตัวเอง และห้ามเลือกคนเดิมสองคืนติดกัน) ผู้หยั่งรู้ตรวจได้ 1 คน
            ส่วนชาวบ้าน 4 คนรอรุ่งเช้า
          </p>
          <h2>กลางวัน</h2>
          <p>คุยกันเพื่อหาหมาป่า แล้วแตะที่นั่งเพื่อโหวต ผู้ที่ได้คะแนนเกินครึ่งของบัตรที่ลงคะแนนจะถูกขับออก ถ้าเสมอหรือเสียงไม่ถึงครึ่งจะไม่มีใครถูกขับออก คนที่ตายจะถูกเปิดบทบาททันที</p>
          <p>
            ชาวบ้านชนะเมื่อกำจัดหมาป่าหมด หมาป่าชนะเมื่อเหลือจำนวนเท่ากับหรือมากกว่าฝ่ายชาวบ้าน
          </p>
          <button
            type="button"
            className="gold"
            data-autofocus=""
            onClick={() => setModal("")}
          >
            เข้าใจแล้ว
          </button>
        </ModalDialog>
      )}
      {modal === "history" && s?.history && (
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
          <History rounds={s.history} ended reveal />
          <button
            type="button"
            className="gold"
            onClick={() => setModal("")}
          >
            กลับไปที่ห้อง
          </button>
        </ModalDialog>
      )}
      {(modal === "create" || modal === "join") && (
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
      )}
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
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
