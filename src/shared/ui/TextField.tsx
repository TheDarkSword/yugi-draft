import type { InputHTMLAttributes } from "react";
import styles from "./controls.module.css";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "onChange" | "value"> & {
  value: string;
  onChange: (value: string) => void;
  clearLabel?: string;
};

/** A text input with the app's look; with `clearLabel` it gets its own clear button. */
export function TextField({ value, onChange, clearLabel, className, ...rest }: Props) {
  return (
    <div className={[styles.textField, className].filter(Boolean).join(" ")}>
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
