import { useEffect, useState } from "react";
import { commands } from "../shared/api/commands";
import type { AppInfo } from "../shared/bindings/AppInfo";
import styles from "./App.module.css";

export function App() {
  const [info, setInfo] = useState<AppInfo | null>(null);

  useEffect(() => {
    let active = true;
    commands
      .appInfo()
      .then((value) => {
        if (active) setInfo(value);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className={styles.shell}>
      <header className={styles.header}>
        <span className={styles.brand}>Yugi-Draft</span>
        {info && <span className={styles.version}>v{info.version}</span>}
      </header>
      <main className={styles.main} />
    </div>
  );
}
