export const LIVE_CONNECTION_BLOCKED_MESSAGE =
  "This browser blocked the live connection. Open Readback in Chrome or Safari.";

export class WebSocketUnavailableError extends Error {
  constructor() {
    super(LIVE_CONNECTION_BLOCKED_MESSAGE);
    this.name = "WebSocketUnavailableError";
  }
}

type WebSocketEnvironment = {
  window?: { WebSocket?: unknown };
  document?: {
    createElement(tagName: "iframe"): HTMLIFrameElement;
    body?: HTMLElement | null;
    documentElement?: HTMLElement | null;
  };
};

const fallbackFrames = new WeakMap<object, HTMLIFrameElement>();

function defaultEnvironment(): WebSocketEnvironment {
  const environment: WebSocketEnvironment = {};
  if (typeof window !== "undefined") environment.window = window;
  if (typeof document !== "undefined") environment.document = document;
  return environment;
}

function isConstructor(value: unknown): value is typeof WebSocket {
  return typeof value === "function";
}

function isNewOperatorWebSocketError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as { name?: unknown; message?: unknown };
  const name = typeof candidate.name === "string" ? candidate.name : "";
  const message = typeof candidate.message === "string" ? candidate.message : "";
  return (
    name === "TypeError" &&
    /Please use the ['"]?new['"]? operator|cannot be called as a function|is not a constructor/i.test(message)
  );
}

function iframeWebSocketConstructor(environment: WebSocketEnvironment): typeof WebSocket | null {
  const documentRef = environment.document;
  if (!documentRef) return null;
  try {
    let frame = fallbackFrames.get(documentRef);
    if (!frame) {
      frame = documentRef.createElement("iframe");
      frame.setAttribute("aria-hidden", "true");
      frame.setAttribute("tabindex", "-1");
      frame.style.display = "none";
      (documentRef.body ?? documentRef.documentElement)?.appendChild(frame);
      fallbackFrames.set(documentRef, frame);
    }
    const candidate = (frame.contentWindow as unknown as { WebSocket?: unknown } | null)?.WebSocket;
    return isConstructor(candidate) ? candidate : null;
  } catch {
    return null;
  }
}

function constructSocket(
  constructor: typeof WebSocket,
  url: string | URL,
  protocols?: string | string[],
): WebSocket {
  return protocols === undefined ? new constructor(url) : new constructor(url, protocols);
}

export function createSafeWebSocketConstructor(environment?: WebSocketEnvironment): typeof WebSocket {
  let iframeConstructor: typeof WebSocket | null | undefined;
  let useIframe = false;

  function SafeWebSocket(url: string | URL, protocols?: string | string[]): WebSocket {
    const currentEnvironment = environment ?? defaultEnvironment();
    const windowConstructor = currentEnvironment.window?.WebSocket;
    if (!useIframe && isConstructor(windowConstructor)) {
      try {
        return constructSocket(windowConstructor, url, protocols);
      } catch (error) {
        if (!isNewOperatorWebSocketError(error)) throw error;
        useIframe = true;
      }
    }
    if (iframeConstructor === undefined) {
      iframeConstructor = iframeWebSocketConstructor(currentEnvironment);
    }
    if (!iframeConstructor) throw new WebSocketUnavailableError();
    try {
      return constructSocket(iframeConstructor, url, protocols);
    } catch (error) {
      if (isNewOperatorWebSocketError(error)) throw new WebSocketUnavailableError();
      throw error;
    }
  }

  Object.assign(SafeWebSocket, { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 });
  return SafeWebSocket as unknown as typeof WebSocket;
}

function canConstruct(constructor: typeof WebSocket): boolean {
  try {
    const socket = constructSocket(constructor, "not-a-websocket-url");
    try {
      socket.close();
    } catch {
      // The probe socket is already gone.
    }
    return true;
  } catch (error) {
    return !isNewOperatorWebSocketError(error);
  }
}

export function hasUsableWebSocket(environment?: WebSocketEnvironment): boolean {
  const currentEnvironment = environment ?? defaultEnvironment();
  const windowConstructor = currentEnvironment.window?.WebSocket;
  if (isConstructor(windowConstructor) && canConstruct(windowConstructor)) return true;
  const iframeConstructor = iframeWebSocketConstructor(currentEnvironment);
  return iframeConstructor !== null && canConstruct(iframeConstructor);
}
