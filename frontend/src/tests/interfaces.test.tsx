import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SessionProvider } from "../features/auth/session";
import { AuthPage } from "../features/auth/AuthPage";
import { Shell } from "../components/layout/Shell";
import { Preferences } from "../lib/preferences";
import { ErrorState, FeedbackList, Score } from "../components/shared";
import { ApiError, expire } from "../services/api";
import { Modal } from "../components/ui/dialog";
function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status });
}
function app(initial: string, role = "viewer") {
  const cache = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  cache.setQueryData(["private"], "prior user records");
  const fetcher = vi.fn(async (url: string) =>
    url.endsWith("/auth/me")
      ? response({ id: 1, email: "user@example.com", role, is_active: true })
      : url.endsWith("/auth/register")
        ? response({ id: 2 }, 201)
        : response({ access_token: "test-token", expires_in: 1800 }),
  );
  vi.stubGlobal("fetch", fetcher);
  const router = createMemoryRouter(
    [
      { path: "/login", element: <AuthPage /> },
      { path: "/register", element: <AuthPage register /> },
      {
        path: "/app",
        element: <Shell />,
        children: [{ index: true, element: <h1>Private overview</h1> }],
      },
    ],
    { initialEntries: [initial] },
  );
  render(
    <QueryClientProvider client={cache}>
      <Preferences>
        <SessionProvider>
          <RouterProvider router={router} />
        </SessionProvider>
      </Preferences>
    </QueryClientProvider>,
  );
  return { cache, fetcher };
}
async function fillCredentials() {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText("Email address"), "user@example.com");
  await user.type(screen.getByLabelText("Password"), "a-secure-test-password");
  return user;
}
describe("session interfaces", () => {
  it("protects the authenticated shell", async () => {
    app("/app");
    expect(
      await screen.findByRole("heading", { name: "Welcome back" }),
    ).toBeInTheDocument();
  });
  it.each(["viewer", "evaluator", "admin"])(
    "logs in with %s navigation, clears cache, expires, and redirects",
    async (role) => {
      const { cache } = app("/login", role);
      const user = await fillCredentials();
      await user.click(screen.getByRole("button", { name: "Sign in" }));
      expect(
        await screen.findByRole("heading", { name: "Private overview" }),
      ).toBeInTheDocument();
      expect(cache.getQueryData(["private"])).toBeUndefined();
      expect(!!screen.queryByRole("link", { name: "User management" })).toBe(
        role === "admin",
      );
      act(() => expire());
      expect(
        await screen.findByRole("heading", { name: "Welcome back" }),
      ).toBeInTheDocument();
    },
  );
  it("registers without sending a chosen role", async () => {
    const { fetcher } = app("/register");
    const user = await fillCredentials();
    await user.click(screen.getByRole("button", { name: "Create account" }));
    expect(
      await screen.findByRole("heading", { name: "Welcome back" }),
    ).toBeInTheDocument();
    const call = fetcher.mock.calls.find((c) =>
      c[0].endsWith("/auth/register"),
    );
    expect(call).toBeDefined();
    expect(
      JSON.parse((call as unknown as [string, RequestInit])[1].body as string),
    ).toEqual({
      email: "user@example.com",
      password: "a-secure-test-password",
    });
  });
  it("signs out through the profile menu", async () => {
    app("/login");
    const user = await fillCredentials();
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    await screen.findByRole("heading", { name: "Private overview" });
    await user.click(screen.getByRole("button", { name: /US user/ }));
    await user.click(await screen.findByRole("menuitem", { name: /Sign out/ }));
    expect(
      await screen.findByRole("heading", { name: "Welcome back" }),
    ).toBeInTheDocument();
  });
  it("validates credentials before making requests", async () => {
    const { fetcher } = app("/login");
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Email address"), "user@example.com");
    await user.type(screen.getByLabelText("Password"), "short");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(
      await screen.findByText("Use at least 12 characters."),
    ).toBeInTheDocument();
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("renders a structured authentication failure", async () => {
    const { fetcher } = app("/login");
    fetcher.mockImplementation(async () =>
      response(
        {
          error: {
            message: "Invalid email or password",
            details: [],
            request_id: "abc",
          },
        },
        401,
      ),
    );
    const user = await fillCredentials();
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Invalid email or password",
    );
  });
});
describe("accessible result and error primitives", () => {
  it("renders actual feedback and score without generated explanations", () => {
    render(
      <>
        <Score value={40} />
        <FeedbackList
          feedback={[
            {
              criterion: "Python Syntax",
              passed: false,
              earned_weight: 0,
              possible_weight: 40,
              message: "invalid syntax",
              category: "syntax",
              reason: "syntax_error",
              contribution: 0,
            },
          ]}
        />
      </>,
    );
    expect(screen.getByRole("progressbar")).toHaveAttribute("value", "40");
    expect(screen.getByText("invalid syntax")).toBeInTheDocument();
    expect(screen.getByText("Python Syntax")).toBeInTheDocument();
  });
  it("renders validation paths, status, and correlation ID", () => {
    render(
      <ErrorState
        error={
          new ApiError(
            422,
            "Invalid",
            [
              {
                location: ["body", "title"],
                message: "Required",
                type: "missing",
              },
            ],
            "trace",
          )
        }
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "body.title — Required",
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Request trace");
  });
  it("traps a dialog with accessible labels and escape dismissal", async () => {
    const close = vi.fn();
    render(
      <Modal
        open
        onOpenChange={close}
        title="Review"
        description="Review independently"
      >
        <button>Confirm</button>
      </Modal>,
    );
    expect(
      screen.getByRole("dialog", { name: "Review" }),
    ).toHaveAccessibleDescription("Review independently");
    await userEvent.setup().keyboard("{Escape}");
    await waitFor(() => expect(close).toHaveBeenCalledWith(false));
  });
});
