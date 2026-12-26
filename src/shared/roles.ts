export const MIN_PLAYERS = 4;
export const MAX_PLAYERS = 12;
export const DEFAULT_PLAYERS = 8;
/** Twelve voices need longer than eight: the day grows by half a minute per seat above eight. */
export const daySeconds = (seats: number) => 180 + 30 * Math.max(0, seats - DEFAULT_PLAYERS);

// The original doctor id keeps saved rooms compatible.
export const details = {
  villager: ['Villager', 'ชาวบ้าน', 'จับพิรุธและโหวตหาหมาป่าในตอนกลางวัน'],
  seer: ['Seer', 'ผู้หยั่งรู้', 'ตรวจหนึ่งคนต่อคืน ระวัง Lycan และหมาป่าพราง'],
  mystic: ['Mystic Seer', 'ผู้หยั่งรู้ลึกลับ', 'ดูบทจริงของหนึ่งคนทุกคืน แม้เป็นหมาป่าพราง'],
  apprentice: ['Apprentice Seer', 'ศิษย์ผู้หยั่งรู้', 'ตรวจแทนผู้หยั่งรู้เมื่ออาจารย์ตาย'],
  doctor: ['Bodyguard', 'บอดี้การ์ด', 'กันหมาป่าให้หนึ่งคน ห้ามเลือกตัวเองหรือคนเดิมสองคืนติด'],
  witch: ['Witch', 'แม่มด', 'ช่วยเหยื่ออัตโนมัติครั้งแรก วางยาพิษได้หนึ่งครั้ง ไม่เลือกหากจะเก็บยา'],
  hunter: ['Hunter', 'นายพราน', 'ตายแล้วยิงเป้าที่เล็งตอนกลางคืน ถ้ายังไม่เล็งจะยิงคนที่โหวต'],
  mason: ['Mason', 'สมาชิกสมาคมลับ', 'รู้จักกันคืนแรก ห้ามบอกหรือพูดเป็นนัย ฝ่าฝืนอาจถูกลงโทษตายและแพ้ทันที'],
  lycan: ['Lycan', 'มนุษย์หมาป่า', 'อยู่ฝ่ายหมู่บ้าน แต่ผู้หยั่งรู้ตรวจพบเป็นหมาป่า'],
  diseased: ['Diseased', 'ผู้ติดเชื้อ', 'ถ้าถูกหมาป่ากิน ฝูงจะอดล่าในคืนถัดไป'],
  prince: ['Prince', 'เจ้าชาย', 'รอดจากการถูกโหวตออกครั้งแรกและเปิดเผยฐานะ'],
  idiot: ['Idiot', 'คนโง่', 'ต้องลงคะแนน หากหมดเวลาจะสุ่มโหวตให้'],
  mayor: ['Mayor', 'นายกเทศมนตรี', 'คะแนนโหวตของคุณมีน้ำหนักสองเสียง'],
  tough: ['Tough Guy', 'คนถึก', 'ถูกกัดแล้วยังเล่นต่อได้จนถึงรุ่งเช้าถัดไป'],
  spellcaster: ['Spellcaster', 'นักร่ายมนตร์', 'เลือกคนให้พูดและแชตไม่ได้ในวันถัดไป'],
  wolf: ['Werewolf', 'หมาป่า', 'ร่วมกับฝูงเลือกเหยื่อหนึ่งคนในแต่ละคืน'],
  cub: ['Wolf Cub', 'ลูกหมาป่า', 'ล่ากับฝูง เมื่อตายฝูงล่าได้สองเป้าหมายในคืนถัดไป'],
  wolfman: ['Wolf Man', 'หมาป่าพราง', 'ล่ากับฝูง ผู้หยั่งรู้ตรวจไม่พบว่าเป็นหมาป่า'],
  minion: ['Minion', 'สมุนหมาป่า', 'รู้จักฝูงและชนะกับหมาป่า แต่ล่าไม่ได้และไม่นับเป็นหมาป่า'],
  cursed: ['Cursed', 'ผู้ต้องคำสาป', 'ถูกหมาป่ากัดแล้วรอด กลายเป็นหมาป่าเมื่อเริ่มคืนถัดไป'],
  cupid: ['Cupid', 'กามเทพ', 'คืนแรกเลือกสองคนเป็นคู่รัก คนหนึ่งตายอีกคนตายตาม คู่ต่างฝ่ายชนะหากเหลือสองคนสุดท้าย'],
  hag: ['Old Hag', 'แม่มดเฒ่า', 'เลือกคนให้ออกจากห้องในวันถัดไป แม้ถูกเรียกกลับก็ยังโหวตและถูกโหวตไม่ได้'],
  doppel: ['Doppelganger', 'ผู้เลียนแบบ', 'คืนแรกเลือกหนึ่งคน เมื่อคนนั้นตาย คุณจะได้รับบทของเขา'],
  drunk: ['Drunk', 'คนเมา', 'อยู่ฝ่ายชาวบ้านจนถึงคืนที่ 3 แล้วรับบทจากไพ่คว่ำ'],
  ghost: ['Ghost', 'ผี', 'ตายตั้งแต่เริ่ม เห็นทุกบท ส่งสัญญาณวันละครั้ง รวมไม่เกิน 4 ครั้ง'],
  vampire: ['Vampire', 'แวมไพร์', 'กัดหนึ่งคนทุกคืน เหยื่อตายหลังโหวต ไม่มีใครป้องกันได้ ทนการกัดของหมาป่า'],
  cult: ['Cult Leader', 'ผู้นำลัทธิ', 'ชวนหนึ่งคนทุกคืน หมาป่าและแวมไพร์ปฏิเสธ ชนะเมื่อผู้รอดชีวิตทุกคนอยู่ในลัทธิ'],
  tanner: ['Tanner', 'ช่างฟอกหนัง', 'ฝ่ายอิสระ ชนะคนเดียวเมื่อถูกโหวตออก'],
} as const;
export type Role = keyof typeof details;
export type Rules = 'original' | 'classic';
export const rulesNames: Record<Rules, string> = { original: 'Original + Online', classic: 'แบบเดิม' };
/** Card texts that differ under the original rules; every other card reads the same in both. */
const originalTexts: Partial<Record<Role, string>> = {
  seer: 'ตรวจหนึ่งคนต่อคืนว่าเป็นหมาป่าหรือแวมไพร์ไหม ระวัง Lycan และหมาป่าพราง',
  doctor: 'กันหมาป่าและยาพิษให้หนึ่งคน ห้ามเลือกตัวเองหรือคนเดิมสองคืนติด',
  witch: 'ตื่นหลังทุกคน เห็นเหยื่อของหมาป่า เลือกใช้ยาช่วยและยาพิษเองได้อย่างละครั้ง',
  hunter: 'เมื่อตายเลือกยิงหนึ่งคนหรือไม่ยิงก็ได้ ถ้ายังมีแวมไพร์จะล้มแวมไพร์ที่นั่งใกล้ที่สุดแทน',
  diseased: 'ถ้าถูกหมาป่ากิน คืนถัดไปฝูงจะล่าไม่สำเร็จโดยไม่รู้ตัว',
  spellcaster: 'เลือกคนให้พูดและแชตไม่ได้ในวันถัดไป เลือกตัวเองได้ แต่ห้ามซ้ำคนเดิมทั้งเกม',
  wolf: 'ทั้งฝูงต้องเลือกเหยื่อคนเดียวกัน ถ้าเลือกไม่ตรงกันจะไม่มีใครตาย',
  minion: 'รู้จักฝูงและฝูงก็รู้จักคุณ ชนะกับหมาป่า แต่ล่าไม่ได้และไม่นับเป็นหมาป่า',
  tanner: 'ฝ่ายอิสระ ชนะคนเดียวเมื่อถูกฆ่าไม่ว่าด้วยวิธีใด',
};
export const roleText = (role: Role, rules: Rules = 'classic') =>
  (rules === 'original' && originalTexts[role]) || details[role][2];
export const ROLES = Object.keys(details) as Role[];
export const roleLabels: Record<string, string> = Object.fromEntries(ROLES.map((r) => [r, details[r][1]]));
export const isWolf = (r?: string) => r === 'wolf' || r === 'cub' || r === 'wolfman';
export const decks = [
  'คลาสสิก',
  'ภาพลวงตา',
  'ล่าล้างแค้น',
  'สภาหมู่บ้าน',
  'มนตร์ดำ',
  'พันธะคืนจันทร์',
  'ราตรีสีเลือด',
  'เงาลัทธิ',
];
const specials: Role[][] = [
  ['seer', 'doctor'],
  ['seer', 'lycan', 'apprentice', 'mason', 'mason', 'prince', 'idiot'],
  ['hunter', 'doctor', 'tough', 'diseased', 'seer', 'mayor', 'tanner'],
  ['mayor', 'tanner', 'prince', 'idiot', 'mason', 'mason', 'doctor', 'seer'],
  ['mystic', 'spellcaster', 'witch', 'minion', 'tough', 'hunter', 'prince'],
  ['cupid', 'cursed', 'doppel', 'seer', 'drunk', 'doctor', 'hunter', 'prince'],
  ['vampire', 'seer', 'hag', 'ghost', 'doctor', 'mason', 'mason', 'vampire'],
  ['cult', 'drunk', 'seer', 'cursed', 'doppel', 'ghost', 'hag', 'doctor'],
];
export function roleCountsFor(players: number, deck = 0): Record<Role, number> {
  const counts = Object.fromEntries(ROLES.map((r) => [r, 0])) as Record<Role, number>;
  const wolves = players < 6 ? 1 : players >= 9 ? 3 : 2;
  counts.wolf = wolves;
  if (wolves > 1 && (deck === 1 || deck === 2)) {
    counts.wolf--;
    counts[deck === 1 ? 'wolfman' : 'cub']++;
  }
  let remaining = players - wolves;
  for (const role of specials[deck] ?? specials[0]) {
    if (!remaining) break;
    if (role === 'mason' && !counts.mason && remaining < 2) break;
    counts[role]++;
    remaining--;
  }
  counts.villager = remaining;
  return counts;
}

export const teams = ['ชาวบ้าน', 'หมาป่า', 'แวมไพร์', 'ลัทธิ', 'อิสระ'] as const;
export const teamOf = (role: Role) =>
  isWolf(role) || role === 'minion'
    ? 1
    : role === 'vampire'
      ? 2
      : role === 'cult'
        ? 3
        : role === 'tanner'
          ? 4
          : 0;
export type Counts = Record<Role, number>;
export function deckError(counts: Counts, seats: number) {
  if (
    ROLES.some(
      (r) =>
        !Number.isInteger(counts[r]) ||
        counts[r] < 0 ||
        counts[r] > (['wolf', 'villager', 'mason', 'vampire'].includes(r) ? seats : 1),
    )
  )
    return 'จำนวนบทไม่ถูกต้อง';
  const total = ROLES.reduce((n, r) => n + counts[r], 0);
  if (total !== seats) return 'เลือกไพ่ให้ครบ ' + seats + ' ใบ';
  if (counts.mason === 1) return 'สมาชิกสมาคมลับต้องมีอย่างน้อยสองคน';
  const wolves = ROLES.filter(isWolf).reduce((n, r) => n + counts[r], 0);
  if (!wolves) return 'ต้องมีหมาป่าที่แจกจริงอย่างน้อยหนึ่งตัว';
  if (Math.max(wolves, counts.vampire) * 2 >= seats - counts.ghost) return 'ฝ่ายล่ามีจำนวนถึงครึ่งตั้งแต่เริ่ม';
  return '';
}
/** With a drunk in the deck, one card more than the seats is shuffled in. These are the roles it can be. */
export function extraRoles(counts: Counts): Role[] {
  if (!counts.drunk) return [];
  const living = ROLES.reduce((n, r) => n + counts[r], 0) - counts.ghost;
  const wolves = ROLES.filter(isWolf).reduce((n, r) => n + counts[r], 0);
  return ROLES.filter(
    (r) =>
      !['cupid', 'doppel', 'ghost', 'mason', 'drunk'].includes(r) &&
      (!counts[r] || ['villager', 'wolf', 'vampire'].includes(r)) &&
      (!isWolf(r) || (wolves + 1) * 2 < living) &&
      (r !== 'vampire' || (counts.vampire + 1) * 2 < living),
  );
}
/** Why the game ended, in one line for the end screen. */
export const winnerReasons: Record<string, string> = {
  tanner: 'ช่างฟอกหนังตายสมใจ',
  lovers: 'คู่รักต่างฝ่ายรอดเป็นสองคนสุดท้าย',
  cult: 'ผู้รอดชีวิตทุกคนอยู่ในลัทธิ',
  vampires: 'แวมไพร์มีอย่างน้อยครึ่งหนึ่งของผู้รอดชีวิต',
  wolves: 'หมาป่ามีอย่างน้อยครึ่งหนึ่งของผู้รอดชีวิต',
  villagers: 'กำจัดฝ่ายร้ายออกจากหมู่บ้านหมดแล้ว',
};
export const winnerNames: Record<string, string> = {
  tanner: 'ช่างฟอกหนัง',
  lovers: 'คู่รัก',
  cult: 'ลัทธิ',
  vampires: 'แวมไพร์',
  wolves: 'หมาป่า',
  villagers: 'ชาวบ้าน',
};
