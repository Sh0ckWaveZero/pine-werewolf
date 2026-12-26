import { ChevronRight, LogOut, X } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { type Account, levelFor, matchXP, XP_PER_LEVEL } from "../shared/levels";
import { ModalDialog } from "./modal-dialog";
import "./account.css";

const at = (path: string) => new URL("discord/" + path, new URL("./", location.href));

/** Every part of the page that shows the account hears of a sign-out. */
export const SIGNED_OUT = "werewolf:signed-out";
/** The last answer, so a dialog or a return to the start page shows the profile at once. */
let known: Account | undefined;

const listeners = new Set<() => void>();
let loading: AbortController | undefined;

function publishAccount(account?: Account) {
  known = account;
  for (const notify of listeners) notify();
}

async function refreshAccount() {
  if (loading) return;
  const request = new AbortController();
  loading = request;
  try {
    const response = await fetch(at("me"), { signal: request.signal });
    if (!response.ok) return;
    const account: Account = await response.json();
    if (!request.signal.aborted) publishAccount(account);
  } catch {
    // Keep the last profile on a transient network failure.
  } finally {
    if (loading === request) loading = undefined;
  }
}

function stopRefresh() {
  loading?.abort();
  loading = undefined;
}

function subscribeAccount(notify: () => void) {
  listeners.add(notify);
  void refreshAccount();
  return () => {
    listeners.delete(notify);
    if (!listeners.size) stopRefresh();
  };
}

function accountSnapshot() {
  return known?.login ? known : undefined;
}

export function useAccount() {
  return useSyncExternalStore(subscribeAccount, accountSnapshot);
}

function loginUrl(room?: string) {
  const url = at("login");
  if (room) url.searchParams.set("room", room);
  return url.href;
}

/** The same button as Coup's. */
function SignIn({ room, onLeave }: { room?: string; onLeave?: () => void }) {
  return (
    <a className="discordButton" href={loginUrl(room)} onClick={onLeave}>
      <svg viewBox="0 0 127.14 96.36" width="24" height="18" fill="currentColor" aria-hidden="true">
        <path d="M107.7,8.07A105.15,105.15,0,0,0,81.47,0a72.06,72.06,0,0,0-3.36,6.83A97.68,97.68,0,0,0,49,6.83,72.37,72.37,0,0,0,45.64,0,105.89,105.89,0,0,0,19.39,8.09C2.79,32.65-1.71,56.6.54,80.21h0A105.73,105.73,0,0,0,32.71,96.36,77.7,77.7,0,0,0,39.6,85.25a68.42,68.42,0,0,1-10.85-5.18c.91-.66,1.8-1.34,2.66-2a75.57,75.57,0,0,0,64.32,0c.87.71,1.76,1.39,2.66,2a68.68,68.68,0,0,1-10.87,5.19,77,77,0,0,0,6.89,11.1A105.25,105.25,0,0,0,126.6,80.22h0C129.24,52.84,122.09,29.11,107.7,8.07ZM42.45,65.69C36.18,65.69,31,60,31,53s5-12.74,11.43-12.74S54,46,53.89,53,48.84,65.69,42.45,65.69Zm42.24,0C78.41,65.69,73.25,60,73.25,53s5-12.74,11.44-12.74S96.23,46,96.12,53,91.08,65.69,84.69,65.69Z" />
      </svg>
      เข้าสู่ระบบด้วย Discord
    </a>
  );
}

type Me = NonNullable<Account["me"]>;

/** The Discord picture, or the first letter when there is none or it no longer loads. */
function Avatar({ me }: { me: Me }) {
  const [broken, setBroken] = useState(false);
  return me.image && !broken ? (
    <img className="avatar" src={me.image} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} />
  ) : (
    <span className="avatar" aria-hidden="true">
      {[...me.name][0]}
    </span>
  );
}

function SignOut() {
  const [state, setState] = useState<"" | "busy" | "failed">("");
  async function signOut() {
    if (state === "busy") return;
    setState("busy");
    const response = await fetch(at("logout"), { method: "POST" }).catch(() => undefined);
    if (!response?.ok) return setState("failed");
    stopRefresh();
    publishAccount(known && { ...known, me: undefined });
    dispatchEvent(new Event(SIGNED_OUT));
  }
  return (
    <>
      <button type="button" className="signOut" disabled={state === "busy"} onClick={signOut}>
        <LogOut aria-hidden="true" />
        ออกจากระบบ
      </button>
      {state === "failed" && (
        <p className="formError" role="alert">
          ออกจากระบบไม่สำเร็จ ลองอีกครั้ง
        </p>
      )}
    </>
  );
}

/** The way to the next level. */
function LevelBar({ xp }: { xp: number }) {
  const progress = xp % XP_PER_LEVEL;
  return (
    <span className="levelBar">
      <progress value={progress} max={XP_PER_LEVEL} aria-label={`XP ในเลเวล ${levelFor(xp)}`} />
      <small>
        <span>
          {progress}/{XP_PER_LEVEL} XP
        </span>
        <span>
          อีก {XP_PER_LEVEL - progress} XP ถึงเลเวล {levelFor(xp) + 1}
        </span>
      </small>
    </span>
  );
}

/** Who is playing and how far they have come. */
function ProfileCard({ me }: { me: Me }) {
  return (
    <>
      <Avatar me={me} />
      <span>
        <strong>{me.name}</strong>
        <b>เลเวล {levelFor(me.xp)}</b>
        <LevelBar xp={me.xp} />
      </span>
    </>
  );
}

/** On the start page, for who has signed in: their card, which opens the whole profile. */
export function Profile({ playing }: { playing: boolean }) {
  const me = useAccount()?.me;
  const [open, setOpen] = useState(false);
  if (!me) return null;
  return (
    <>
      <button type="button" className="profileCard" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <ProfileCard me={me} />
        <ChevronRight aria-hidden="true" />
      </button>
      {open && (
        <ModalDialog className="modal profileModal" labelledBy="profileName" onClose={() => setOpen(false)}>
          <button type="button" className="close" title="ปิด" aria-label="ปิด" data-autofocus="" onClick={() => setOpen(false)}>
            <X aria-hidden="true" />
          </button>
          <Avatar me={me} />
          <h1 id="profileName">{me.name}</h1>
          <b className="level">เลเวล {levelFor(me.xp)}</b>
          <LevelBar xp={me.xp} />
          <dl>
            <div>
              <dt>เล่นจบ</dt>
              <dd>{me.games}</dd>
            </div>
            <div>
              <dt>ชนะ</dt>
              <dd>{me.wins}</dd>
            </div>
            <div>
              <dt>อัตราชนะ</dt>
              <dd>{me.games ? Math.round((me.wins / me.games) * 100) + "%" : "–"}</dd>
            </div>
          </dl>
          <p>
            เล่นจบเกมได้ {matchXP(false)}&nbsp;XP ชนะได้ {matchXP(true)}&nbsp;XP รอบที่เป็น GM ไม่ได้&nbsp;XP
          </p>
          <SignOut />
          {playing && <p>ถ้าออกจากระบบ คุณจะออกจากห้องที่ค้างอยู่ด้วย เข้าสู่ระบบบัญชีเดิมแล้วใส่รหัสห้องเพื่อกลับที่นั่งเดิม</p>}
        </ModalDialog>
      )}
    </>
  );
}

/** On the end screen: what this game was worth. */
export function EarnedXP({ gained, total }: { gained: number; total: number }) {
  const level = levelFor(total);
  return (
    <div className="earnedXP">
      <b>+{gained} XP</b>
      {level > levelFor(total - gained) && <b className="levelUp">ขึ้นเลเวล {level}</b>}
      <LevelBar xp={total} />
    </div>
  );
}

type Form = { modal: "create" | "join"; name: string };
const FORM = "werewolfSignIn";
const REACH = "GM ปิดหรือเปิดไมค์และเสียงที่คุณได้ยินใน Discord ได้";

/** In the forms that open or enter a room, in place of their button until the player has signed in. */
export function FormSignIn({ modal, name, code, microphones }: Form & { code: string; microphones?: boolean }) {
  return (
    <section className="account" aria-label="บัญชีของคุณ">
      <SignIn
        room={modal === "join" ? code : undefined}
        onLeave={() => sessionStorage.setItem(FORM, JSON.stringify({ modal, name } satisfies Form))}
      />
      <p>
        {modal === "create"
          ? "ต้องเข้าสู่ระบบก่อนสร้างห้อง"
          : "ต้องเข้าสู่ระบบก่อนเข้าห้อง" + (microphones ? " " + REACH : "")}
      </p>
    </section>
  );
}

/** At the top of those forms: who is about to play. Their Discord name fills an empty name field. */
export function FormProfile({ me, setName }: { me: Me; setName: (fill: (name: string) => string) => void }) {
  useEffect(() => setName((name) => name || [...me.name].slice(0, 20).join("")), [me.name, setName]);
  return (
    <section className="profileCard" aria-label="บัญชีของคุณ">
      <ProfileCard me={me} />
    </section>
  );
}

/** Under their button: what playing with this account means, and the way out of it. */
export function FormAccount({ modal, microphones }: { modal: Form["modal"]; microphones?: boolean }) {
  const note = modal === "create" ? "รอบที่เป็น GM ไม่ได้ XP" : microphones && REACH;
  return (
    <div className="account">
      {note && <p>{note}</p>}
      <SignOut />
    </div>
  );
}

/** The form left open to sign in with Discord, to open again on the way back. */
export function formBeforeSignIn(): Form | undefined {
  return JSON.parse(sessionStorage.getItem(FORM) ?? "null") ?? undefined;
}
export const forgetSignIn = () => sessionStorage.removeItem(FORM);

/** In the lobby: why a signed-in player's seat has no level. An account holds one seat at a time. */
export function SeatElsewhere() {
  const account = useAccount();
  return account?.me ? <span>บัญชี {account.me.name} ใช้กับที่นั่งอื่นอยู่ ที่นั่งนี้จึงยังไม่เชื่อม</span> : null;
}

/** What went wrong on the way back from Discord, once: the address forgets it. */
export function takeLoginProblem() {
  const url = new URL(location.href);
  const problem = url.searchParams.get("discord");
  if (!problem) return undefined;
  const denied = url.searchParams.get("error") === "access_denied";
  for (const key of ["discord", "error", "error_description"]) url.searchParams.delete(key);
  history.replaceState(null, "", url);
  return denied ? "ยังไม่ได้เชื่อม Discord" : "เชื่อม Discord ไม่สำเร็จ ลองอีกครั้ง";
}
