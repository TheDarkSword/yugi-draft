import styles from "./controls.module.css";

type Props = { value: number; min?: number; label: string; onChange: (value: number) => void };

export function NumberField({ value, min = 0, label, onChange }: Props) {
  const set = (next: number) => onChange(Math.max(min, next));
  return (
    <div className={styles.number}>
      <button
        type="button"
        className={styles.step}
        aria-label={`${label} −`}
        onClick={() => set(value - 1)}
        disabled={value <= min}
      >
        −
      </button>
      <input
        className={styles.numberInput}
        inputMode="numeric"
        aria-label={label}
        value={value}
        onChange={(event) => {
          const parsed = Number.parseInt(event.target.value.replace(/\D/g, ""), 10);
          set(Number.isNaN(parsed) ? min : parsed);
        }}
      />
      <button
        type="button"
        className={styles.step}
        aria-label={`${label} +`}
        onClick={() => set(value + 1)}
      >
        +
      </button>
    </div>
  );
}
