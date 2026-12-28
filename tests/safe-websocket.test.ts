import { afterEach, describe, expect, it, vi } from "vitest";
import { createSafeWebSocketConstructor, hasUsableWebSocket, WebSocketUnavailableError } from "../src/lib/safeWebSocket";

const NEW_OPERATOR_ERROR =
  "Failed to construct 'WebSocket': Please use the 'new' operator, this DOM object constructor cannot be called as a function.";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("createSafeWebSocketConstructor", () => {
  it("exposes the WebSocket ready-state constants", () => {
    const SafeWebSocket = createSafeWebSocketConstructor({});

    expect(SafeWebSocket.CONNECTING).toBe(0);
    expect(SafeWebSocket.OPEN).toBe(1);
    expect(SafeWebSocket.CLOSING).toBe(2);
    expect(SafeWebSocket.CLOSED).toBe(3);
  });

  it("does not create the hidden iframe before the fallback is needed", () => {
    const NativeWebSocket = function (this: unknown, url: string) {
      if (!new.target) throw new TypeError(NEW_OPERATOR_ERROR);
      return { url, native: true } as unknown as WebSocket;
    };
    const documentRef = { createElement: vi.fn(), body: { appendChild: vi.fn() } };
    const environment = { window: { WebSocket: NativeWebSocket }, document: documentRef };

    const SafeWebSocket = createSafeWebSocketConstructor(environment as unknown as Parameters<typeof createSafeWebSocketConstructor>[0]);
    expect(documentRef.createElement).not.toHaveBeenCalled();
    expect(hasUsableWebSocket(environment as unknown as Parameters<typeof hasUsableWebSocket>[0])).toBe(true);
    new SafeWebSocket("wss://example.test/live");

    expect(documentRef.createElement).not.toHaveBeenCalled();
  });

  it("builds sockets with new when window.WebSocket throws without new", () => {
    const NativeWebSocket = function (this: unknown, url: string) {
      if (!new.target) throw new TypeError(NEW_OPERATOR_ERROR);
      return { url, native: true } as unknown as WebSocket;
    };
    vi.stubGlobal("window", { WebSocket: NativeWebSocket });

    const SafeWebSocket = createSafeWebSocketConstructor();
    const socket = new SafeWebSocket("wss://example.test/live") as unknown as { url: string; native: boolean };

    expect(socket).toMatchObject({ url: "wss://example.test/live", native: true });
  });

  it("falls back to a hidden same-origin iframe when window.WebSocket is broken", () => {
    const frame = {
      style: { display: "" },
      setAttribute: vi.fn(),
      contentWindow: {
        WebSocket: function (this: unknown, url: string) {
          if (!new.target) throw new TypeError(NEW_OPERATOR_ERROR);
          return { url, fromIframe: true } as unknown as WebSocket;
        },
      },
    };
    const documentRef = {
      createElement: vi.fn(() => frame),
      body: { appendChild: vi.fn() },
    };
    const environment = {
      window: {
        WebSocket: function () {
          throw new TypeError(NEW_OPERATOR_ERROR);
        },
      },
      document: documentRef,
    };

    const SafeWebSocket = createSafeWebSocketConstructor(environment as unknown as Parameters<typeof createSafeWebSocketConstructor>[0]);
    const socket = new SafeWebSocket("wss://example.test/live") as unknown as { url: string; fromIframe: boolean };

    expect(socket).toMatchObject({ url: "wss://example.test/live", fromIframe: true });
    expect(frame.style.display).toBe("none");
    expect(frame.setAttribute).toHaveBeenCalledWith("aria-hidden", "true");
    expect(documentRef.body.appendChild).toHaveBeenCalledWith(frame);
  });

  it("throws WebSocketUnavailableError when no working WebSocket exists", () => {
    const environment = { window: { WebSocket: undefined } };
    const SafeWebSocket = createSafeWebSocketConstructor(environment);

    expect(() => new SafeWebSocket("wss://example.test/live")).toThrow(WebSocketUnavailableError);
  });
});
