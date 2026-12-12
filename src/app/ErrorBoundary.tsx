import { Component, type ErrorInfo, type ReactNode } from "react";
import { i18n } from "../shared/i18n";
import styles from "./ErrorBoundary.module.css";

type State = { error: Error | null };

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(error, info.componentStack);
  }

  override render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <main className={styles.screen} role="alert">
        <h1>{i18n.t("crash.title")}</h1>
        <p>{i18n.t("crash.body")}</p>
        <pre>{error.message}</pre>
        <button type="button" onClick={() => window.location.reload()}>
          {i18n.t("crash.reload")}
        </button>
      </main>
    );
  }
}
