import type { InputHTMLAttributes, ReactNode } from "react";
import styles from "./controls.module.css";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "onChange" | "value"> & {
  value: string;
  onChange: (value: string) => void;
  clearLabel?: string;
  icon?: ReactNode;
};

/** A text input with the app's look; with `clearLabel` it gets its own clear button. */
export function TextField({ value, onChange, clearLabel, icon, className, ...rest }: Props) {
  return (
    <div
      className={[styles.textField, className].filter(Boolean).join(" ")}
      data-icon={icon !== undefined}
    >
      {icon && <span className={styles.fieldIcon}>{icon}</span>}
      <input
        type="text"
        className={styles.textInput}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        {...rest}
      />
      {clearLabel && value && (
        <button
          type="button"
          className={styles.clear}
          aria-label={clearLabel}
          onClick={() => onChange("")}
        >
          ×
        </button>
      )}
    </div>
  );
}
