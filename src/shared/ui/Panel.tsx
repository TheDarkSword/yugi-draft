import type { ReactNode } from "react";
import styles from "./Panel.module.css";

type Props = {
  title?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string | undefined;
  tutorial?: string;
};

export function Panel({ title, actions, children, className, tutorial }: Props) {
  return (
    <section
      className={[styles.panel, className].filter(Boolean).join(" ")}
      data-tutorial={tutorial}
    >
      {(title || actions) && (
        <header className={styles.header}>
          {title && <h2 className={styles.title}>{title}</h2>}
          {actions}
        </header>
      )}
      {children}
    </section>
  );
}

export function Columns({ children }: { children: ReactNode }) {
  return <div className={styles.columns}>{children}</div>;
}

export function Stat({ value, label }: { value: ReactNode; label: string }) {
  return (
    <div className={styles.stat}>
      <span className={styles.statValue}>{value}</span>
      <span className={styles.statLabel}>{label}</span>
    </div>
  );
}
