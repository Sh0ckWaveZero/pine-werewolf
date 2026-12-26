import { LogOut } from "lucide-react";
import { useEffect, useState } from "react";
import { type Account, levelFor, XP_PER_LEVEL } from "../shared/levels";
import "./account.css";

const at = (path: string) => new URL("discord/" + path, new URL("./", location.href));

/** Who is signed in with Discord on this browser. Undefined until known, and when the server has no Discord app. */
export function useAccount() {
  const [account, setAccount] = useState<Account>();
  useEffect(() => {
    let current = true;
    fetch(at("me"))
      .then((r) => r.json() as Promise<Account>)
      .then((found) => current && setAccount(found))
      .catch(() => {});
    return () => {
      current = false;
    };
  }, []);
  async function signOut() {
    const response = await fetch(at("logout"), { method: "POST" }).catch(() => undefined);
    if (response?.ok) setAccount((now) => now && { ...now, me: undefined });
  }
  return { account: account?.login ? account : undefined, signOut };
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

/** Who is signed in, with the way to their next level. */
function MemberBar({ me, signOut }: { me: NonNullable<Account["me"]>; signOut: () => void }) {
  const progress = me.xp % XP_PER_LEVEL;
  return (
    <div className="memberBar">
      {me.image ? (
        <img src={me.image} alt="" width={44} height={44} referrerPolicy="no-referrer" />
      ) : (
        <span className="initial" aria-hidden="true">
          {[...me.name][0]}
        </span>
      )}
      <div>
        <strong>{me.name}</strong>
        <progress value={progress} max={XP_PER_LEVEL} aria-label={`${progress} จาก ${XP_PER_LEVEL} XP`} />
        <small>
          เลเวล {levelFor(me.xp)} ชนะ {me.wins} จาก {me.games} เกม
        </small>
      </div>
      <button type="button" aria-label="ออกจากระบบ Discord" title="ออกจากระบบ Discord" onClick={signOut}>
        <LogOut aria-hidden="true" />
      </button>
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

/** Under the button of those forms: who is about to play. */
export function FormAccount({ modal, me, microphones, signOut }: {
  modal: Form["modal"];
  me: NonNullable<Account["me"]>;
  microphones?: boolean;
  signOut: () => void;
}) {
  const note = modal === "create" ? "รอบที่เป็น GM ไม่ได้ XP" : microphones && REACH;
  return (
    <section className="account" aria-label="บัญชีของคุณ">
      <MemberBar me={me} signOut={signOut} />
      {note && <p>{note}</p>}
    </section>
  );
}

/** The form left open to sign in with Discord, to open again on the way back. */
export function formBeforeSignIn(): Form | undefined {
  return JSON.parse(sessionStorage.getItem(FORM) ?? "null") ?? undefined;
}
export const forgetSignIn = () => sessionStorage.removeItem(FORM);

/** In the lobby: why a signed-in player's seat has no level. An account holds one seat at a time. */
export function SeatElsewhere() {
  const { account } = useAccount();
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
