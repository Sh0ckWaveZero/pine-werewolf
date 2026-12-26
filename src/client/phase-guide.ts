export type PhaseGuideInput = {
  phase: string;
  gm: boolean;
  dead: boolean;
  role?: string;
  blockedVote?: boolean;
  /** The original rules are on. */
  original?: boolean;
  /** Set while the witch is awake. */
  stage?: "witch";
  /** The witch still has the healing potion and somebody to use it on. */
  hasPrey?: boolean;
  /** This player is the fallen hunter choosing a target. */
  shooting?: boolean;
  ready: boolean;
  paused: boolean;
  /** The phase waits for the GM: its clock ran out, or everyone has locked in. */
  due?: "time" | "locked";
  /** The GM's button that ends this phase. */
  nextLabel?: string;
  /** The GM can introduce the roles: it is the first day. */
  canTour?: boolean;
  /** The role the GM has woken, at night. */
  called?: string;
  /** This player's role is the one awake. */
  awake?: boolean;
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
  cupid: { title: "กามเทพ · จับคู่สองคน", hint: "เลือกสองที่นั่งต่อกัน แล้วจึงยืนยัน" },
  hag: { title: "แม่มดเฒ่า · เลือกคนออกจากห้อง", hint: "วันพรุ่งนี้จะโหวตและถูกโหวตไม่ได้" },
  doppel: { title: "ผู้เลียนแบบ · เลือกต้นแบบ", hint: "รับบทของคนนี้เมื่อเขาตาย" },
  vampire: { title: "แวมไพร์ · เลือกเหยื่อ", hint: "เหยื่อตายหลังจบการโหวต เลือกให้ตรงกันทั้งกลุ่ม" },
  cult: { title: "ผู้นำลัทธิ · ชวนสมาชิก", hint: "หมาป่าและแวมไพร์ปฏิเสธอัตโนมัติ" },
  cub: { title: "ลูกหมาป่า · เลือกเหยื่อ", hint: "ปรึกษาฝูงแล้วแตะเลือกเหยื่อ" },
  wolfman: { title: "หมาป่าพราง · เลือกเหยื่อ", hint: "ปรึกษาฝูงแล้วแตะเลือกเหยื่อ" },
  mystic: { title: "ผู้หยั่งรู้ลึกลับ · เลือกคนที่จะตรวจ", hint: "กดยืนยันแล้วเห็นบทจริงทันที" },
  apprentice: { title: "ศิษย์ผู้หยั่งรู้ · เลือกคนที่จะตรวจ", hint: "ตรวจแทนผู้หยั่งรู้ได้แล้ว" },
  hunter: { title: "นายพราน · เล็งเป้า", hint: "หากตายจะยิงเป้าล่าสุด" },
  witch: { title: "แม่มด · เลือกใช้ยาพิษ", hint: "ไม่ต้องเลือกหากจะเก็บยาไว้" },
  spellcaster: { title: "นักร่ายมนตร์ · เลือกคนที่จะปิดเสียง", hint: "คนนี้จะพูดและแชตไม่ได้ในวันถัดไป" },
  wolf: {
    title: "หมาป่า · เลือกเหยื่อ",
    hint: "แตะที่นั่งเพื่อเลือก คุยกับพวกด้วยแชตลับ อย่าพูดใน Discord ถ้าคะแนนเสมอกันจะไม่มีใครตาย",
  },
  seer: {
    title: "ผู้หยั่งรู้ · เลือกคนที่จะตรวจ",
    hint: "แตะที่นั่งเพื่อดูว่าคนนั้นเป็นหมาป่าหรือไม่ กดยืนยันแล้วรู้ผลทันที",
  },
  doctor: {
    title: "บอดี้การ์ด · เลือกคนที่จะปกป้อง",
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
  if (i.shooting) {
    return i.choiceName
      ? { tone: "done", title: `เลือก ${i.choiceName} แล้ว`, hint: "กดยืนยันเพื่อจบช่วงนี้ หรือแตะที่นั่งอื่นเพื่อเปลี่ยนใจ" }
      : { tone: "act", title: "คุณตายแล้ว · เลือกคนที่จะยิง", hint: "แตะที่นั่งเพื่อยิงหนึ่งคน หรือกดไม่ยิง ถ้าหมดเวลาจะไม่ยิงใคร" };
  }
  if (i.dead && !i.gm) {
    return {
      tone: "off",
      title: "คุณตกรอบแล้ว",
      hint: "ดูเกมต่อได้ แต่คุย พิมพ์แชต และโหวตไม่ได้",
    };
  }
  if (i.gm && i.due && i.phase !== "hunt") {
    return {
      tone: "act",
      title: i.due === "time" ? "หมดเวลาแล้ว" : "ทุกคนยืนยันครบแล้ว",
      hint: `ปรับไมค์ใน Discord ให้พร้อม แล้วกด${i.nextLabel}`,
    };
  }
  switch (i.phase) {
    case "hunt":
      return {
        tone: "wait",
        title: "นายพรานกำลังเลือกเป้า",
        hint: i.gm ? "รอนายพรานเลือก หรือกดประกาศผลการยิง" : "รอผลการยิง ช่วงนี้งดพูดคุย",
      };
    case "night": {
      if (i.stage) {
        if (i.role === "witch" && !i.gm)
          return { tone: "act", title: "แม่มด · เลือกใช้ยา", hint: i.hasPrey ? "กดปุ่มเพื่อช่วยเหยื่อ แตะที่นั่งเพื่อวางยาพิษ ใช้ทั้งสองขวดในคืนเดียวได้" : "คืนนี้ไม่มีเหยื่อที่ช่วยได้ แตะที่นั่งเพื่อวางยาพิษถ้ายังมียา" };
        return { tone: "wait", title: "แม่มดตื่น", hint: i.gm ? "เมื่อพร้อมกดประกาศผล" : "คนอื่นหลับตา รอฟ้าสาง" };
      }
      if (i.gm) {
        return {
          tone: "wait",
          title: "กลางคืน · ผู้เล่นกำลังใช้ความสามารถ",
          hint: "เมื่อพร้อมกดประกาศผล",
        };
      }
      if (!i.awake)
        return { tone: "wait", title: "หลับตา", hint: `GM กำลังปลุก${i.called} หน้าจอนี้จะบอกเมื่อถึงบทของคุณ` };
      const act = i.role ? nightAct[i.role] : undefined;
      // A seer who has confirmed has nothing left to choose, only the answer to read.
      if (!act && i.choiceName)
        return { tone: "done", title: "รู้ผลแล้ว", hint: "ดูผลตรวจบนหน้าจอ แล้วรอ GM ปลุกบทถัดไป" };
      if (!act) {
        return {
          tone: "wait",
          title: `${i.called}ลืมตา`,
          hint: "คืนนี้ไม่มีเป้าหมายให้เลือก ดูข้อมูลบนหน้าจอ แล้วรอ GM ปลุกบทถัดไป",
        };
      }
      return i.choiceName
        ? {
            tone: "done",
            title: `เลือก ${i.choiceName} แล้ว`,
            hint: ["seer", "mystic", "apprentice"].includes(i.role!)
              ? "กดยืนยันเพื่อดูผล หลังจากนั้นเปลี่ยนคนไม่ได้"
              : "แตะที่นั่งอื่นเพื่อเปลี่ยนใจ หรือกดยืนยัน แล้วรอ GM ปลุกบทถัดไป",
          }
        : {
            tone: "act",
            ...act,
            ...(i.original && ["wolf", "cub", "wolfman"].includes(i.role!)
              ? { hint: "ทั้งฝูงต้องเลือกคนเดียวกัน ดูเป้าของพวกได้ใต้ที่นั่ง ถ้าไม่ตรงกันหรือมีคนไม่เลือก จะไม่มีใครตาย" }
              : {}),
          };
    }
    case "dawn":
      return {
        tone: "talk",
        title: "รุ่งเช้า · ดูผลของคืนที่ผ่านมา",
        hint: i.gm ? "เมื่อพร้อมกดเริ่มพูดคุย" : "รอ GM เริ่มช่วงพูดคุย",
      };
    case "day":
      if (i.canTour)
        return {
          tone: "talk",
          title: "วันแรก · ปลุกทีละบทก่อนเริ่มคุย",
          hint: "กดปลุกทีละบทเพื่อให้แต่ละบทลืมตาดูการ์ดและพวกของตัวเอง เวลาจะเริ่มนับใหม่เมื่อจบ หรือให้คุยกันได้เลย",
        };
      return {
        tone: "talk",
        title: "กลางวัน · พูดคุยหาหมาป่า",
        hint: i.gm
          ? "ให้ผู้เล่นคุยกัน เมื่อพร้อมกดเปิดโหวต"
          : "พูดคุยผ่าน Discord หรือแชต แล้วเตรียมโหวตคัดออก",
      };
    case "vote":
      if(i.blockedVote) return {tone:"off",title:"งดลงคะแนนในวันนี้",hint:"คุณโหวตและถูกโหวตไม่ได้จนถึงกลางคืน"};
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
            hint: "แตะที่นั่งอื่นเพื่อเปลี่ยนใจ หรือกดยืนยัน แล้วรอ GM เปิดผล",
          }
        : {
            tone: "act",
            title: "ลงคะแนน · เลือกคนที่จะคัดออก",
            hint: "แตะที่นั่งเพื่อโหวต หรือกดข้ามโหวต",
          };
  }
  return { tone: "wait", title: "", hint: "" };
}
