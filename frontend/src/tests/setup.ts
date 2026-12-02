import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";
import { setToken } from "../services/api";
afterEach(() => {
  cleanup();
  setToken(null);
  localStorage.clear();
  document.cookie = "af_csrf=; Max-Age=0; path=/";
});

// Node 24's Request and jsdom's AbortSignal belong to different realms. Router
// navigation here performs no network I/O; use a request without that DOM signal.
const NativeRequest = globalThis.Request;
class RouterTestRequest extends NativeRequest {
  constructor(input: RequestInfo | URL, init?: RequestInit) {
    super(input, init ? { ...init, signal: undefined } : init);
  }
}
globalThis.Request = RouterTestRequest;
