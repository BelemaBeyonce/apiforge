import {
  test,
  expect,
  type Page,
  type APIRequestContext,
} from "@playwright/test";
const pageErrors = new WeakMap<Page, Error[]>();
test.beforeEach(({ page }) => {
  const errors: Error[] = [];
  pageErrors.set(page, errors);
  page.on("pageerror", (error) => errors.push(error));
});
test.afterEach(({ page }) => {
  expect(pageErrors.get(page)).toEqual([]);
});
const password = process.env.E2E_PASSWORD!;
async function login(page: Page, name = "admin") {
  await page.goto("/login");
  await page.getByLabel("Email address").fill(`${name}@example.com`);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: `Welcome back, ${name}.` }),
  ).toBeVisible();
}
async function signout(page: Page) {
  await page
    .getByRole("button", {
      name: new RegExp(`.*(admin|evaluator|reviewer|viewer).*`),
    })
    .last()
    .click();
  const completed = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/v1/auth/logout") &&
      response.request().method() === "POST",
  );
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  const response = await completed;
  expect(response.status()).toBe(204);
  await response.finished();
  await expect(page).toHaveURL(/\/login$/);
  await expect
    .poll(async () =>
      (await page.context().cookies()).some(
        (cookie) => cookie.name === "af_refresh",
      ),
    )
    .toBe(false);
}
async function token(request: APIRequestContext, name = "admin") {
  const res = await request.post("http://127.0.0.1:8010/api/v1/auth/login", {
    data: { email: `${name}@example.com`, password },
  });
  expect(res.ok()).toBeTruthy();
  return (await res.json()).access_token as string;
}
async function createTask(page: Page, title: string, python = false) {
  await page.getByRole("link", { name: "Assessments", exact: true }).click();
  await page.getByRole("link", { name: "New assessment" }).click();
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page
    .getByLabel("Description", { exact: true })
    .fill("Describe sorting and stability.");
  await page
    .getByLabel("Expected outcome", { exact: false })
    .fill("Discuss sorted and stability");
  await page.getByLabel("Name", { exact: true }).fill("sorted");
  await page.getByLabel("Reference", { exact: true }).fill("sorted");
  if (python) {
    await page
      .getByRole("combobox", { name: "Evaluation mode", exact: true })
      .selectOption("static");
    await page.getByLabel("Use Python syntax and concept evaluation").check();
    await page.getByLabel("functions", { exact: true }).check();
    await page.getByLabel("return statements", { exact: true }).check();
  }
  await page.getByRole("button", { name: "Save assessment" }).click();
  await expect(
    page.getByRole("heading", { name: title, exact: true }),
  ).toBeVisible();
  return Number(page.url().split("/").at(-1));
}
async function writeResponse(page: Page, response: string) {
  const input = page.getByRole("textbox", {
    name: "Assessment response editor",
  });
  await expect(input).toBeVisible({ timeout: 30000 });
  await input.press("ControlOrMeta+a");
  await input.press("Backspace");
  await input.fill(response);
}
async function submit(page: Page, response: string) {
  await writeResponse(page, response);
  await page
    .getByRole("button", { name: "Submit response", exact: true })
    .click();
  await expect(
    page.getByRole("link", { name: "View full result & AI feedback" }),
  ).toBeVisible();
}

test("registration, viewer permissions, reload and responsive navigation", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/app");
  await expect(page).toHaveURL(/\/login$/);
  await page.getByRole("link", { name: "Create an account" }).click();
  const email = `new-${Date.now()}@example.com`;
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: /Welcome back,/ }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Open navigation" }).click();
  await expect(
    page.getByRole("link", { name: "User management", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("link", { name: "Assessments", exact: true }).click();
  await expect(page.getByRole("link", { name: "New assessment" })).toHaveCount(
    0,
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.reload();
  await expect(page).toHaveURL(/\/app\/assessments$/);
  await expect(
    page.getByRole("heading", { name: "Assessments", exact: true }),
  ).toBeVisible();
});

test("complete assessment lifecycle, Monaco submissions, comparison, AI, user administration and archive", async ({
  page,
}) => {
  await login(page);
  const id = await createTask(page, `Sorting-${Date.now()}`);
  await page.getByRole("link", { name: "Edit", exact: true }).click();
  await page
    .getByLabel("Description", { exact: true })
    .fill("Explain sorted and stable ordering.");
  await page.getByRole("button", { name: "Save assessment" }).click();
  await expect(
    page.getByText(`ASSESSMENT #${id} / REVISION 2`, { exact: true }),
  ).toBeVisible();
  await page
    .getByLabel("Search accounts", { exact: true })
    .fill("reviewer@example.com");
  await page
    .getByRole("combobox", { name: "Account", exact: true })
    .selectOption({ label: "reviewer@example.com · evaluator" });
  await page
    .getByRole("combobox", { name: "Permission", exact: true })
    .selectOption("editor");
  await page.getByRole("button", { name: "Grant access" }).click();
  await expect(page.getByText("Access saved", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Evaluate", exact: true }).click();
  await submit(page, "sorted is stable");
  await page
    .getByRole("link", { name: "View full result & AI feedback" })
    .click();
  await expect(
    page.getByRole("progressbar", { name: "Score 100 out of 100" }),
  ).toBeVisible();
  await expect(
    page.getByText("Reference matched", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("checkbox", { name: /I consent/ }),
  ).not.toBeChecked();
  await page.getByRole("button", { name: "Request AI feedback" }).click();
  await expect(page.getByText(/Synthetic development mock/)).toBeVisible();
  await expect(
    page.getByText(
      "A different authorized evaluator must review your request.",
    ),
  ).toBeVisible();
  const evaluationId = Number(page.url().split("/").at(-1));
  await page.getByRole("link", { name: "Assessments", exact: true }).click();
  await page.getByRole("link", { name: /^Sorting-/, exact: false }).click();
  await page.getByRole("link", { name: "Evaluate", exact: true }).click();
  await submit(page, "No matching token");
  await page
    .getByRole("link", { name: "View full result & AI feedback" })
    .click();
  await expect(
    page.getByRole("progressbar", { name: "Score 0 out of 100" }),
  ).toBeVisible();
  await page
    .getByRole("link", { name: "Assessment history", exact: true })
    .click();
  await page
    .getByRole("checkbox", { name: /Compare evaluation/ })
    .nth(0)
    .check();
  await page
    .getByRole("checkbox", { name: /Compare evaluation/ })
    .nth(1)
    .check();
  await page
    .getByRole("link", { name: "Compare selected evaluations" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Compare evaluations", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Same rubric: true")).toBeVisible();
  // Navigate through the SPA so the deliberately memory-only session remains intact.
  await page
    .getByRole("link", { name: "User management", exact: true })
    .click();
  const viewer = page
    .getByRole("row")
    .filter({ has: page.getByText("viewer@example.com", { exact: true }) });
  await viewer.getByRole("button", { name: "Manage" }).click();
  await page
    .getByRole("combobox", { name: "Account role" })
    .selectOption("evaluator");
  await page.getByRole("button", { name: "Save account" }).click();
  await expect(viewer).toContainText("evaluator");
  await viewer.getByRole("button", { name: "Manage" }).click();
  await page
    .getByRole("combobox", { name: "Account role" })
    .selectOption("viewer");
  await page.getByLabel("Account active").uncheck();
  await page.getByRole("button", { name: "Save account" }).click();
  await expect(viewer).toContainText("Inactive");
  await signout(page);
  await login(page, "reviewer");
  await page
    .getByRole("link", { name: "Evaluation history", exact: true })
    .click();
  await page.getByLabel("Select assessment").selectOption(String(id));
  await page
    .getByRole("link", { name: `Evaluation #${evaluationId}`, exact: true })
    .click();
  await page.getByRole("button", { name: "Accept feedback" }).click();
  await page
    .getByLabel("Review notes")
    .fill(
      "Independent review of the integration mock. No semantic judgment claimed.",
    );
  await page.getByRole("button", { name: "Submit human review" }).click();
  await expect(page.getByText("accepted", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Assessments", exact: true }).click();
  await page.getByRole("link", { name: /^Sorting-/ }).click();
  await page.getByRole("button", { name: "Archive", exact: true }).click();
  await page.getByRole("button", { name: "Confirm archive" }).click();
  await expect(page.getByText("Archived", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "View evaluation history" }).click();
  await expect(
    page.getByRole("link", {
      name: `Evaluation #${evaluationId}`,
      exact: true,
    }),
  ).toBeVisible();
});

test("Python static evaluation, unsaved navigation, resize, reset and rejected independent AI review", async ({
  page,
}) => {
  await login(page, "evaluator");
  const id = await createTask(page, `Python-${Date.now()}`, true);
  await page
    .getByLabel("Search accounts", { exact: true })
    .fill("reviewer@example.com");
  await page
    .getByRole("combobox", { name: "Account", exact: true })
    .selectOption({ label: "reviewer@example.com · evaluator" });
  await page
    .getByRole("combobox", { name: "Permission", exact: true })
    .selectOption("editor");
  await page.getByRole("button", { name: "Grant access" }).click();
  await expect(page.getByText("Access saved", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Evaluate", exact: true }).click();
  await writeResponse(page, "def broken(:");
  await page.getByRole("link", { name: "Assessments", exact: true }).click();
  await expect(
    page.getByRole("dialog", { name: "Leave with unsaved changes?" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Keep editing" }).click();
  await page.getByRole("separator").focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("separator")).toHaveAttribute(
    "aria-valuenow",
    "40",
  );
  await page.getByRole("button", { name: "Reset", exact: true }).click();
  await page.getByRole("button", { name: "Clear response" }).click();
  await submit(page, "def answer():\n    return 42");
  await page
    .getByRole("link", { name: "View full result & AI feedback" })
    .click();
  await expect(page.getByText("Valid Python syntax")).toBeVisible();
  await expect(
    page.getByText("Required concept 'functions' detected"),
  ).toBeVisible();
  await page.getByRole("checkbox", { name: /I consent/ }).check();
  await page.getByRole("button", { name: "Request AI feedback" }).click();
  await expect(page.getByText(/Synthetic development mock/)).toBeVisible();
  const evaluationId = Number(page.url().split("/").at(-1));
  await signout(page);
  await login(page, "reviewer");
  await page
    .getByRole("link", { name: "Evaluation history", exact: true })
    .click();
  await page.getByLabel("Select assessment").selectOption(String(id));
  await page
    .getByRole("link", { name: `Evaluation #${evaluationId}`, exact: true })
    .click();
  await page.getByRole("button", { name: "Reject feedback" }).click();
  await page
    .getByLabel("Review notes")
    .fill("Synthetic mock is unsuitable for semantic evaluation.");
  await page.getByRole("button", { name: "Submit human review" }).click();
  await expect(page.getByText("rejected", { exact: true })).toBeVisible();
});

test("stale revision conflict, real validation errors and resource isolation", async ({
  page,
  request,
}) => {
  await login(page, "evaluator");
  const id = await createTask(page, `Conflict-${Date.now()}`);
  await page.getByRole("link", { name: "Edit", exact: true }).click();
  const evaluatorToken = await token(request, "evaluator");
  const headers = { Authorization: `Bearer ${evaluatorToken}` };
  const existing = await (
    await request.get(`http://127.0.0.1:8010/api/v1/tasks/${id}`, { headers })
  ).json();
  const {
    title,
    language,
    difficulty,
    expected_outcome,
    criteria,
    categories,
    python_assessment,
  } = existing;
  const changed = await request.put(
    `http://127.0.0.1:8010/api/v1/tasks/${id}`,
    {
      headers,
      data: {
        title,
        description: "Concurrent update",
        language,
        difficulty,
        expected_outcome,
        criteria,
        categories,
        python_assessment,
        expected_revision: existing.revision,
      },
    },
  );
  expect(changed.status()).toBe(200);
  await page.getByRole("button", { name: "Save assessment" }).click();
  await expect(page.getByRole("alert")).toContainText("Task revision conflict");
  await page.getByRole("button", { name: "Reload latest revision" }).click();
  await page
    .getByRole("button", { name: "Discard changes and reload" })
    .click();
  await expect(page.getByLabel("Description", { exact: true })).toHaveValue(
    "Concurrent update",
  );
  const invalid = await request.post("http://127.0.0.1:8010/api/v1/tasks", {
    headers,
    data: { title: "" },
  });
  expect(invalid.status()).toBe(422);
  expect((await invalid.json()).error.details.length).toBeGreaterThan(0);
  const reviewerToken = await token(request, "reviewer");
  const hidden = await request.get(`http://127.0.0.1:8010/api/v1/tasks/${id}`, {
    headers: { Authorization: `Bearer ${reviewerToken}` },
  });
  expect(hidden.status()).toBe(404);
  await signout(page);
  await login(page, "reviewer");
  await page.getByRole("link", { name: "Assessments", exact: true }).click();
  await expect(
    page.getByRole("link", { name: title, exact: true }),
  ).toHaveCount(0);
});

test("read-only shared access stays enforced by the real backend", async ({
  page,
  request,
}) => {
  const adminToken = await token(request);
  const headers = { Authorization: `Bearer ${adminToken}` };
  const activated = await request.put("http://127.0.0.1:8010/api/v1/users/4", {
    headers,
    data: { role: "viewer", is_active: true },
  });
  expect(activated.ok()).toBeTruthy();
  const created = await request.post("http://127.0.0.1:8010/api/v1/tasks", {
    headers,
    data: {
      title: `Read-only-${Date.now()}`,
      description: "Readable task",
      language: "python",
      difficulty: "easy",
      expected_outcome: "sorted",
      criteria: [{ name: "sorted", kind: "contains", reference: "sorted" }],
    },
  });
  expect(created.status()).toBe(201);
  const task = await created.json();
  expect(
    (
      await request.put(
        `http://127.0.0.1:8010/api/v1/tasks/${task.id}/access/4`,
        { headers, data: { permission: "editor" } },
      )
    ).ok(),
  ).toBeTruthy();
  await login(page, "viewer");
  await page.getByRole("link", { name: "Assessments", exact: true }).click();
  await page.getByRole("link", { name: task.title, exact: true }).click();
  await expect(
    page.getByRole("link", { name: "Evaluate", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "Edit", exact: true }),
  ).toHaveCount(0);
  const viewerToken = await token(request, "viewer");
  const viewerHeaders = { Authorization: `Bearer ${viewerToken}` };
  expect(
    (
      await request.post(
        `http://127.0.0.1:8010/api/v1/tasks/${task.id}/evaluations`,
        { headers: viewerHeaders, data: { response: "sorted" } },
      )
    ).status(),
  ).toBe(403);
  expect(
    (
      await request.get("http://127.0.0.1:8010/api/v1/users", {
        headers: viewerHeaders,
      })
    ).status(),
  ).toBe(403);
});

test("restored sessions coordinate refresh across tabs and revoke on sign-out", async ({
  page,
  context,
  request,
}) => {
  const loginResponse = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/v1/auth/login") &&
      response.status() === 200,
  );
  await login(page, "admin");
  const bearer = (await (await loginResponse).json()).access_token as string;
  const second = await context.newPage();
  await second.goto("/app");
  await expect(
    second.getByRole("heading", { name: "Welcome back, admin." }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Welcome back, admin." }),
  ).toBeVisible();
  expect(
    (
      await request.get("http://127.0.0.1:8010/api/v1/auth/me", {
        headers: { Authorization: `Bearer ${bearer}` },
      })
    ).status(),
  ).toBe(200);
  const priorCookies = await context.cookies();
  const refreshCookie = priorCookies.find(
    (cookie) => cookie.name === "af_refresh",
  )!.value;
  const csrf = priorCookies.find((cookie) => cookie.name === "af_csrf")!.value;
  // Make the old UI-navigation/server-completion race deterministic.
  await page.route("**/api/v1/auth/logout", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 500));
    await route.continue();
  });
  await signout(page);
  await expect(second).toHaveURL(/\/login$/);
  const cookies = await context.cookies();
  expect(cookies.some((cookie) => cookie.name === "af_refresh")).toBe(false);
  const refresh = await request.post(
    "http://127.0.0.1:8010/api/v1/auth/refresh",
    {
      headers: {
        Cookie: `af_refresh=${refreshCookie}; af_csrf=${csrf}`,
        "X-CSRF-Token": csrf,
      },
    },
  );
  expect(refresh.status()).toBe(401);
  expect(
    (
      await request.get("http://127.0.0.1:8010/api/v1/auth/me", {
        headers: { Authorization: `Bearer ${bearer}` },
      })
    ).status(),
  ).toBe(401);
  await second.close();
});
