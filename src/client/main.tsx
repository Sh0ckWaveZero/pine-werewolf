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
  Send,
  LogOut,
  Moon,
  Sun,
  SlidersHorizontal,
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
import { EarnedXP, FormAccount, FormProfile, FormSignIn, forgetSignIn, formBeforeSignIn, Profile, SeatElsewhere, SIGNED_OUT, takeLoginProblem, useAccount } from "./account";
import type { Mic } from "../shared/discord";
import { DiscordPanel, MicAll, MicRole, SeatMic, VoiceOff } from "./discord";
import { ModalDialog } from "./modal-dialog";
import { RoleTour } from "./role-tour";
import { NightCall } from "./night-call";
import { callOf, introRoles } from "../shared/night";
import "./role-tour.css";
import { ChatExpand, ChatGrip, useChatSize } from "./chat-size";
import { TeamEditor, RoleNotice, PhaseExtras, MotionButton, useMotion, type Motion, HealButtons, prompts } from "./expansion";
import {
  daySeconds,
  DEFAULT_PLAYERS,
  MAX_PLAYERS,
  MIN_PLAYERS,
  roleCountsFor, decks, isWolf, ROLES, winnerNames, winnerReasons, deckError, rulesNames, type Counts, type Role, type Rules,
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
import { RoleReview, VoiceButton } from "./role-voice";
const RoleCatalog = lazy(() => import("./role-catalog"));
import { reconnectDelay } from "./reconnect";
import { startAmbience } from "./phase-audio";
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
import "./responsive.css";
import "./popup-theme.css";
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
/** The GM's button that moves the game on: at night it wakes the next role until none is left. */
function nextLabel(s: State) {
  const upcoming = s.call && s.calls?.[s.calls.indexOf(s.call) + 1];
  return upcoming ? "ปลุก" + role[upcoming] : next[s.phase];
}
type Person = {
  id: string;
  name: string;
  bot: boolean;
  /** Set once the player has connected Discord. */
  level?: number;
  /** The GM's Discord picture. */
  picture?: string;
  ready: boolean;
  online: boolean;
  opened?: boolean;
  accepted?: boolean;
  role?: string;
  choice?: string;
  locked?: boolean;
  dead: boolean;
  fate?: "wolf" | "vote" | "power" | "left";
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
  /** GM only: names to keep muted on Discord while the others talk. */
  silent?: string[];
  /** GM only, on a server with a bot: every player's microphone. */
  mics?: Mic[];
  /** The GM has muted and deafened this player on Discord. Nobody else is told. */
  voiceOff?: boolean;
  /** The GM can mute connected players on Discord from this game. */
  /** This seat belongs to the Discord account signed in here. */
  linked?: boolean;
  /** After a game: the XP this player got from it, and their new total. */
  earned?: { gained: number; total: number };
  /** The tied players' ids, while a second ballot is open. */
  runoff?: string[];
  left: number;
  /** The clock ran out and the phase waits for the GM. */
  timeUp?: boolean;
  /** The step of the role introduction, while the GM gives one. */
  tour?: number;
  /** GM only: the first day, when the roles can be introduced. */
  canTour?: boolean;
  /** The role the GM has woken, at night. */
  call?: Role;
  /** GM only: every role to wake tonight, in order. */
  calls?: Role[];
  /** This player's role is the one awake. */
  awake?: boolean;
  /** GM only: everyone with something to choose has locked it in. */
  allLocked?: boolean;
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
installAudioUnlock();
let ws: WebSocket;
function send(m: object) {
  if (ws?.readyState === 1) ws.send(JSON.stringify(m));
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
/** What a seat shows: the role card, a face-down card, or a mark for the dead. */
function SeatPicture({
  p,
  card = false,
  flipped = false,
}: {
  p: Person;
  card?: boolean;
  flipped?: boolean;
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
/** The GM's Discord picture, or the plain figure when there is none or it no longer loads. */
function HostPicture({ p }: { p: Person }) {
  const [broken, setBroken] = useState(false);
  if (!p.picture || broken) return <SeatPicture p={p} />;
  return (
    <img src={p.picture} alt="" width={62} height={62} referrerPolicy="no-referrer" onError={() => setBroken(true)} />
  );
}
const supportsPopover =
  typeof HTMLElement !== "undefined" &&
  Object.hasOwn(HTMLElement.prototype, "popover");
const gameRoot = new URL("./", location.href);
const invite = new URLSearchParams(location.search).get("room") || "";
function ChoiceModal({
  phase,
  title,
  name,
  cancel,
  confirmChoice,
}: {
  phase: string;
  title: string;
  name: string;
  cancel: () => void;
  confirmChoice: () => void;
}) {
  const titleId = useId();
  const nameId = useId();
  return (
    <ModalDialog
      className={`choice ${phase}`}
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
        <div className="choiceScene" aria-hidden="true" />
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
  const setMic = (target: string, mute: boolean) => act("mic", target, mute);
  return {
    setMic,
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
  const activeCodeRef = { current: "" };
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
      if (ws !== socket) return;
      h.setStatus(false);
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
        <img className="menuLogo" src="./assets/wolf-moon.svg" alt="" width={64} height={64} />
        <h1>Werewolf</h1>
        <Profile playing={liveRooms.length > 0} />
        {liveRooms.length > 0 && (
          <div className="resumeList">
            {liveRooms.slice(0, 2).map((r) => (
              <div key={r.code} className="resumeCard">
                <button
                  type="button"
                  className="resumeRoom"
                  disabled={!online}
                  onClick={() => resumeRoom(r.code)}
                >
                  <span>
                    <strong>กลับเข้าห้อง {r.code}</strong>
                    <small>{r.name}{r.gm && " (GM)"}</small>
                    <small>
                      {phases[r.phase] ?? r.phase}
                      {r.round ? ` รอบ ${r.round}` : ""} {r.players}/{r.size ?? DEFAULT_PLAYERS} คน
                    </small>
                    {r.activeHere && <small>เปิดอยู่ในแท็บอื่น</small>}
                  </span>
                  <ChevronRight aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="resumeDismiss"
                  aria-label={`ซ่อนห้อง ${r.code}`}
                  title="ซ่อนห้องเดิม"
                  onClick={() => dismissSavedRoom(r.code)}
                >
                  <X aria-hidden="true" />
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
        <span role="status">
          <b className={online ? "on" : ""} aria-hidden="true" />
          {online ? "เชื่อมต่อแล้ว" : "กำลังเชื่อมต่อ"}
        </span>
        <span>ผู้เล่น {MIN_PLAYERS}–{MAX_PLAYERS} คน และ GM 1 คน</span>
        <WhatsNewButton open={() => setModal("news")} />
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
        title="คัดลอกลิงก์เชิญ"
        aria-label={`คัดลอกลิงก์เชิญเข้าห้อง ${s.code}`}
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
      <VoiceOff off={s.voiceOff} />
      {wide && (
        <div className="controls">
          <LeaveButton setChoice={setChoice} setConfirmKind={setConfirmKind} />
        </div>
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
      ขาดการเชื่อมต่อ กำลังเชื่อมใหม่…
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
      {(!!s.left || s.timeUp) && (
        <span className={"clock " + (s.timeUp ? "timeUp" : countdown.level)}>
          <Timer aria-hidden="true" />
          {s.paused
            ? "พักเกม"
            : s.timeUp
              ? "หมดเวลา"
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
          title="ดูการ์ดของฉัน"
          aria-label="ดูการ์ดของฉัน"
          onClick={() => {
            startGyro(); // no-op once started; covers a reload after the deal
            setModal("role");
          }}
        >
          {/* The same icon for every role, so the button gives nothing away over a shoulder. */}
          <IdCard aria-hidden="true" />
        </button>
      )}
      {s.gm ? (
        <button
          type="button"
          className="gmShortcut"
          aria-controls="gmControls"
          onClick={() => {
            const panel = document.getElementById("gmControls");
            panel?.focus({ preventScroll: true });
            panel?.scrollIntoView({ block: "start" });
          }}
        >
          <SlidersHorizontal aria-hidden="true" />
          {lobby ? "ตั้งค่าห้อง" : "คุมเกม"}
        </button>
      ) : (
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
        {names.length > 0 && <span>ผู้ชนะ {names.join(", ")}</span>}
        {s.earned && <EarnedXP {...s.earned} />}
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
        due: s.timeUp ? "time" : s.allLocked ? "locked" : undefined,
        nextLabel: nextLabel(s),
        called: s.call && role[s.call],
        awake: s.awake,
        canTour: s.canTour,
        choiceName: me?.choice ? playerNameOf(s, me.choice) : "",
        playerCount: players.length,
        seats,
        runoffNames: s.runoff?.map((id) => playerNameOf(s, id)),
      })
    : null;
  if (s?.gm && s.call && s.calls)
    return (
      <NightCall call={s.call} calls={s.calls} round={s.round} players={players} playerName={(id) => playerNameOf(s, id)} />
    );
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
                  ? "แก้ไขคำตอบ"
                  : s.phase === "vote"
                    ? "ยืนยันโหวต"
                    : s.phase === "hunt"
                    ? "ยืนยันการยิง"
                    : ["seer", "mystic", "apprentice"].includes(me.role ?? "")
                    ? "ยืนยันและดูผล"
                    : "ยืนยันคำตอบ"}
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
          {!s.linked && <SeatElsewhere />}
          <button
            type="button"
            className={me?.ready ? "readyOn" : "readyGold"}
            onClick={() => act("ready")}
          >
            {me?.ready && <Check aria-hidden="true" />}
            {me?.ready ? "ยกเลิกความพร้อม" : "พร้อมเล่น"}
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
  const { me, players, lobby, end, actionable, targetIds, ring, daylight, act, playerName } =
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
          mic = a && s.mics?.find((m) => m.id === a.id),
          target = actionable && a && targetIds.has(a.id),
          canTarget = !!(a && target && !s.paused),
          picked = !!a && !lobby && !end && me?.choice === a.id,
          showingCard = !!(
            a &&
            !lobby &&
            a.role
          ),
          isFlipped = !!(a && showingCard && flippedSeats[a.id]);
        return (
          <div
            key={a ? a.id : "seat-" + row + "-" + column}
            className={
              "seat" +
              (a?.id === s.id ? " self" : "") +
              (target ? " target" : "") +
              (picked ? " picked" : "") +
              (s.gm && s.call && a && callOf(a.role) !== s.call ? " asleep" : "") +
              (a && s.runoff && !s.runoff.includes(a.id) ? " notTied" : "") +
              (a?.dead ? " dead" : "") +
              (end && a && s.winners ? (s.winners.includes(a.id) ? " won" : " lost") : "")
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
                    canTarget ? picked : showingCard ? isFlipped : undefined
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
                  <SeatPicture
                    p={a}
                    card={!lobby}
                    flipped={isFlipped}
                  />
                  <span>
                    {a.name}
                    {a.id === s.id ? " (คุณ)" : ""}
                    {a.level && <em className="seatLevel">เลเวล {a.level}</em>}
                  </span>
                </button>
                {end && s.winners?.includes(a.id) && (
                  <b className="winTag">
                    <Trophy aria-hidden="true" /> ชนะ
                  </b>
                )}
                <small>
                  {end && a.role
                    ? role[a.role] + (s.disqualified?.includes(a.id) ? " (ถูกลงโทษ)" : a.dead ? " (ตาย)" : " (รอด)")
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
                  {a.choice && <b className="seatChoice"> → {playerName(a.choice)}</b>}
                </small>
                {mic && <SeatMic mic={mic} name={a.name} setMic={room.setMic} />}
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
  setChoice: SetChoice;
  setConfirmKind: SetConfirmKind;
};
/** Leave: in the header on wide screens, under the seats in thumb reach on phones. */
function LeaveButton({ setChoice, setConfirmKind }: Omit<ControlsProps, "s">) {
  return (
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
  );
}
/** Keep abstaining near the seats, with the exit on the opposite side on phones. */
function BoardFooter({ s, room, setChoice, setConfirmKind }: ControlsProps & { room: Room }) {
  const { me, players } = room;
  const wide = useWide();
  const canAbstain = !s.gm && room.actionable && s.targets.includes("abstain");
  return (
    <>
      {s.phase === "night" && isWolf(me?.role) && !me?.dead && (
        <div className="packNote">
          {players
            .filter((p) => p.id !== s.id && isWolf(p.role) && !p.dead)
            .map((p) => (
              <span key={p.id}>
                {p.bot
                  ? "คู่หมาป่าเป็นบอต จึงคุยตอบไม่ได้"
                  : !p.online
                    ? p.name + " ออฟไลน์"
                    : "คุยกับ " + p.name + " (GM อ่านได้)"}
              </span>
            ))}
          ใช้แชตทีมหมาป่า อย่าพูดใน Discord
        </div>
      )}
      {(!wide || canAbstain) && (
        <div className="controls">
          {!wide && <LeaveButton setChoice={setChoice} setConfirmKind={setConfirmKind} />}
          {canAbstain && (
            <button
              type="button"
              onClick={() => {
                setConfirmKind("");
                setChoice("abstain");
              }}
            >
              {abstainLabel(s.phase)}
            </button>
          )}
        </div>
      )}
    </>
  );
}
/** The side panel's top: the GM, the roles in play, the latest news and the GM's controls. */
type HostProps = {
  s: State;
  room: Room;
  panels: ChatPanels;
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
/** Who runs the game. */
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
     <div>
       <HostPicture key={gm?.picture} p={gm!} />
     </div>
     <section>
       <small>
         <Crown aria-hidden="true" /> GM
       </small>
       <strong>
         {gm?.name}
         {s.gm ? " (คุณ)" : gm?.online ? "" : " (ออฟไลน์)"}
       </strong>
     </section>
   </div>
    </>
  );
}
/** Which roles are in this game, and how many of each. */
function RoleRoster({ room }: HostProps) {
  const { lobby } = room;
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
/** Room news, the replay button and the final result. */
function RoomNews({
  s,
  room,
  setModal,
  gmSeenVerdict,
  setGmSeenVerdict,
  setVerdictCard,
}: HostProps) {
  const { end } = room;
  return (
    <>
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
          ดูประวัติเกม
        </button>
      )}
    </>
  );
}
/** Only the GM can change room settings and advance play. */
function ControlPanel({ s, room, setChoice, setConfirmKind }: HostProps) {
  if (!s.gm) return null;
  const { lobby, end, act } = room;
  return (
    <div className="panel" id="gmControls" tabIndex={-1} role="region" aria-label="ส่วนควบคุมเกม">
      {lobby && <LobbyControls room={room} />}
      {(!lobby || s.mics?.some((mic) => mic.discord)) && (
        <DiscordPanel phase={s.phase} silent={s.silent ?? []} />
      )}
      <div className="panelRow">
        <MicAll s={s} setMic={room.setMic} />
        {!lobby && !end && s.canTour && (
          <button type="button" onClick={() => act("tour", undefined, 0)}>
            <BookOpen aria-hidden="true" />
            ปลุกทีละบท
          </button>
        )}
      </div>
      {!lobby && (end ? (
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
      ))}
    </div>
  );
}
/** In the lobby: the seat picker, the bot filler and the start button. */
function LobbyControls({ room }: { room: Room }) {
  const { seats, humans, players, allPlayersReady, act } = room;
  const hosts = players.filter((player) => !player.bot && player.online);
  const error = deckError(room.counts, seats);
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
          {error && <span className="formError" role="alert">{error}</span>}
          {players.length < seats && (
            <button type="button" onClick={() => act("bots")}>
              <Plus aria-hidden="true" />
              เติมบอตให้ครบ {seats} คน
            </button>
          )}
          <button
            type="button"
            className="gold gmStart"
            disabled={!allPlayersReady || !!error}
            onClick={() => act("start")}
          >
            <Play aria-hidden="true" />
            เริ่มเกม
          </button>
          {hosts.length > 0 && (
            <details className="hostTransfer">
              <summary>โอนหน้าที่ GM</summary>
              {hosts.map((player) => (
                <button type="button" key={player.id} onClick={() => act("transfer", player.id)}>
                  โอนหน้าที่ GM ให้ {player.name}
                </button>
              ))}
            </details>
          )}
    </>
  );
}
/** In play: pause, more time and the next phase. */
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
  const { act } = room;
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
              // Only cutting a phase short needs a second look.
              if (s.timeUp || s.allLocked) act("next");
              else setConfirmKind("next");
            }}
          >
            {nextLabel(s)}
            <ChevronRight aria-hidden="true" />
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
  verdictCard: VerdictCard;
  setVerdictCard: SetVerdictCard;
  countdown: Countdown;
  setChoice: SetChoice;
  setConfirmKind: SetConfirmKind;
};
/** Who a player's own side is, once the GM has woken them. */
function metNames(s: State) {
  const mine = s.people.find((p) => p.id === s.id)?.role;
  if (!isWolf(mine)) return s.info;
  const pack = s.people.filter((p) => p.id !== s.id && isWolf(p.role)).map((p) => p.name);
  return pack.length ? "หมาป่าด้วยกัน " + pack.join(", ") : "คุณเป็นหมาป่าตัวเดียว";
}
function GameLayer(props: LayerProps) {
  const called = props.s?.tour ? introRoles(props.room.counts)[props.s.tour - 1] : undefined;
  return (
    <>
      <StageEffects {...props} />
      {props.s && <RoleNotice s={props.s} room={props.room} />}
      <DealAndIntro {...props} />
      {props.s?.tour !== undefined && (
        <RoleTour
          at={props.s.tour}
          gm={props.s.gm}
          mine={props.room.me?.role}
          known={metNames(props.s)}
          microphones={
            !props.s.gm ? (
              <VoiceOff off={props.s.voiceOff} hold={props.s.linked} />
            ) : called ? (
              <MicRole s={props.s} role={called} setMic={props.room.setMic} />
            ) : (
              <MicAll s={props.s} setMic={props.room.setMic} />
            )
          }
          reachable={!!props.s.mics?.some((mic) => mic.discord)}
          counts={props.room.counts}
          rules={props.room.rules}
          daySeconds={daySeconds(props.room.seats)}
          online={props.online}
          go={(step) => props.room.act("tour", undefined, step)}
          finish={() => props.room.act("tour")}
        />
      )}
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
function DealAndIntro({ s, room, online, countdown }: LayerProps) {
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
          microphones={s.gm ? <MicAll s={s} setMic={room.setMic} /> : <VoiceOff off={s.voiceOff} hold={s.linked} />}
          bell={countdown.button}
          audio={countdown.audio}
        />
      )}
      {s?.phase === "intro" && (
        <Intro
          remaining={s.introRemaining ?? 7000}
          players={players.length}
          wolves={room.counts.drunk ? undefined : room.counts.wolf + room.counts.cub + room.counts.wolfman}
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
          phase={s.phase}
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
          phase={s.phase}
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
          phase={s.phase}
          title={s.call ? role[s.call] + "ยังไม่เสร็จ ไปต่อเลย?" : "จบช่วงนี้ก่อนเวลา?"}
          name={nextLabel(s)}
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
      className="modal scenicModal"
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
      มีอะไรใหม่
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
      <h1 id="newsTitle" tabIndex={-1} data-autofocus="">มีอะไรใหม่ใน v{shown.version}</h1>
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
  const [preview, setPreview] = useState<Role | null>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const closeCard = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (preview) closeCard.current?.focus({ preventScroll: true });
    else trigger.current?.focus({ preventScroll: true });
  }, [preview]);
  return (
    <ModalDialog
      key="rules"
      className="modal rulesModal"
      labelledBy={preview ? undefined : "rulesTitle"}
      ariaLabel={preview ? "การ์ด " + role[preview] : undefined}
      onClose={() => setModal("")}
    >
      <header className="rulesHead" inert={!!preview}>
        <h1 id="rulesTitle">วิธีเล่น {rulesNames[rules]}</h1>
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
      <section key={tab} inert={!!preview} className="rulesBody" aria-label={tab === "rules" ? "กติกา" : "บทบาท"} tabIndex={0}>
        {tab === "roles" ? (
          <Suspense fallback={<p className="roleLoading">กำลังโหลดคู่มือบทบาท…</p>}>
            <RoleCatalog rules={rules} onPreview={(r, button) => {
              trigger.current = button;
              setPreview(r);
            }} />
          </Suspense>
        ) : (
          <div className="rulesText">
      <p>
        ผู้สร้างห้องเป็น Game Master (GM) โดยอัตโนมัติ ไม่ได้รับการ์ดและไม่นับเป็นผู้เล่น โอนหน้าที่ให้ผู้เล่นในห้องรอเพื่อสลับที่กันได้ GM เลือกจำนวนที่นั่ง {MIN_PLAYERS}–{MAX_PLAYERS} ได้ ส่งลิงก์ให้ผู้เล่น หรือเติมบอต
        แล้วเริ่มเมื่อทุกที่นั่งพร้อม
      </p>
      <h2>พูดคุยกันผ่าน Discord</h2>
      <p>
        GM เชิญทุกคนเข้าห้องเสียงใน Discord ของกลุ่มและเป็นคนจัดการไมค์ กลางวันและช่วงโหวตพูดได้ ช่วงประกาศผลให้ฟัง GM ตอนแจกไพ่และกลางคืน GM ปิดไมค์ทุกคน คนที่ถูกปิดไมค์จะไม่ได้ยินเสียงด้วย ให้ดูคิวของตัวเองบนหน้าจอ คนที่ตายหรือถูกปิดเสียงห้ามพูดจนกว่า GM จะบอก หมาป่าคุยกันในแชตลับเท่านั้น
      </p>
      <h2>เริ่มเกม</h2>
      <p>
        หลังแจกบท เกมเริ่มด้วยช่วงกลางวัน 180 วินาทีขึ้นไปให้ทุกคนพูดคุยกัน แล้วลงคะแนน 30 วินาที จากนั้นเข้าสู่คืนที่ 1
      </p>
      <p>นาฬิกาบอกเวลาที่ควรใช้ในแต่ละช่วง พอหมดเวลา GM จะปรับไมค์ใน Discord แล้วกดไปช่วงต่อไปเอง มีเพียงช่วงนายพรานยิงที่จบเองเมื่อหมดเวลา</p>
      <h2>กลางคืน</h2>
      <p>
        GM ปลุกทีละบทตามลำดับ เลือกเป้าหมายได้เฉพาะตอนที่บทของคุณถูกปลุก บทที่ตายแล้วยังถูกเรียกตามปกติ ฝูงหมาป่าใช้แชตลับเลือกเหยื่อ ชุดคลาสสิกในห้อง 4–5 คนมีหมาป่า 1 ตัว ห้อง 6–8 คนมี 2 ตัว และห้อง 9–12 คนมี 3 ตัว
        {original && " ทั้งฝูงต้องเลือกเหยื่อคนเดียวกัน ถ้าเลือกไม่ตรงกันจะไม่มีใครตาย แม่มดถูกปลุกเป็นบทสุดท้ายเพื่อเลือกใช้ยา ช่วงนี้มีทุกคืนถ้าชุดไพ่มีแม่มดหรือคนเมา แม้แม่มดจะตายแล้ว "}
        หากลูกหมาป่าตาย ให้ฝูงเลือกเหยื่อต่างกันเพื่อโจมตีได้สองคนในคืนถัดไป หากเหลือหมาป่าตัวเดียวให้เลือกสองที่นั่งต่อกัน
      </p>
      <h2>กลางวัน</h2>
      <p>คุยกันเพื่อหาหมาป่า แล้วแตะที่นั่งเพื่อโหวต ผู้ที่ได้คะแนนเกินครึ่งของ{original ? "ผู้มีสิทธิ์โหวตทั้งหมด" : "น้ำหนักคะแนนที่ลง"}จะถูกขับออก{original && " การข้ามโหวตจึงนับเป็นการไว้ชีวิต"} ถ้าเสมอจะโหวตใหม่ 1 รอบ เลือกได้เฉพาะคนที่คะแนนเสมอกัน ถ้ายังเสมออีกหรือเสียงไม่ถึงครึ่งจะไม่มีใครถูกขับออก คนที่ถูกขับออกหรือถูกฆ่าจะไม่ถูกเปิดเผยบทบาทจนกว่าจะจบเกม ยกเว้นเจ้าชายที่รอดครั้งแรก</p>
      <p>
        {original && "เมื่อนายพรานตายจะมีเวลา 30 วินาทีเลือกยิงก่อนตัดสินผลแพ้ชนะ "}ตรวจผู้ชนะตามลำดับ ช่างฟอกหนังที่ถูก{original ? "ฆ่า" : "โหวตออก"} → คู่รักต่างฝ่ายสองคนสุดท้าย → ลัทธิที่ชวนทุกคนสำเร็จ → แวมไพร์อย่างน้อยครึ่งโต๊ะ → หมาป่าอย่างน้อยครึ่งโต๊ะ → ชาวบ้านเมื่อกำจัดฝ่ายล่ากับผู้นำลัทธิหมด
      </p>
      <h2>สมาคมลับ</h2>
      <p>{original ? "ห้ามทุกคนบอกใบ้หรือพูดถึงสมาคมลับ" : "สมาชิกสมาคมลับห้ามบอกใบ้หรือเปิดเผยตัว"} เมื่อ GM ระบุผู้ละเมิด สมาชิกที่เหลือจะลงมติลับในคืนถัดไป ต้องมีเสียงลงโทษเกินครึ่งของผู้มีสิทธิ์ ผู้ถูกลงโทษตายและแพ้ทันที</p>
          </div>
        )}
      </section>
      <div className="rulesFoot" inert={!!preview}>
        <button type="button" className="gold" onClick={() => setModal("")}>
          เข้าใจแล้ว
        </button>
      </div>
      {preview && (
        <div
          className="cardReview guidePreview"
          onKeyDown={(event) => {
            if (event.key === "Escape") setPreview(null);
          }}
        >
          <RoleCard role={preview} rules={rules} />
          <div className="reviewTools">
            <VoiceButton role={preview} />
            <button type="button" className="gold" ref={closeCard} onClick={() => setPreview(null)}>
              ปิดการ์ด
            </button>
          </div>
        </div>
      )}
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
  modal: "create" | "join";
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
  const account = useAccount();
  const signedOut = account && !account.me;
  const matchingSaved = liveRooms.find(
    (r) => r.code === code.trim().toUpperCase(),
  );
  return (
    <ModalDialog
      key={modal}
      className="modal scenicModal"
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
          if (signedOut) return;
          setFormError("");
          send({ type: modal, name, code: code.toUpperCase() });
        }}
      >
        <h1 id="roomModalTitle">
          {modal === "create" ? "สร้างห้อง" : "เข้าร่วมห้อง"}
        </h1>
        {account?.me && <FormProfile me={account.me} setName={setName} />}
      <ResumePrompt
        modal={modal}
        matchingSaved={matchingSaved}
        resumeRoom={resumeRoom}
        online={online}
      />
        <label htmlFor={nameId}>
          ชื่อของคุณ
          <input
            id={nameId}
            name="name"
            autoComplete="nickname"
            data-autofocus=""
            required
            value={name}
            maxLength={20}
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
        {signedOut ? (
          <FormSignIn modal={modal} name={name} code={code} microphones={account.microphones} />
        ) : (
          <button
            type="submit"
            disabled={!online || !name.trim()}
            className={modal === "join" && matchingSaved ? undefined : "gold"}
          >
            {modal === "create" ? "สร้างห้องเป็น Game Master" : "เข้าห้อง"}
          </button>
        )}
        {account?.me && (
          <FormAccount modal={modal} microphones={account.microphones} />
        )}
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
          <strong>คุณเคยเข้าห้องนี้แล้ว</strong>
          <small>
            {matchingSaved.name}
            {matchingSaved.gm ? " (GM)" : ""}{" "}
            {phases[matchingSaved.phase] ?? matchingSaved.phase}
            {matchingSaved.round ? ` รอบ ${matchingSaved.round}` : ""}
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
    [modal, setModal] = useState(invite ? "join" : (formBeforeSignIn()?.modal ?? "")),
    [name, setName] = useState(() => formBeforeSignIn()?.name ?? ""),
    [code, setCode] = useState(invite),
    [formError, setFormError] = useState(""),
    [sound, audio] = useState(false),
    [full, fullscreen] = useState(false),
    season = useSeason(),
    [online, status] = useState(false),
    [draft, write] = useState(""),
    [gmSeenVerdict, setGmSeenVerdict] = useState(0),
    [verdictCard, setVerdictCard] = useState<VerdictCard>(null),
    [flippedSeats, setFlippedSeats] = useState<Record<string, boolean>>({});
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
  // Signing out ends the saved sessions too, so the cards for returning to those rooms go away.
  useEffect(() => {
    const refresh = () => probeSavedRooms(setLiveRooms);
    addEventListener(SIGNED_OUT, refresh);
    return () => removeEventListener(SIGNED_OUT, refresh);
  }, [setLiveRooms]);
  useEffect(() => {
    forgetSignIn();
    const problem = takeLoginProblem();
    if (problem) toast(problem);
  }, [toast]);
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
  useEffect(() => {
    if (sound) return startAmbience(s?.phase ?? "lobby");
  }, [sound, s?.phase]);
  useReadyCue(s, room, countdown.muted);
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
        onToggleSound={() => audio(!sound && !!sharedAudio())}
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
