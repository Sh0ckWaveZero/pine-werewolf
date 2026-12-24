import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { Check, ChevronDown } from "lucide-react";
import "./dropdown.css";

export type DropdownOption = { value: string; label: string };

/** A themed select. Focus stays on the button; the list opens in the top layer, so no panel clips it. */
export function Dropdown({
  label,
  value,
  options,
  placeholder = "",
  onChange,
}: {
  label: string;
  value: string;
  options: DropdownOption[];
  /** Shown when `value` is not one of the options. */
  placeholder?: string;
  onChange: (value: string) => void;
}) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const typed = useRef({ text: "", at: 0 });
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [place, setPlace] = useState<CSSProperties>({});
  const selected = options.findIndex((o) => o.value === value);
  // Players can leave while the list is open.
  const current = Math.min(active, options.length - 1);

  const follow = () => {
    const box = button.current!.getBoundingClientRect();
    const below = innerHeight - box.bottom - 14;
    const above = box.top - 14;
    const up = below < 220 && above > below;
    setPlace({
      left: Math.max(8, Math.min(box.left, innerWidth - box.width - 8)),
      minWidth: box.width,
      maxHeight: Math.max(0, Math.min(320, up ? above : below)),
      ...(up ? { bottom: innerHeight - box.top + 6 } : { top: box.bottom + 6 }),
    });
  };
  useEffect(() => {
    if (!open) return;
    // Follow rather than close: a tap often lands while the page is still settling from a scroll.
    const move = (e: Event) => {
      if (e.target !== list.current) follow();
    };
    window.addEventListener("scroll", move, true);
    window.addEventListener("resize", move);
    return () => {
      window.removeEventListener("scroll", move, true);
      window.removeEventListener("resize", move);
    };
  }, [open]);
  useEffect(() => {
    if (open) list.current?.children[current]?.scrollIntoView({ block: "nearest" });
  }, [open, current]);

  const pick = (index: number) => {
    list.current?.hidePopover();
    const option = options[index];
    if (option && option.value !== value) onChange(option.value);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const last = options.length - 1;
    if (e.timeStamp - typed.current.at > 700) typed.current.text = "";
    const moves: Record<string, number> = {
      ArrowDown: Math.min(last, current + 1),
      ArrowUp: Math.max(0, current - 1),
      Home: 0,
      End: last,
    };
    if (e.key in moves) {
      e.preventDefault();
      if (open) setActive(moves[e.key]);
      else list.current?.showPopover();
    } else if (open && (e.key === "Enter" || (e.key === " " && !typed.current.text))) {
      e.preventDefault();
      pick(current);
    } else if (open && e.key === "Tab") {
      list.current?.hidePopover();
    } else if (e.key.length === 1 && e.key !== " " && !e.ctrlKey && !e.metaKey && !e.altKey) {
      typed.current = { text: typed.current.text + e.key.toLowerCase(), at: e.timeStamp };
      const match = options.findIndex((o) => o.label.toLowerCase().startsWith(typed.current.text));
      if (!open) list.current?.showPopover();
      if (match >= 0) setActive(match);
    }
  };

  return (
    <>
      <button
        ref={button}
        type="button"
        className="dropdown"
        role="combobox"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={id}
        aria-activedescendant={open ? id + current : undefined}
        popoverTarget={id}
        onKeyDown={onKeyDown}
      >
        <span className={selected < 0 ? "placeholder" : undefined}>
          {options[selected]?.label ?? placeholder}
        </span>
        <ChevronDown aria-hidden="true" />
      </button>
      <div
        ref={list}
        id={id}
        popover="auto"
        role="listbox"
        aria-label={label}
        className="dropdownList"
        style={place}
        onBeforeToggle={(e) => {
          // Not `toggle`: that fires a task later, and quick key presses would be lost in between.
          if (e.newState === "open") {
            follow();
            setActive(Math.max(0, selected));
          } else typed.current.text = "";
          setOpen(e.newState === "open");
        }}
      >
        {options.map((o, i) => (
          <div
            key={o.value}
            id={id + i}
            role="option"
            aria-selected={i === selected}
            className={i === current ? "active" : undefined}
            onPointerMove={() => setActive(i)}
            onClick={() => pick(i)}
          >
            {o.label}
            {i === selected && <Check aria-hidden="true" />}
          </div>
        ))}
      </div>
    </>
  );
}
