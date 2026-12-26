/** What the GM should do with the Discord voice channel in this phase. Muting always means deafening too. `muted` names who stays muted while the others talk. */
export function voiceCue(phase: string, muted: string[]): { title: string; hint?: string } {
  switch (phase) {
    // Open from the morning on: a muted player hears nothing, and the GM is about to say who died.
    case "dawn":
    case "hunt":
    case "day":
    case "vote":
      return muted.length
        ? { title: "เปิดไมค์คนอื่น · ปิดไมค์: " + muted.join(", "), hint: "ปิดเฉพาะรายชื่อนี้ แล้วเปิดให้คนอื่น" }
        : { title: "เปิดไมค์ทุกคน" };
    case "night":
      return { title: "ปิดไมค์ทุกคน", hint: "ผู้เล่นไม่ได้ยินเสียง จึงดูคิวบนหน้าจอ หมาป่าคุยกันในแชตลับ อย่าเปิดทีละคน เพราะ Discord แสดงให้ทุกคนเห็น" };
    case "end":
      return { title: "เปิดไมค์ทุกคน", hint: "ถ้าตั้งบอตไว้ เกมเปิดให้เองตอนจบ ใครยังถูกปิดอยู่ให้เปิดก่อนแยกย้าย เพราะ Discord ไม่ปลดให้เอง" };
    case "lobby":
      return { title: "ทุกคนคุยกันได้", hint: "ตอนกลางคืนปิดไมค์ทุกคน ตอนกลางวันปิดเฉพาะคนที่ตายแล้ว คนที่ถูกปิดจะไม่ได้ยินเสียงด้วย" };
    default:
      return { title: "ปิดไมค์ทุกคน" };
  }
}

export type MicError = "notInVoice" | "notInServer" | "botRefused" | "busy" | "failed";
export const micErrors: Record<MicError, string> = {
  notInVoice: "ยังไม่อยู่ในห้องเสียง",
  notInServer: "ไม่ได้อยู่ใน Discord Server นี้",
  botRefused: "บอตไม่มีสิทธิ์ปิดไมค์และเสียง",
  busy: "Discord ให้รอ ลองอีกครั้ง",
  failed: "Discord ไม่ตอบ ลองอีกครั้ง",
};
/** One player's microphone as the GM sees it. `muted` is the last order Discord accepted, not a live reading. */
export type Mic = {
  id: string;
  /** Their Discord name. Absent until they connect it. */
  discord?: string;
  muted: boolean;
  busy: boolean;
  error?: MicError;
};

/**
 * What the GM's one button for the whole table does next: true mutes everyone, false opens everyone.
 * In the quiet phases it mutes until all are muted. While people talk it opens until nobody who may talk
 * is muted, then offers to mute them all for the night. `left` and `silent` are seat ids.
 */
export function mutesAll(phase: string, mics: Mic[], left: string[], silent: string[]): boolean {
  const departed = new Set(left);
  const silenced = new Set(silent);
  const reached = mics.filter((mic) => mic.discord && (mic.muted || (!mic.error && !departed.has(mic.id))));
  if (["intro", "deal", "night"].includes(phase)) return !reached.length || reached.some((mic) => !mic.muted);
  const talking = ["lobby", "end"].includes(phase) ? reached : reached.filter((mic) => !silenced.has(mic.id));
  return !talking.some((mic) => mic.muted);
}

/** After this answer to a mute the player may still be listening. Someone outside the voice channel is not. */
export const stillHears = (error?: MicError) => !!error && error !== "notInVoice" && error !== "notInServer";

/**
 * What the GM's button does while a role is awake: "open" lets only that role talk with the GM, "mute" ends it.
 * Undefined when there is nobody to open and nobody left to mute. `awake` and `left` are seat ids.
 */
export function talkStep(mics: Mic[], awake: Iterable<string>, left: string[]): "open" | "mute" | undefined {
  const departed = new Set(left);
  const speaking = awake instanceof Set ? awake : new Set(awake);
  const linked = mics.filter((mic) => mic.discord && !departed.has(mic.id));
  const role = linked.filter((mic) => speaking.has(mic.id));
  const loud = linked.some((mic) => !speaking.has(mic.id) && !mic.muted && (!mic.error || stillHears(mic.error)));
  if (role.length && (loud || role.some((mic) => mic.muted || mic.error))) return "open";
  return loud || role.length ? "mute" : undefined;
}
