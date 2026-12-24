export type PhaseGuideInput = {
  phase: string;
  gm: boolean;
  dead: boolean;
  role?: string;
  ready: boolean;
  paused: boolean;
  choiceName: string;
  playerCount: number;
  /** Seats in the room, the GM not included. */
  seats: number;
  /** The tied players, while a second ballot is open. */
  runoffNames?: string[];
};

export type PhaseGuide = {
  tone: "act" | "wait" | "talk" | "done" | "off";
  title: string;
  hint: string;
};

const nightAct: Record<string, { title: string; hint: string }> = {
  wolf: {
    title: "หมาป่า · เลือกเหยื่อ",
    hint: "แตะที่นั่งเพื่อเลือก คุยกับพวกด้วยแชตลับหรือเปิดไมค์ได้ (ได้ยินแค่หมาป่าและ GM) ถ้าคะแนนเสมอกันจะไม่มีใครตาย",
  },
  seer: {
    title: "ผู้หยั่งรู้ · เลือกคนที่จะตรวจ",
    hint: "แตะที่นั่งเพื่อดูว่าคนนั้นเป็นหมาป่าหรือไม่ ผลจะแจ้งตอนรุ่งเช้า",
  },
  doctor: {
    title: "หมอ · เลือกคนที่จะปกป้อง",
    hint: "แตะที่นั่งเพื่อปกป้อง เลือกตัวเองไม่ได้ และห้ามเลือกคนเดิมสองคืนติดกัน",
  },
};

/** What this person should be doing right now, as one headline and one hint. */
export function phaseGuide(i: PhaseGuideInput): PhaseGuide {
  if (i.paused) {
    return { tone: "wait", title: "พักเกม", hint: "รอ GM กดเล่นต่อ" };
  }
  if (i.phase === "lobby") {
    if (i.gm) {
      const full = i.playerCount === i.seats;
      return {
        tone: full ? "act" : "wait",
        title: full ? `ครบ ${i.seats} คนแล้ว` : "รอผู้เล่นเข้าห้อง",
        hint: full
          ? "ตรวจว่าทุกคนพร้อม แล้วกดเริ่มเกม"
          : `ตอนนี้ ${i.playerCount}/${i.seats} คน เติมบอตหรือลดจำนวนที่นั่งได้`,
      };
    }
    return i.ready
      ? { tone: "wait", title: "พร้อมแล้ว", hint: "รอ GM เริ่มเกม" }
      : { tone: "act", title: "กดพร้อมเล่น", hint: "เมื่อพร้อมแล้วกดปุ่มพร้อมเล่น" };
  }
  if (i.phase === "end") {
    return { tone: "done", title: "จบเกม", hint: "ดูบทบาทของทุกคนบนที่นั่ง" };
  }
  if (i.dead && !i.gm) {
    return {
      tone: "off",
      title: "คุณตกรอบแล้ว",
      hint: "ดูเกมต่อได้ แต่คุย พิมพ์แชต และโหวตไม่ได้",
    };
  }
  switch (i.phase) {
    case "night": {
      if (i.gm) {
        return {
          tone: "wait",
          title: "กลางคืน · ผู้เล่นกำลังใช้ความสามารถ",
          hint: "เมื่อพร้อมกดประกาศผล",
        };
      }
      const act = i.role ? nightAct[i.role] : undefined;
      if (!act) {
        return {
          tone: "wait",
          title: "กลางคืน · หลับตา",
          hint: "ชาวบ้านไม่มีหน้าที่ในคืนนี้ รอฟ้าสาง",
        };
      }
      return i.choiceName
        ? {
            tone: "done",
            title: `เลือก ${i.choiceName} แล้ว`,
            hint: "แตะที่นั่งอื่นเพื่อเปลี่ยนใจ หรือกดยืนยัน ถ้าทุกคนยืนยันแล้วจะข้ามเวลาที่เหลือ",
          }
        : { tone: "act", ...act };
    }
    case "dawn":
      return {
        tone: "talk",
        title: "รุ่งเช้า · ดูผลของคืนที่ผ่านมา",
        hint: i.gm ? "เมื่อพร้อมกดเริ่มพูดคุย" : "รอ GM เริ่มช่วงพูดคุย",
      };
    case "day":
      return {
        tone: "talk",
        title: "กลางวัน · พูดคุยหาหมาป่า",
        hint: i.gm
          ? "ให้ผู้เล่นคุยกัน เมื่อพร้อมกดเปิดโหวต"
          : "พูดคุยผ่านแชตหรือกล้อง แล้วเตรียมโหวตคัดออก",
      };
    case "vote":
      if (i.runoffNames && (i.gm || !i.choiceName)) {
        const names = i.runoffNames.join(", ");
        return i.gm
          ? {
              tone: "wait",
              title: "คะแนนเสมอ · โหวตใหม่อีกรอบ",
              hint: `ผู้เล่นกำลังเลือกระหว่าง ${names} เมื่อพร้อมกดเปิดผลโหวต`,
            }
          : {
              tone: "act",
              title: "คะแนนเสมอ · โหวตใหม่อีกรอบ",
              hint: `เลือกได้เฉพาะ ${names} หรือข้ามโหวต ถ้ายังไม่มีใครได้เกินครึ่ง จะไม่มีใครถูกขับออก`,
            };
      }
      if (i.gm) {
        return {
          tone: "wait",
          title: "ลงคะแนน · ผู้เล่นกำลังโหวต",
          hint: "เมื่อพร้อมกดเปิดผลโหวต",
        };
      }
      return i.choiceName
        ? {
            tone: "done",
            title: `โหวต ${i.choiceName} แล้ว`,
            hint: "เปลี่ยนใจได้จนกว่าจะกดยืนยัน ถ้าทุกคนยืนยันแล้วจะสรุปผลทันที",
          }
        : {
            tone: "act",
            title: "ลงคะแนน · เลือกคนที่จะคัดออก",
            hint: "แตะที่นั่งเพื่อโหวต หรือกดข้ามโหวต",
          };
  }
  return { tone: "wait", title: "", hint: "" };
}
