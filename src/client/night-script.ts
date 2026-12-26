import { roleLabels, type Role } from "../shared/roles";

const wake: Partial<Record<Role, string>> = {
  cupid: "เลือกสองคนให้เป็นคู่รัก",
  doppel: "เลือกคนที่จะเลียนแบบ",
  mason: "ดูบนหน้าจอว่าใครเป็นพวกเดียวกับคุณ",
  minion: "ดูบนหน้าจอว่าใครเป็นหมาป่า",
  wolf: "ปรึกษากันในแชตลับ แล้วเลือกเหยื่อของคืนนี้",
  vampire: "เลือกคนที่จะกัดในคืนนี้",
  seer: "เลือกคนที่อยากตรวจ แล้วกดยืนยันเพื่อดูผล",
  mystic: "เลือกคนที่อยากดูบทจริง แล้วกดยืนยันเพื่อดูผล",
  apprentice: "ถ้าถึงเวลาของคุณแล้ว เลือกคนที่อยากตรวจ แล้วกดยืนยันเพื่อดูผล",
  doctor: "เลือกคนที่จะคุ้มกันในคืนนี้",
  spellcaster: "เลือกคนที่จะให้เงียบในวันพรุ่งนี้",
  hag: "เลือกคนที่ต้องออกจากหมู่บ้านในวันพรุ่งนี้",
  cult: "เลือกคนที่จะชวนเข้าลัทธิ",
  hunter: "เลือกคนที่จะเล็งไว้",
  witch: "คืนนี้จะใช้ยาไหม",
};

/** What the GM reads to wake one role: the last one closes their eyes first. Never says who, or whether anyone is left. */
export function wakeScript(calls: Role[], at: number, round: number): string {
  const role = calls[at], before = calls[at - 1];
  const meet = round === 1 && (role === "wolf" || role === "vampire") ? "ดูว่าใครเป็นพวกเดียวกัน " : "";
  return (
    (before ? `${roleLabels[before]}หลับตา` : "กลางคืนมาถึงแล้ว ทุกคนปิดไมค์และหลับตา") +
    `\n${roleLabels[role]}ลืมตา ${meet}${wake[role]}`
  );
}
