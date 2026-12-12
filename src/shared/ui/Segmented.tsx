import styles from "./controls.module.css";

type Props<T> = {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  accent?: boolean;
  large?: boolean;
};

/** A row of mutually exclusive buttons, as in the mockup's settings and banlist. */
export function Segmented<T>({
  label,
  value,
  options,
  onChange,
  accent = false,
  large = false,
}: Props<T>) {
  return (
    <fieldset
      className={styles.segmented}
      data-accent={accent}
      data-large={large}
      aria-label={label}
    >
      {options.map((option) => (
        <button
          key={String(option.value)}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => {
            if (option.value !== value) onChange(option.value);
          }}
        >
          {option.label}
        </button>
      ))}
    </fieldset>
  );
}
