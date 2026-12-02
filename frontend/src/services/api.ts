let token: string | null = null;
let authEpoch = 0;
let expiryTimer: ReturnType<typeof setTimeout> | undefined;
let refreshing: Promise<void> | null = null;
let operationQueue: Promise<void> = Promise.resolve();
const base = (import.meta.env.VITE_API_BASE || "/api/v1").replace(/\/$/, "");
export function csrfToken() {
  return (
    document.cookie
      .split("; ")
      .find((value) => value.startsWith("af_csrf="))
      ?.slice(8) || ""
  );
}
export function setToken(value: string | null, expiresIn?: number) {
  authEpoch++;
  token = value;
  clearTimeout(expiryTimer);
  const generation = authEpoch;
  if (value && expiresIn)
    expiryTimer = setTimeout(
      () => {
        void refreshSession().catch(() => {
          if (generation === authEpoch) expire();
        });
      },
      Math.max(1, expiresIn - 20) * 1000,
    );
}
export function authGeneration() {
  return authEpoch;
}
export function expire() {
  setToken(null);
  window.dispatchEvent(new Event("apiforge:expired"));
}
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public details: {
      location: (string | number)[];
      message: string;
      type: string;
    }[] = [],
    public requestId?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}
export function sessionOperation(work: () => Promise<void>): Promise<void> {
  const queued = operationQueue
    .catch(() => undefined)
    .then(() =>
      navigator.locks
        ? navigator.locks
            .request("apiforge-session", work)
            .then(() => undefined)
        : work(),
    );
  operationQueue = queued.catch(() => undefined);
  return queued;
}
async function refreshRequest(epoch: number) {
  if (epoch !== authEpoch)
    throw new ApiError(401, "Session changed before refresh.");
  const csrf = csrfToken();
  if (!csrf) throw new ApiError(401, "Please sign in again.");
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await fetch(base + "/auth/refresh", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: { "X-CSRF-Token": csrfToken() },
    });
    if (response.status === 409 && attempt === 0) {
      await new Promise((resolve) => setTimeout(resolve, 250));
      continue;
    }
    if (!response.ok)
      throw new ApiError(
        response.status,
        "Session expired. Please sign in again.",
      );
    const result = (await response.json()) as {
      access_token: string;
      expires_in: number;
    };
    if (epoch !== authEpoch)
      throw new ApiError(401, "Session changed during refresh.");
    setToken(result.access_token, result.expires_in);
    window.dispatchEvent(new Event("apiforge:refreshed"));
    return;
  }
}
export function refreshSession(): Promise<void> {
  if (!refreshing) {
    const epoch = authEpoch;
    const request = sessionOperation(() => refreshRequest(epoch));
    refreshing = request.finally(() => {
      refreshing = null;
    });
  }
  return refreshing!;
}
export async function api<T>(
  path: string,
  options: RequestInit = {},
  retried = false,
): Promise<T> {
  const requestGeneration = authEpoch;
  const headers = new Headers(options.headers);
  if (options.body) headers.set("Content-Type", "application/json");
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (options.method && options.method !== "GET" && csrfToken())
    headers.set("X-CSRF-Token", csrfToken());
  let response: Response;
  try {
    response = await fetch(`${base}${path}`, {
      ...options,
      headers,
      credentials: "same-origin",
      cache: "no-store",
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError")
      throw error;
    throw new ApiError(
      0,
      "Cannot reach APIForge. Check your connection and backend availability.",
    );
  }
  if (
    response.status === 401 &&
    token &&
    !retried &&
    !path.startsWith("/auth/")
  ) {
    let restored = false;
    try {
      await refreshSession();
      restored = true;
    } catch {
      if (requestGeneration === authEpoch) expire();
    }
    if (restored) return api<T>(path, options, true);
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    if (response.status === 401 && token && requestGeneration === authEpoch)
      expire();
    throw new ApiError(
      response.status,
      body?.error?.message ||
        `Request failed (${response.status}). Please retry.`,
      body?.error?.details || [],
      body?.error?.request_id ||
        response.headers.get("X-Request-ID") ||
        undefined,
    );
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}
export const json = (data: unknown) => JSON.stringify(data);
