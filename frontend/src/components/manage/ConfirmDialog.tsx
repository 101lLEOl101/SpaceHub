
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { errText } from "./ui";

export interface ConfirmRequest {
  title: string;
  body?: ReactNode;

  confirmLabel?: string;

  option?: { label: ReactNode; hint?: ReactNode; defaultChecked?: boolean };
  action: (checked: boolean) => Promise<unknown>;
}

interface DialogProps extends ConfirmRequest {
  onDone: (ok: boolean) => void;
}

export function ConfirmDialog({
  title,
  body,
  confirmLabel = "Удалить",
  option,
  action,
  onDone,
}: DialogProps) {
  const [checked, setChecked] = useState(option?.defaultChecked ?? false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const busyRef = useRef(false);
  busyRef.current = busy;

  useEffect(() => {
    const prevFocus = document.activeElement as HTMLElement | null;

    cancelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation(); // не закрывать drawer под окном
        if (!busyRef.current) onDone(false);
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      prevFocus?.focus();
    };
  }, [onDone]);

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await action(checked);
      onDone(true);
    } catch (e: unknown) {
      setError(errText(e, "Не получилось"));
      setBusy(false);
    }
  };

  return createPortal(
    <div className="admin admin--overlay">
      <div className="picker-scrim" onClick={() => !busy && onDone(false)} />
      <div
        className="confirm-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <h3 id={titleId}>{title}</h3>
        {body && <div className="confirm-dialog__body">{body}</div>}
        {option && (
          <label className="confirm-dialog__option">
            <input
              type="checkbox"
              checked={checked}
              disabled={busy}
              onChange={(e) => setChecked(e.target.checked)}
            />
            <span>
              {option.label}
              {option.hint && <small>{option.hint}</small>}
            </span>
          </label>
        )}
        {error && <div className="msg msg--err">{error}</div>}
        <div className="confirm-dialog__actions">
          <button
            ref={cancelRef}
            type="button"
            className="btn btn--ghost"
            disabled={busy}
            onClick={() => onDone(false)}
          >
            Отмена
          </button>
          <button
            type="button"
            className="btn btn--danger"
            disabled={busy}
            onClick={confirm}
          >
            {busy ? "Удаляю…" : confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

type Pending = ConfirmRequest & { resolve: (ok: boolean) => void };

export function useConfirm() {
  const [pending, setPending] = useState<Pending | null>(null);
  const ask = useCallback(
    (req: ConfirmRequest) =>
      new Promise<boolean>((resolve) => setPending({ ...req, resolve })),
    [],
  );
  const onDone = useCallback(
    (ok: boolean) => {
      setPending((p) => {
        p?.resolve(ok);
        return null;
      });
    },
    [],
  );
  const dialog = pending ? <ConfirmDialog {...pending} onDone={onDone} /> : null;
  return { ask, dialog };
}


export function TrashIcon() {
  return (
    <svg className="trash-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2.5 4h11M6 4V2.5h4V4M4 4l.7 9.5h6.6L12 4M6.6 6.5v4.5M9.4 6.5v4.5" />
    </svg>
  );
}


export function RowDeleteButton({
  onClick,
  label = "Удалить",
}: {
  onClick: () => void;
  label?: string;
}) {
  return (
    <button
      type="button"
      className="icon-btn icon-btn--danger"
      title={label}
      aria-label={label}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
    >
      <TrashIcon />
    </button>
  );
}
