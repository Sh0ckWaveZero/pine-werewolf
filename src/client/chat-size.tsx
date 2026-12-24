import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from "react";
import { ChevronsDown, ChevronsUp } from "lucide-react";
import "./chat-size.css";

/** Heights of the phone's chat sheet, in percent of the screen. */
const MIN = 35,
  START = 60,
  MAX = 92;
/** Letting go of the grip below this closes the sheet. */
const CLOSE_BELOW = 25;
const KEY = "ww-chat-height";
const clamp = (value: number) => Math.round(Math.min(MAX, Math.max(MIN, value)));

/** The chat sheet's height: dragged by its grip, stepped with the arrow keys, or toggled by a button. */
export function useChatSize(
  sheet: RefObject<HTMLElement | null>,
  log: RefObject<HTMLDivElement | null>,
  close: () => void,
) {
  const [height, setHeight] = useState(() => clamp(Number(localStorage.getItem(KEY)) || START));
  const drag = useRef<{ y: number; from: number; now: number } | null>(null);
  /** Written straight to the element, so a drag does not render the whole chat on every move. */
  const show = useCallback(
    (value: number) => {
      const list = log.current;
      const atEnd = !!list && list.scrollHeight - list.scrollTop - list.clientHeight < 24;
      sheet.current?.style.setProperty("--chat-height", value + "dvh");
      if (list && atEnd) list.scrollTop = list.scrollHeight;
    },
    [sheet, log],
  );
  useEffect(() => show(height), [show, height]);
  const save = (value: number) => {
    const next = clamp(value);
    setHeight(next);
    show(next);
    localStorage.setItem(KEY, String(next));
  };
  const tall = height > (START + MAX) / 2;
  return {
    height,
    tall,
    toggle: () => save(tall ? START : MAX),
    grip: {
      onPointerDown: (e: PointerEvent<HTMLElement>) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { y: e.clientY, from: height, now: height };
      },
      onPointerMove: (e: PointerEvent<HTMLElement>) => {
        const d = drag.current;
        if (!d) return;
        d.now = Math.min(MAX, Math.max(10, d.from + ((d.y - e.clientY) / innerHeight) * 100));
        show(d.now);
      },
      onPointerUp: () => {
        const d = drag.current;
        drag.current = null;
        if (!d) return;
        if (d.now < CLOSE_BELOW) {
          show(height);
          close();
        } else if (d.now !== d.from) save(d.now);
      },
      onPointerCancel: () => {
        drag.current = null;
        show(height);
      },
      onKeyDown: (e: KeyboardEvent) => {
        const next = { ArrowUp: height + 5, ArrowDown: height - 5, Home: MIN, End: MAX }[e.key];
        if (next === undefined) return;
        e.preventDefault();
        save(next);
      },
    },
  };
}
type ChatSize = ReturnType<typeof useChatSize>;

/** The bar on the sheet's top edge. */
export function ChatGrip({ size }: { size: ChatSize }) {
  return (
    <div
      className="chatGrip"
      role="separator"
      tabIndex={0}
      aria-orientation="horizontal"
      aria-label="ความสูงหน้าต่างแชต"
      aria-valuemin={MIN}
      aria-valuemax={MAX}
      aria-valuenow={size.height}
      aria-valuetext={size.height + "% ของจอ"}
      {...size.grip}
    />
  );
}

/** One tap between the usual and the full height, for anyone who cannot or would rather not drag. */
export function ChatExpand({ size }: { size: ChatSize }) {
  const label = size.tall ? "ย่อแชต" : "ขยายแชต";
  return (
    <button type="button" className="chatExpand" aria-label={label} title={label} onClick={size.toggle}>
      {size.tall ? <ChevronsDown aria-hidden="true" /> : <ChevronsUp aria-hidden="true" />}
    </button>
  );
}
