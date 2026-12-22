import * as Sentry from "@sentry/react";
import { ConvexReactClient } from "convex/react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { AppProviders } from "./auth/AuthBridge";
import "./styles.css";

const convexUrl = import.meta.env.VITE_CONVEX_URL as string | undefined;
const workosClientId = import.meta.env.VITE_WORKOS_CLIENT_ID as string | undefined;
const workosRedirectUri =
  (import.meta.env.VITE_WORKOS_REDIRECT_URI as string | undefined) ||
  `${window.location.origin}/callback`;
const sentryDsn = import.meta.env.VITE_SENTRY_DSN as string | undefined;

if (sentryDsn) {
  Sentry.init({
    dsn: sentryDsn,
    environment: import.meta.env.MODE,
    tracesSampleRate: 0.2,
  });
}

function MissingConvexConfig() {
  return (
    <div
      style={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 24,
      }}
    >
      <div className="pane" style={{ maxWidth: 520, padding: 24 }}>
        <h2 className="display" style={{ margin: "0 0 8px" }}>
          VITE_CONVEX_URL not set
        </h2>
        <p style={{ color: "var(--muted)", fontSize: 14, lineHeight: 1.5 }}>
          Run <code className="mono">npx convex dev</code> to generate{" "}
          <code className="mono">.env.local</code> with{" "}
          <code className="mono">VITE_CONVEX_URL</code>, then restart Vite.
        </p>
      </div>
    </div>
  );
}

const convex = convexUrl ? new ConvexReactClient(convexUrl) : null;

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {convex ? (
      <Sentry.ErrorBoundary
        fallback={
          <div style={{ padding: 32, color: "var(--ink)" }}>
            Broadcast desk encountered an unexpected error. Refresh to reconnect.
          </div>
        }
      >
        <AppProviders
          convex={convex}
          workosClientId={workosClientId}
          workosRedirectUri={workosRedirectUri}
        >
          <App />
        </AppProviders>
      </Sentry.ErrorBoundary>
    ) : (
      <MissingConvexConfig />
    )}
  </StrictMode>
);
