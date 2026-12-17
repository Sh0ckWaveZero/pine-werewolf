import React, { useEffect, useState, useRef } from "react";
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
import { roleCounts } from "./roles";
import { PawPrint, Eye, Cross, House } from "lucide-react";
const roleIcons = { wolf: PawPrint, seer: Eye, doctor: Cross, villager: House };
import { useCountdown } from "./countdown";
import { Deal, RoleCard } from "./reveal";
import { Intro } from "./intro";
import { LiveMedia as Media } from "./live-media";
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
let ws: WebSocket, media: Media, ctx: AudioContext | undefined;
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
        style={{ opacity: show ? 1 : 0 }}
      />
      {!show && (p.dead ? <Skull /> : <UserRound />)}
    </>
  );
}
const gameRoot = new URL("./", location.href);
const invite = new URLSearchParams(location.search).get("room") || "";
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
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="choice"
      aria-labelledby="choiceTitle"
      aria-describedby="choiceName"
      onCancel={cancel}
      onClick={(e) => {
        if (e.target === e.currentTarget) cancel();
      }}
    >
      <section>
        <button className="close" aria-label="ปิด" onClick={cancel}>
          <X />
        </button>
        <div className="ornament">
          <i />
          <span>✦</span>
          <img src="./assets/wolf-moon.svg" alt="" />
          <span>✦</span>
          <i />
        </div>
        <h2 id="choiceTitle">{title}</h2>
        <strong id="choiceName">{name}</strong>
        <div className="choiceActions">
          <button onClick={cancel}>ยกเลิก</button>
          <button className="gold" onClick={confirmChoice}>
            <Check />
            ยืนยัน
          </button>
        </div>
      </section>
    </dialog>
  );
}
function App() {
  const [choice, setChoice] = useState("");

  const [s, state] = useState<State>(),
    [modal, setModal] = useState(invite ? "join" : ""),
    [name, setName] = useState(""),
    [code, setCode] = useState(invite),
    [notice, note] = useState(""),
    [sound, audio] = useState(false),
    [full, fullscreen] = useState(false),
    [online, status] = useState(false),
    [av, setAv] = useState("connecting"),
    [draft, write] = useState(""),
    [, refresh] = useState(0);
  useEffect(() => setChoice(""), [s?.rev, s?.id, online, s?.paused]);
  const timer = useRef(0),
    log = useRef<HTMLDivElement>(null);
  function toast(msg: string) {
    note(msg);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => note(""), 3500);
  }
  useEffect(() => {
    document.onfullscreenchange = () =>
      fullscreen(!!document.fullscreenElement);
    function connect() {
      const endpoint = new URL("ws", gameRoot);
      endpoint.protocol = location.protocol === "https:" ? "wss:" : "ws:";
      const socket = (ws = new WebSocket(endpoint));
      let requested = false;
      const current = (media = new Media(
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
          toast(m.error);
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
          title={sound ? "ปิดเสียงบรรยากาศ" : "เปิดเสียงบรรยากาศ"}
          onClick={() => audio(ambient())}
        >
          {sound ? <Volume2 /> : <VolumeX />}
        </button>
        {document.fullscreenEnabled && (
          <button
            title="เต็มหน้าจอ"
            onClick={() =>
              full
                ? document.exitFullscreen()
                : document.documentElement.requestFullscreen()
            }
          >
            {full ? <Minimize /> : <Maximize />}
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
              <img src="./assets/wolf-moon.svg" alt="" />
              <span>✦</span>
              <i />
            </div>
            <h1>Werewolf</h1>
            <div className="subtitle">คืนหมอก ณ ลานสน</div>
            <div className="actions">
              <button className="gold" onClick={() => setModal("create")}>
                <Plus />
                สร้างห้อง
              </button>
              <button onClick={() => setModal("join")}>
                <LogIn />
                เข้าร่วมห้อง
              </button>
              <button className="plain" onClick={() => setModal("rules")}>
                <BookOpen />
                วิธีเล่น
              </button>
            </div>
          </div>
          <footer>
            <span>
              <b className={online ? "on" : ""} />
              {online ? "เชื่อมต่อแล้ว" : "กำลังเชื่อมต่อ"}
            </span>
            <span>
              <Users />8 ผู้เล่น + 1 Game Master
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
              ห้อง {s.code} <Copy />
            </button>
            <button title="วิธีเล่น" onClick={() => setModal("rules")}>
              <BookOpen />
            </button>
          </header>
          <div className="layout">
            <div className="board">
              <div className="phase">
                {s.phase === "night" || lobby ? <Moon /> : <Sun />}
                {phases[s.phase]}{" "}
                {lobby ? players.length + "/8" : end ? "" : "· รอบ " + s.round}
                {!!s.left && (
                  <span className={"clock " + countdown.level}>
                    <Timer />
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
                      <Icon aria-hidden />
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
                              className="mini"
                              title={a.mute ? "คืนสิทธิ์สื่อ" : "ระงับสื่อ"}
                              onClick={() => act("mute", a.id, !a.mute)}
                            >
                              {a.mute ? <MicOff /> : <Mic />}
                            </button>
                          )}
                          {s.gm && lobby && (
                            <button
                              className="mini remove"
                              title="นำออก"
                              onClick={() => act("remove", a.id)}
                            >
                              <X />
                            </button>
                          )}
                        </>
                      ) : (
                        <div className="empty">
                          <UserRound />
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
                <button onClick={() => location.reload()}>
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
                    className={enabled(k) ? "active" : ""}
                    disabled={!me?.allowed || !online || av !== "ready"}
                    onClick={() => media.toggle(k)}
                  >
                    {k === "audio" ? (
                      enabled(k) ? (
                        <Mic />
                      ) : (
                        <MicOff />
                      )
                    ) : enabled(k) ? (
                      <Video />
                    ) : (
                      <VideoOff />
                    )}
                    {k === "audio" ? "ไมค์" : "กล้อง"}
                  </button>
                ))}
                <button
                  title="ออกจากห้อง"
                  onClick={() => {
                    if (confirm(s.gm ? "ปิดห้องสำหรับทุกคน?" : "ออกจากห้อง?"))
                      act("leave");
                  }}
                >
                  <LogOut />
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
                    <Crown /> GAME MASTER
                  </small>
                  {gm?.name}
                  {s.gm ? " (คุณ)" : gm?.online ? "" : " · ออฟไลน์"}
                </section>
              </div>
              {!online && <p>กำลังเชื่อมต่อใหม่…</p>}
              {s.news && <p>{s.news}</p>}
              {end && <h3>{s.winner === "wolves" ? "หมาป่า" : "ชาวบ้าน"}ชนะ</h3>}
              {s.gm ? (
                <div className="panel">
                  {lobby ? (
                    <>
                      {players.length < 8 && (
                        <button onClick={() => act("bots")}>
                          <Plus />
                          เติมบอตให้ครบ 8 คน
                        </button>
                      )}
                      <button
                        className="gold"
                        disabled={
                          players.length !== 8 ||
                          players.some((a) => !a.ready || !a.online)
                        }
                        onClick={() => act("start")}
                      >
                        <Play />
                        เริ่มเกม
                      </button>
                    </>
                  ) : end ? (
                    <button className="gold" onClick={() => act("reset")}>
                      กลับห้องรอ
                    </button>
                  ) : (
                    <>
                      <div>
                        <button onClick={() => act("pause")}>
                          {s.paused ? <Play /> : <Pause />}
                          {s.paused ? "เล่นต่อ" : "พักเกม"}
                        </button>
                        <button onClick={() => act("extend")}>+30 วิ</button>
                      </div>
                      <button
                        className="gold"
                        disabled={s.paused}
                        onClick={() => {
                          if (confirm("จบช่วงนี้และ" + next[s.phase] + "?"))
                            act("next");
                        }}
                      >
                        {next[s.phase]}
                        <ChevronRight />
                      </button>
                      <button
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
                <button className="gold" onClick={() => act("ready")}>
                  <Check />
                  {me?.ready ? "ยกเลิกพร้อม" : "พร้อมเล่น"}
                </button>
              ) : (
                <section>
                  {me?.role && (
                    <button onClick={() => setModal("role")}>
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
                    <button onClick={() => setChoice("abstain")}>
                      งดออกเสียง
                    </button>
                  )}
                </section>
              )}
              <h4>
                <Radio />
                {s.phase === "night" && (s.gm || me?.role === "wolf")
                  ? "แชตทีมหมาป่า"
                  : "แชตหมู่บ้าน"}
              </h4>
              <div className="log" ref={log}>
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
                  placeholder={s.canChat ? "พิมพ์ข้อความ…" : "ปิดการสนทนา"}
                  maxLength={250}
                  value={draft}
                  onChange={(e) => write(e.target.value)}
                />
                <button disabled={!s.canChat} title="ส่ง">
                  <Send />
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
        <div className="veil" onClick={() => setModal("")}>
          <div className="cardReview">
            <RoleCard role={me.role} />
            <button
              autoFocus
              onClick={() => setModal("")}
              onKeyDown={(e) => {
                if (e.key === "Escape") setModal("");
              }}
            >
              ปิดการ์ด
            </button>
          </div>
        </div>
      )}
      {modal && modal !== "role" && (
        <div className="veil" onClick={() => setModal("")}>
          <div role="dialog" onClick={(e) => e.stopPropagation()}>
            <button className="close" title="ปิด" onClick={() => setModal("")}>
              <X />
            </button>
            {modal === "rules" ? (
              <>
                <h2>วิธีเล่น</h2>
                <p>
                  ผู้คุมเกมสร้างห้อง ส่งลิงก์ให้ผู้เล่น 8 คน หรือเติมบอต แล้วเริ่มเมื่อทุกคนพร้อม
                </p>
                <h3>กลางคืน</h3>
                <p>
                  หมาป่า 2 คนปรึกษากันในแชตลับเพื่อเลือกเหยื่อ หมอช่วยได้ 1 คน ผู้หยั่งรู้ตรวจได้
                  1 คน ส่วนชาวบ้าน 4 คนรอรุ่งเช้า
                </p>
                <h3>กลางวัน</h3>
                <p>
                  คุยกันเพื่อหาหมาป่า แล้วแตะที่นั่งเพื่อลงคะแนน หากคะแนนเสมอจะโหวตซ้ำหนึ่งครั้ง
                </p>
                <p>
                  ชาวบ้านชนะเมื่อกำจัดหมาป่าหมด
                  หมาป่าชนะเมื่อเหลือจำนวนเท่ากับหรือมากกว่าฝ่ายชาวบ้าน
                </p>
                <button className="gold" onClick={() => setModal("")}>
                  เข้าใจแล้ว
                </button>
              </>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  send({ type: modal, name, code: code.toUpperCase() });
                }}
              >
                <h2>{modal === "create" ? "สร้างห้อง" : "เข้าร่วมห้อง"}</h2>
                <label>
                  ชื่อ{modal === "create" ? "ผู้คุมเกม" : "ผู้เล่น"}
                  <input
                    autoFocus
                    required
                    value={name}
                    maxLength={20}
                    placeholder="ชื่อของคุณ"
                    onChange={(e) => setName(e.target.value)}
                  />
                </label>
                {modal === "join" && (
                  <label>
                    รหัสห้อง
                    <input
                      required
                      maxLength={6}
                      minLength={6}
                      value={code}
                      onChange={(e) =>
                        setCode(e.target.value.trim().toUpperCase())
                      }
                    />
                  </label>
                )}
                <button disabled={!online || !name.trim()} className="gold">
                  {modal === "create" ? "สร้างห้องเป็น Game Master" : "เข้าห้อง"}
                  <ChevronRight />
                </button>
              </form>
            )}
          </div>
        </div>
      )}
      {notice && <div className="toast">{notice}</div>}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
