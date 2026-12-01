let token: string | null = null;
let expiryTimer: ReturnType<typeof setTimeout> | undefined;
export function setToken(value: string | null, expiresIn?: number) {
  token = value;
  clearTimeout(expiryTimer);
  if (value && expiresIn) expiryTimer = setTimeout(expire, expiresIn * 1000);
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
const base = (import.meta.env.VITE_API_BASE || "/api/v1").replace(/\/$/, "");
export async function api<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body) headers.set("Content-Type", "application/json");
  if (token) headers.set("Authorization", `Bearer ${token}`);
  let response: Response;
  try {
    response = await fetch(`${base}${path}`, {
      ...options,
      headers,
      credentials: "omit",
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
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    if (response.status === 401 && token) expire();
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
