import { type ReactNode, useEffect, useRef } from "react";
import styles from "./Popover.module.css";

type Props = {
  open: boolean;
  onClose: () => void;
  trigger: ReactNode;
  label: string;
  align?: "start" | "end";
  className?: string | undefined;
  children: ReactNode;
};

/** A panel under its trigger; it closes on Escape or on a click outside. */
export function Popover({
  open,
  onClose,
  trigger,
  label,
  align = "start",
  className,
  children,
}: Props) {
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const outside = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) onClose();
    };
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("mousedown", outside);
    document.addEventListener("keydown", onEscape);
    return () => {
      document.removeEventListener("mousedown", outside);
      document.removeEventListener("keydown", onEscape);
    };
  }, [open, onClose]);

  return (
    <div ref={root} className={styles.root}>
      {trigger}
      {open && (
        <div
          role="dialog"
          aria-label={label}
          className={[styles.panel, className].filter(Boolean).join(" ")}
          data-align={align}
        >
          {children}
        </div>
      )}
    </div>
  );
}
