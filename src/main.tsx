import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ConvexProvider, ConvexReactClient } from "convex/react";
import * as Sentry from "@sentry/react";
import "./index.css";
import App from "./App.tsx";
import { createSafeWebSocketConstructor, hasUsableWebSocket, LIVE_CONNECTION_BLOCKED_MESSAGE } from "./lib/safeWebSocket";

if (import.meta.env.VITE_SENTRY_DSN) {
  Sentry.init({
    dsn: import.meta.env.VITE_SENTRY_DSN,
    sendDefaultPii: false,
    tracesSampleRate: 0,
    replaysSessionSampleRate: 0,
    replaysOnErrorSampleRate: 0,
  } as Parameters<typeof Sentry.init>[0]);
}

const root = createRoot(document.getElementById("root")!);

if (!hasUsableWebSocket()) {
  root.render(
    <StrictMode>
      <main className="app-main">
        <h1>Readback</h1>
        <p>{LIVE_CONNECTION_BLOCKED_MESSAGE}</p>
      </main>
    </StrictMode>,
  );
} else {
  const convex = new ConvexReactClient(import.meta.env.VITE_CONVEX_URL as string, {
    webSocketConstructor: createSafeWebSocketConstructor(),
  });

  root.render(
    <StrictMode>
      <Sentry.ErrorBoundary fallback={<main className="app-main"><h1>Readback</h1><p>Something went wrong. Reload the page to try again.</p></main>}>
        <ConvexProvider client={convex}>
          <App />
        </ConvexProvider>
      </Sentry.ErrorBoundary>
    </StrictMode>,
  );
}
