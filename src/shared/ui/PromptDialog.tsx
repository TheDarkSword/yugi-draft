import { type FormEvent, useEffect, useRef, useState } from "react";
import { Button } from "./Button";
import styles from "./ConfirmDialog.module.css";
import { TextField } from "./TextField";

type Props = {
  open: boolean;
  title: string;
  label: string;
  initial: string;
  confirmLabel: string;
  cancelLabel: string;
  maxLength?: number;
  onConfirm: (value: string) => void;
  onCancel: () => void;
};

export function PromptDialog({
  open,
  title,
  label,
  initial,
  confirmLabel,
  cancelLabel,
  maxLength = 60,
  onConfirm,
  onCancel,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [value, setValue] = useState(initial);

  useEffect(() => {
    const node = dialog.current;
    if (!node) return;
    if (open && !node.open) {
      setValue(initial);
      node.showModal?.();
      requestAnimationFrame(() => node.querySelector("input")?.select());
    }
    if (!open && node.open) node.close?.();
  }, [open, initial]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (value.trim()) onConfirm(value.trim());
  };

  return (
    <dialog ref={dialog} className={styles.dialog} onCancel={onCancel} aria-label={title}>
      {open && (
        <form onSubmit={submit}>
          <h2 className={styles.title}>{title}</h2>
          <TextField aria-label={label} value={value} onChange={setValue} maxLength={maxLength} />
          <div className={styles.actions}>
            <Button onClick={onCancel}>{cancelLabel}</Button>
            <Button type="submit" variant="primary" disabled={!value.trim()}>
              {confirmLabel}
            </Button>
          </div>
        </form>
      )}
    </dialog>
  );
}
