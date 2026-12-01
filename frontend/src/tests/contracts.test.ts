import { afterEach, describe, expect, it, vi } from "vitest";
import { api, ApiError, setToken } from "../services/api";
import { blankTask, taskSchema } from "../features/assessments/schema";
import { credentialsSchema } from "../features/auth/AuthPage";
const valid = {
  ...blankTask,
  title: "Sorting",
  description: "Explain sorting",
  expected_outcome: "A stable sequence",
  criteria: [{ ...blankTask.criteria[0], name: "sorted", reference: "sorted" }],
};
afterEach(() => vi.unstubAllGlobals());
describe("actual API client boundary", () => {
  it("uses bearer authorization and cancellation without persistent credentials", async () => {
    const signal = new AbortController().signal;
    const fetcher = vi.fn().mockResolvedValue(new Response('{"id":1}'));
    vi.stubGlobal("fetch", fetcher);
    setToken("sensitive-token", 60);
    await expect(api("/auth/me", { signal })).resolves.toEqual({ id: 1 });
    const init = fetcher.mock.calls[0][1];
    expect(init.headers.get("Authorization")).toBe("Bearer sensitive-token");
    expect(init.signal).toBe(signal);
    expect(init.credentials).toBe("omit");
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });
  it.each([400, 401, 403, 404, 409, 413, 422, 429, 500, 503])(
    "preserves HTTP %s and the structured request ID",
    async (status) => {
      vi.stubGlobal(
        "fetch",
        vi
          .fn()
          .mockResolvedValue(
            new Response(
              JSON.stringify({
                error: {
                  message: "Safe failure",
                  details: [
                    {
                      location: ["body", "title"],
                      message: "Required",
                      type: "missing",
                    },
                  ],
                  request_id: "request-123",
                },
              }),
              { status },
            ),
          ),
      );
      await expect(api("/tasks")).rejects.toMatchObject({
        status,
        message: "Safe failure",
        requestId: "request-123",
        details: [
          { location: ["body", "title"], message: "Required", type: "missing" },
        ],
      });
    },
  );
  it("clears the bearer token and signals session expiry on 401", async () => {
    const listener = vi.fn();
    window.addEventListener("apiforge:expired", listener);
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(new Response("{}", { status: 401 }))
      .mockResolvedValue(new Response("{}"));
    vi.stubGlobal("fetch", fetcher);
    setToken("expired");
    await expect(api("/auth/me")).rejects.toBeInstanceOf(ApiError);
    await api("/health");
    expect(listener).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[1][1].headers.has("Authorization")).toBe(false);
    window.removeEventListener("apiforge:expired", listener);
  });
  it("sanitizes non-JSON gateway failures", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response("<secret stacktrace>", { status: 503 }),
        ),
    );
    await expect(api("/ready")).rejects.toMatchObject({
      message: "Request failed (503). Please retry.",
    });
  });
  it("handles a 204 response without parsing JSON", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(null, { status: 204 })),
    );
    await expect(
      api("/tasks/1", { method: "DELETE" }),
    ).resolves.toBeUndefined();
  });
  it("distinguishes aborts from connectivity errors", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new DOMException("Aborted", "AbortError")),
    );
    await expect(api("/tasks")).rejects.toMatchObject({ name: "AbortError" });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("TLS secrets")));
    await expect(api("/tasks")).rejects.toMatchObject({
      status: 0,
      message:
        "Cannot reach APIForge. Check your connection and backend availability.",
    });
  });
});
describe("assessment validation", () => {
  it("accepts a supported complete rubric", () =>
    expect(taskSchema.safeParse(valid).success).toBe(true));
  it("rejects whitespace, missing category assignments, duplicate names and oversized regex", () => {
    for (const data of [
      { ...valid, title: "  " },
      { ...valid, categories: [{ name: "missing", weight: 1 }] },
      { ...valid, criteria: [valid.criteria[0], valid.criteria[0]] },
      {
        ...valid,
        criteria: [
          { ...valid.criteria[0], kind: "regex", reference: "a".repeat(513) },
        ],
      },
    ])
      expect(taskSchema.safeParse(data).success).toBe(false);
  });
  it("accepts supported Python concepts and rejects invented ones", () => {
    expect(
      taskSchema.safeParse({
        ...valid,
        python_assessment: {
          assignment_type: "function",
          syntax_check: true,
          required_concepts: ["functions"],
        },
      }).success,
    ).toBe(true);
    expect(
      taskSchema.safeParse({
        ...valid,
        python_assessment: {
          assignment_type: "function",
          syntax_check: true,
          required_concepts: ["execute"],
        },
      }).success,
    ).toBe(false);
  });
  it("enforces backend credential bounds", () => {
    expect(
      credentialsSchema.safeParse({ email: "bad", password: "short" }).success,
    ).toBe(false);
    expect(
      credentialsSchema.safeParse({
        email: "viewer@example.com",
        password: "a".repeat(129),
      }).success,
    ).toBe(false);
  });
});
