import styles from "./Tabs.module.css";

type Props<T extends string> = {
  label: string;
  value: T;
  options: { value: T; label: string; count?: number }[];
  onChange: (value: T) => void;
};

/** Views of the same panel, one at a time, in the style of the header's tabs. */
export function Tabs<T extends string>({ label, value, options, onChange }: Props<T>) {
  return (
    <div role="tablist" aria-label={label} className={styles.tabs}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="tab"
          aria-selected={option.value === value}
          className={styles.tab}
          onClick={() => onChange(option.value)}
        >
          {option.label}
          {option.count !== undefined && <span className={styles.count}>{option.count}</span>}
        </button>
      ))}
    </div>
  );
}
