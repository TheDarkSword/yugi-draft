import type { ReactNode } from "react";
import styles from "./Choices.module.css";

export type Choice<T> = { value: T; label: ReactNode; hint?: ReactNode };

/** A choice among a few options, each a card with a line explaining it. */
export function Choices<T extends string | number | boolean>({
  name,
  legend,
  value,
  options,
  onChange,
  columns = 1,
  tutorial,
}: {
  name: string;
  legend?: string;
  value: T;
  options: Choice<T>[];
  onChange: (value: T) => void;
  columns?: number;
  tutorial?: string;
}) {
  return (
    <fieldset className={styles.choices} data-tutorial={tutorial}>
      {legend && <legend>{legend}</legend>}
      <div
        className={styles.options}
        style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
      >
        {options.map((option) => (
          <label
            key={String(option.value)}
            className={styles.option}
            data-checked={option.value === value}
          >
            <input
              type="radio"
              className={styles.radio}
              name={name}
              checked={option.value === value}
              onChange={() => onChange(option.value)}
            />
            <span className={styles.label}>{option.label}</span>
            {option.hint && <span className={styles.hint}>{option.hint}</span>}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
