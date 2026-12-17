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
} from "lucide-react";
import "@fontsource/cinzel/latin-700.css";
import "@fontsource/noto-sans-thai/thai-400.css";
import "@fontsource/noto-sans-thai/thai-600.css";
import "./style.css";
import { roleCounts } from "../shared/roles";
import { PawPrint, Eye, Cross, House } from "lucide-react";
const roleIcons = { wolf: PawPrint, seer: Eye, doctor: Cross, villager: House };
import { useCountdown } from "./countdown";
import { Deal, RoleCard } from "./reveal";
import { Intro } from "./intro";
const role: Record<string, string> = {
  wolf: "หมาป่า",
  doctor: "หมอ",
  seer: "ผู้หยั่งรู้",
  villager: "ชาวบ้าน",
};
const phases: Record<string, string> = {
  lobby: "ห้องรอ",
  night: "กลางคืน",
  dawn: "รุ่งเช้า",
  day: "กลางวัน",
  vote: "ลงคะแนน",
  end: "จบเกม",
};
const next: Record<string, string> = {
  night: "ประกาศผล",
  dawn: "เริ่มพูดคุย",
  day: "เปิดโหวต",
  vote: "สรุปคะแนน",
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
  dead: boolean;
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
  left: number;
  paused: boolean;
  news: string;
  winner: string;
  info: string;
  targets: string[];
  canChat: boolean;
  chat: { name: string; text: string; secret: boolean }[];
  people: Person[];
};
type MediaLike = {
  readonly streams: Map<string, MediaStream>;
  sync(self: string, peers: string[], allowed: boolean): void;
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
  let inner: MediaLike | null = null;
  let loading: Promise<MediaLike> | null = null;
  let lastSync: [string, string[], boolean] | null = null;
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
    sync(self, peers, allowed) {
      if (closed) return;
      lastSync = [self, peers, allowed];
      if (inner) inner.sync(self, peers, allowed);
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
function Scene({ fire = false }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let stop: (() => void) | undefined,
      active = true;
    import("./scene").then((s) => {
      if (active) stop = s.mount(ref.current!, fire);
    });
    return () => {
      active = false;
      stop?.();
    };
  }, [fire]);
  return <div ref={ref} className={fire ? "fire" : "sky"} aria-hidden />;
}
function Feed({ p, self }: { p: Person; self: boolean }) {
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
  const show =
    p.allowed &&
    (self || p.camera) &&
    stream
      ?.getVideoTracks()
      .some((t) => t.enabled && !t.muted && t.readyState === "live");
  return (
    <>
      <video
        ref={ref}
        autoPlay
        playsInline
        muted={self || !p.allowed}
        width={320}
        height={240}
        aria-hidden="true"
        style={{ opacity: show ? 1 : 0 }}
      />
      {!show && (p.dead ? <Skull aria-hidden="true" /> : <UserRound aria-hidden="true" />)}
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
  return (
    <ModalDialog
      className="choice"
      labelledBy="choiceTitle"
      describedBy="choiceName"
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
        <h1 id="choiceTitle">{title}</h1>
        <strong id="choiceName">{name}</strong>
        <div className="choiceActions">
          <button type="button" autoFocus onClick={cancel}>
            ยกเลิก
          </button>
          <button type="button" className="gold" onClick={confirmChoice}>
            <Check aria-hidden="true" />
            ยืนยัน
          </button>
        </div>
      </section>
    </ModalDialog>
  );
}
function App() {
  const [choice, setChoice] = useState("");

  const [s, state] = useState<State>(),
    [modal, setModal] = useState(invite ? "join" : ""),
    [name, setName] = useState(""),
    [code, setCode] = useState(invite),
    [notice, note] = useState(""),
    [liveNotice, setLiveNotice] = useState(""),
    [formError, setFormError] = useState(""),
    [sound, audio] = useState(false),
    [full, fullscreen] = useState(false),
    [online, status] = useState(false),
    [av, setAv] = useState("connecting"),
    [draft, write] = useState(""),
    [, refresh] = useState(0);
  useEffect(() => setChoice(""), [s?.rev, s?.id, online, s?.paused]);
  useEffect(() => setFormError(""), [modal, name, code]);
  const modalRef = useRef(modal);
  modalRef.current = modal;
  const nameId = useId(),
    codeId = useId(),
    formErrorId = useId();
  const timer = useRef(0),
    liveTimer = useRef(0),
    toastRef = useRef<HTMLDivElement>(null),
    lastFocusRef = useRef<HTMLElement | null>(null),
    log = useRef<HTMLDivElement>(null);
  function dismissToast(manual = false) {
    clearTimeout(timer.current);
    const el = toastRef.current as
      | (HTMLDivElement & { hidePopover?: () => void })
      | null;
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
      (document as unknown as { ariaNotify: (text: string) => void }).ariaNotify(
        msg,
      );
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
      ? `ห้อง ${s.code} · ${phases[s.phase] ?? s.phase} | Werewolf · คืนหมอก ณ ลานสน`
      : "Werewolf · คืนหมอก ณ ลานสน";
  }, [s?.code, s?.phase]);
  useEffect(() => {
    document.onfullscreenchange = () =>
      fullscreen(!!document.fullscreenElement);
    function connect() {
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
        status(true);
        const saved = sessionStorage.session;
        if (saved) {
          const old = JSON.parse(saved);
          if (!invite || invite === old.code) send({ type: "resume", ...old });
        }
      };
      socket.onmessage = (e) => {
        const m = JSON.parse(e.data);
        if (m.type === "error") {
          if (sessionStorage.session && m.error !== "ทำรายการไม่ได้") {
            sessionStorage.removeItem("session");
            state(undefined);
          }
          if (modalRef.current === "create" || modalRef.current === "join") {
            setFormError(m.error);
          } else {
            toast(m.error);
          }
          return;
        }
        if (m.type === "tick") {
          state((old) => (old ? { ...old, left: m.left } : old));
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
        sessionStorage.session = JSON.stringify({
          code: m.code,
          token: m.token,
        });
        const me = m.people.find((p: Person) => p.id === m.id);
        media.sync(
          m.id,
          m.people
            .filter((p: Person) => p.id !== m.id && p.online && !p.bot)
            .map((p: Person) => p.id),
          me.allowed,
        );
        if (!requested) {
          requested = true;
          send({ type: "mediaTicket" });
        }
        if (m.phase === "intro") setModal("");
        state(m);
        setModal((v) =>
          v === "rules" || (v === "role" && m.phase !== "lobby") ? v : "",
        );
      };
      socket.onclose = (e) => {
        status(false);
        media.close();
        if (e.code === 4001) {
          sessionStorage.removeItem("session");
          state(undefined);
          history.replaceState(null, "", gameRoot);
          location.reload();
          return;
        }
        setTimeout(connect, 1500);
      };
    }
    connect();
  }, []);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [s?.chat.length]);
  useEffect(() => write(""), [s?.phase]);
  const me = s?.people.find((a) => a.id === s.id),
    players = s?.people.slice(1) ?? [],
    gm = s?.people[0],
    lobby = s?.phase === "lobby",
    end = s?.phase === "end";
  const countdown = useCountdown(
    s?.left ?? 0,
    s?.rev ?? 0,
    !!s && online && !s.paused,
    s?.phase ?? "",
    s?.winner ?? "",
  );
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
    s?.people.find((a) => a.id === id)?.name || "งดออกเสียง";
  return (
    <>
      <div className="tools">
        <button
          type="button"
          title={sound ? "ปิดเสียงบรรยากาศ" : "เปิดเสียงบรรยากาศ"}
          aria-label={sound ? "ปิดเสียงบรรยากาศ" : "เปิดเสียงบรรยากาศ"}
          onClick={() => audio(ambient())}
        >
          {sound ? <Volume2 aria-hidden="true" /> : <VolumeX aria-hidden="true" />}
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
            {full ? <Minimize aria-hidden="true" /> : <Maximize aria-hidden="true" />}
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
            <div className="subtitle">คืนหมอก ณ ลานสน</div>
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
                  prompt("ลิงก์เชิญ", link);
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
          </header>
          <div className="layout">
            <div className="board">
              <div className="phase">
                {s.phase === "night" || lobby ? (
                  <Moon aria-hidden="true" />
                ) : (
                  <Sun aria-hidden="true" />
                )}
                {phases[s.phase]}{" "}
                {lobby ? players.length + "/8" : end ? "" : "· รอบ " + s.round}
                {!!s.left && (
                  <span className={"clock " + countdown.level}>
                    <Timer aria-hidden="true" />
                    {s.paused
                      ? "พักเกม"
                      : Math.floor(s.left / 60) +
                        ":" +
                        String(s.left % 60).padStart(2, "0")}
                  </span>
                )}
                {countdown.button}
              </div>
              <div className="roleRoster">
                <span>{lobby ? "บทในเกม" : "บทที่แจกตอนเริ่มเกม"}</span>
                {Object.entries(roleCounts).map(([key, count]) => {
                  const Icon = roleIcons[key as keyof typeof roleIcons];
                  return (
                    <span key={key}>
                      <Icon aria-hidden="true" />
                      {role[key]} <b>×{count}</b>
                    </span>
                  );
                })}
              </div>
              <div className="circle">
                {countdown.overlay}
                <Scene fire />
                {Array.from({ length: 8 }, (_, i) => {
                  const a = players[i],
                    target = a && s.targets.includes(a.id);
                  return (
                    <div
                      key={a?.id || i}
                      className={
                        "seat pos" +
                        i +
                        (a?.id === s.id ? " self" : "") +
                        (target ? " target" : "") +
                        (a?.dead ? " dead" : "")
                      }
                    >
                      {a ? (
                        <>
                          <button
                            type="button"
                            disabled={!target || s.paused}
                            onClick={() => {
                              setChoice(a.id);
                            }}
                          >
                            <Feed p={a} self={a.id === s.id} />
                            <span>
                              {a.name}
                              {a.id === s.id ? " (คุณ)" : ""}
                            </span>
                          </button>
                          <small>
                            {!a.online
                              ? "ออฟไลน์"
                              : lobby
                                ? a.ready
                                  ? "✓ พร้อม"
                                  : "ยังไม่พร้อม"
                                : a.dead
                                  ? "เสียชีวิต"
                                  : a.role
                                    ? role[a.role]
                                    : ""}
                            {a.choice ? " → " + playerName(a.choice) : ""}
                          </small>
                          {s.gm && !a.bot && (
                            <button
                              type="button"
                              className="mini"
                              title={a.mute ? "คืนสิทธิ์สื่อ" : "ระงับสื่อ"}
                              aria-label={`${a.mute ? "คืนสิทธิ์สื่อ" : "ระงับสื่อ"} ${a.name}`}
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
              <div className="controls">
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
                <button
                  type="button"
                  title="ออกจากห้อง"
                  aria-label="ออกจากห้อง"
                  onClick={() => {
                    if (confirm(s.gm ? "ปิดห้องสำหรับทุกคน?" : "ออกจากห้อง?"))
                      act("leave");
                  }}
                >
                  <LogOut aria-hidden="true" />
                </button>
              </div>
            </div>
            <aside>
              <div className="host">
                <div>
                  <Feed p={gm!} self={s.gm} />
                </div>
                <section>
                  <small>
                    <Crown aria-hidden="true" /> GAME MASTER
                  </small>
                  {gm?.name}
                  {s.gm ? " (คุณ)" : gm?.online ? "" : " · ออฟไลน์"}
                </section>
              </div>
              {!online && <p role="status">กำลังเชื่อมต่อใหม่…</p>}
              {s.news && <p aria-live="polite">{s.news}</p>}
              {end && (
                <p className="winner" role="status">
                  {s.winner === "wolves" ? "หมาป่า" : "ชาวบ้าน"}ชนะ
                </p>
              )}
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
                        className="gold"
                        disabled={
                          players.length !== 8 ||
                          players.some((a) => !a.ready || !a.online)
                        }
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
                          if (confirm("จบช่วงนี้และ" + next[s.phase] + "?"))
                            act("next");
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
                          ? "คืนสิทธิ์สื่อทุกคน"
                          : "ระงับสื่อทุกคน"}
                      </button>
                    </>
                  )}
                </div>
              ) : lobby ? (
                <button
                  type="button"
                  className="gold"
                  onClick={() => act("ready")}
                >
                  <Check aria-hidden="true" />
                  {me?.ready ? "ยกเลิกพร้อม" : "พร้อมเล่น"}
                </button>
              ) : (
                <section>
                  {me?.role && (
                    <button type="button" onClick={() => setModal("role")}>
                      ดูการ์ด · {role[me.role]}
                    </button>
                  )}
                  {s.info}
                  {me?.dead ? (
                    "คุณเสียชีวิตแล้ว"
                  ) : s.targets.length > 0 ? (
                    <p>
                      {s.phase === "vote"
                        ? "โหวตออก"
                        : me?.role === "wolf"
                          ? "เลือกเหยื่อ"
                          : me?.role === "doctor"
                            ? "เลือกคนช่วย"
                            : "เลือกคนตรวจ"}{" "}
                      · แตะที่นั่งเพื่อเลือก
                    </p>
                  ) : null}
                  {s.targets.includes("abstain") && (
                    <button type="button" onClick={() => setChoice("abstain")}>
                      งดออกเสียง
                    </button>
                  )}
                </section>
              )}
              <h2 className="chatHeading">
                <Radio aria-hidden="true" />
                {s.phase === "night" && (s.gm || me?.role === "wolf")
                  ? "แชตทีมหมาป่า"
                  : "แชตหมู่บ้าน"}
              </h2>
              <div
                className="log"
                ref={log}
                role="log"
                aria-live="polite"
                aria-relevant="additions"
              >
                {s.chat.map((c, i) => (
                  <div key={i}>
                    <b>
                      {c.secret ? "[ลับ] " : ""}
                      {c.name}
                    </b>{" "}
                    {c.text}
                  </div>
                ))}
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  send({ type: "chat", text: draft });
                  write("");
                }}
              >
                <input
                  disabled={!s.canChat}
                  aria-label={
                    s.phase === "night" && (s.gm || me?.role === "wolf")
                      ? "ข้อความแชตทีมหมาป่า"
                      : "ข้อความแชตหมู่บ้าน"
                  }
                  placeholder={s.canChat ? "พิมพ์ข้อความ…" : "ปิดการสนทนา"}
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
      {choice && s?.targets.includes(choice) && !s.paused && online && (
        <ChoiceModal
          title={
            choice === "abstain"
              ? "ยืนยันการงดออกเสียง?"
              : s.phase === "vote"
                ? "โหวตให้ผู้เล่นคนนี้ออก?"
                : me?.role === "wolf"
                  ? "เลือกผู้เล่นคนนี้เป็นเหยื่อ?"
                  : me?.role === "doctor"
                    ? "ปกป้องผู้เล่นคนนี้?"
                    : "ตรวจสอบผู้เล่นคนนี้?"
          }
          name={choice === "abstain" ? "งดออกเสียง" : playerName(choice)}
          cancel={() => setChoice("")}
          confirmChoice={() => {
            act("choose", choice);
            setChoice("");
          }}
        />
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
              autoFocus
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
          <p>
            ผู้คุมเกมสร้างห้อง ส่งลิงก์ให้ผู้เล่น 8 คน หรือเติมบอต แล้วเริ่มเมื่อทุกคนพร้อม
          </p>
          <h2>กลางคืน</h2>
          <p>
            หมาป่า 2 คนปรึกษากันในแชตลับเพื่อเลือกเหยื่อ หมอช่วยได้ 1 คน ผู้หยั่งรู้ตรวจได้
            1 คน ส่วนชาวบ้าน 4 คนรอรุ่งเช้า
          </p>
          <h2>กลางวัน</h2>
          <p>
            คุยกันเพื่อหาหมาป่า แล้วแตะที่นั่งเพื่อลงคะแนน หากคะแนนเสมอจะโหวตซ้ำหนึ่งครั้ง
          </p>
          <p>
            ชาวบ้านชนะเมื่อกำจัดหมาป่าหมด
            หมาป่าชนะเมื่อเหลือจำนวนเท่ากับหรือมากกว่าฝ่ายชาวบ้าน
          </p>
          <button
            type="button"
            className="gold"
            autoFocus
            onClick={() => setModal("")}
          >
            เข้าใจแล้ว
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
            <label htmlFor={nameId}>
              ชื่อ{modal === "create" ? "ผู้คุมเกม" : "ผู้เล่น"}
              <input
                id={nameId}
                name="name"
                autoComplete="nickname"
                autoFocus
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
