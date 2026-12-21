
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

export interface SelectOption {
  value: string;
  label: string;

  icon?: ReactNode;
}

interface SelectProps {
  value: string;
  options: readonly SelectOption[];
  onChange: (value: string) => void;
  id?: string;
  className?: string;
  style?: CSSProperties;
  "aria-label"?: string;

  placeholder?: string;
  disabled?: boolean;
}

const MAX_LIST_H = 300;

export function Select({
  value,
  options,
  onChange,
  id,
  className = "input",
  style,
  "aria-label": ariaLabel,
  placeholder = "",
  disabled,
}: SelectProps) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [pos, setPos] = useState<CSSProperties>({});
  const btnRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const listId = useId();
  const optId = (i: number) => `${listId}-o${i}`;

  const selIdx = options.findIndex((o) => o.value === value);
  const current = selIdx >= 0 ? options[selIdx] : null;

  const lastRect = useRef("");
  const place = useCallback(() => {
    const r = btnRef.current?.getBoundingClientRect();
    if (!r) return;
    const key = `${r.left}|${r.top}|${r.width}|${r.height}|${window.innerWidth}|${window.innerHeight}`;
    if (key === lastRect.current) return;
    lastRect.current = key;
    const below = window.innerHeight - r.bottom - 8;
    const above = r.top - 8;
    const flip = below < Math.min(MAX_LIST_H, 160) && above > below;
    setPos({
      left: Math.max(8, Math.min(r.left, window.innerWidth - Math.max(r.width, 160) - 8)),
      minWidth: r.width,
      maxHeight: Math.min(MAX_LIST_H, flip ? above : below),
      ...(flip
        ? { bottom: window.innerHeight - r.top + 4 }
        : { top: r.bottom + 4 }),
    });
  }, []);

  const openList = (idx = selIdx) => {
    if (disabled) return;
    lastRect.current = "";
    place();
    setActive(idx >= 0 ? idx : 0);
    setOpen(true);
  };
  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) btnRef.current?.focus();
  };
  const pick = (i: number) => {
    const o = options[i];
    close();
    if (o && o.value !== value) onChange(o.value);
  };


  useEffect(() => {
    if (!open) return;
    let raf = 0;
    const tick = () => {
      place();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (btnRef.current?.contains(t) || listRef.current?.contains(t)) return;
      close(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);

  }, [open]);

  useLayoutEffect(() => {
    if (!open || active < 0) return;
    const el = document.getElementById(optId(active));
    el?.scrollIntoView?.({ block: "nearest" });

  }, [open, active]);

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    const last = options.length - 1;
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
        e.preventDefault();
        openList();
      }
      return;
    }
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        setActive((a) => Math.min(last, a + 1));
        break;
      case "ArrowUp":
        e.preventDefault();
        setActive((a) => Math.max(0, a - 1));
        break;
      case "Home":
        e.preventDefault();
        setActive(0);
        break;
      case "End":
        e.preventDefault();
        setActive(last);
        break;
      case "Enter":
      case " ":
        e.preventDefault();
        pick(active);
        break;
      case "Escape":
        e.preventDefault();
        e.stopPropagation(); // не закрывать drawer под списком
        close();
        break;
      case "Tab":
        close(false);
        break;
      default:
        if (e.key.length === 1) {
          const k = e.key.toLowerCase();
          const n = options.length;
          for (let s = 1; s <= n; s++) {
            const i = (active + s) % n;
            if (options[i].label.toLowerCase().startsWith(k)) {
              setActive(i);
              break;
            }
          }
        }
    }
  };

  return (
    <>
      <button
        ref={btnRef}
        id={id}
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && active >= 0 ? optId(active) : undefined}
        className={`sel ${className}${open ? " sel--open" : ""}`}
        style={style}
        disabled={disabled}
        onClick={() => (open ? close() : openList())}
        onKeyDown={onKeyDown}
      >
        <span className={`sel__value${current ? "" : " sel__value--ph"}`}>
          {current?.icon != null && <span className="sel__icon">{current.icon}</span>}
          {current ? current.label : placeholder}
        </span>
        <svg className="sel__chev" viewBox="0 0 12 12" aria-hidden="true">
          <path d="M3 4.5 6 7.5 9 4.5" />
        </svg>
      </button>
      {open &&
        createPortal(
          <div className="admin admin--overlay">
            <ul
              ref={listRef}
              id={listId}
              role="listbox"
              aria-label={ariaLabel}
              className="sel-list"
              style={pos}
            >
              {options.map((o, i) => (
                <li
                  key={o.value}
                  id={optId(i)}
                  role="option"
                  aria-selected={i === selIdx}
                  className={`sel-list__opt${i === active ? " sel-list__opt--active" : ""}${
                    i === selIdx ? " sel-list__opt--selected" : ""
                  }`}
                  onMouseEnter={() => setActive(i)}

                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pick(i)}
                >
                  <span className="sel-list__label">
                    {o.icon != null && <span className="sel__icon">{o.icon}</span>}
                    {o.label}
                  </span>
                  {i === selIdx && (
                    <svg className="sel-list__check" viewBox="0 0 12 12" aria-hidden="true">
                      <path d="M2.5 6.2 5 8.5 9.5 3.5" />
                    </svg>
                  )}
                </li>
              ))}
              {options.length === 0 && (
                <li className="sel-list__empty">Нет вариантов</li>
              )}
            </ul>
          </div>,
          document.body,
        )}
    </>
  );
}
