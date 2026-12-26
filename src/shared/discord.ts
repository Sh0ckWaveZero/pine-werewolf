/** What the GM should do with the Discord voice channel in this phase. `muted` names who may not talk while the others do. */
export function voiceCue(phase: string, muted: string[]): { title: string; hint?: string } {
  switch (phase) {
    case "day":
    case "vote":
      return muted.length
        ? { title: "เปิดไมค์คนอื่น · ปิดไมค์: " + muted.join(", "), hint: "กด Server Mute เฉพาะรายชื่อนี้" }
        : { title: "เปิดไมค์ทุกคน" };
    case "night":
      return { title: "ปิดไมค์ทุกคน", hint: "หมาป่าคุยกันในแชตลับ คุณพิมพ์ถึงหมาป่าในแชตนั้นได้" };
    case "end":
      return { title: "เปิดไมค์ทุกคน", hint: "ปลด Server Mute ให้ครบ เพราะ Discord ไม่ปลดให้เอง" };
    case "lobby":
      return { title: "ทุกคนคุยกันได้", hint: "ตอนกลางคืนให้ทุกคนปิดไมค์เอง แล้ว Server Mute เฉพาะคนที่ลืมหรือตายแล้ว" };
    default:
      return { title: "ปิดไมค์ทุกคน" };
  }
}
