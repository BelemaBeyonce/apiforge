import { test, expect } from "@playwright/test";
test("controlled functional assessment distinguishes correct and incorrect code and protects hidden cases", async ({
  page,
  request,
}) => {
  test.skip(
    process.env.RUN_CONTROLLED_TESTS !== "1",
    "Explicit controlled Docker environment required",
  );
  test.setTimeout(150000);
  await page.goto("/login");
  await page.getByLabel("Email address").fill("admin@example.com");
  await page
    .getByLabel("Password", { exact: true })
    .fill(process.env.E2E_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Welcome back, admin." }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Assessments", exact: true }).click();
  await page.getByRole("link", { name: "New assessment" }).click();
  await page
    .getByRole("combobox", { name: "Evaluation mode", exact: true })
    .selectOption("functional");
  await page
    .getByLabel("Title", { exact: true })
    .fill("Controlled even filtering");
  await page
    .getByLabel("Description", { exact: true })
    .fill("Return even numbers in their original order.");
  await page
    .getByLabel("Expected outcome", { exact: false })
    .fill("Private reference: preserve order and include zero.");
  await page.getByLabel("Required function name").fill("filter_even");
  const pairs = [
    [
      [1, 2, 3, 4, 5, 6],
      [2, 4, 6],
    ],
    [
      [-4, -3, 0, 7, 8],
      [-4, 0, 8],
    ],
    [[], []],
    [[1, 3, 5], []],
    [
      [2, 4, 6],
      [2, 4, 6],
    ],
  ];
  for (let i = 0; i < pairs.length; i++) {
    if (i)
      await page
        .getByRole("button", { name: "Add test case", exact: true })
        .click();
    await page
      .getByLabel("Test name", { exact: true })
      .nth(i)
      .fill(`Case ${i + 1}`);
    await page
      .getByLabel("Positional arguments (JSON array)", { exact: true })
      .nth(i)
      .fill(JSON.stringify([pairs[i][0]]));
    await page
      .getByLabel("Expected return value (JSON)", { exact: true })
      .nth(i)
      .fill(JSON.stringify(pairs[i][1]));
    if (i > 1) {
      await page
        .getByLabel("Test description", { exact: true })
        .nth(i)
        .fill(`HIDDEN-CASE-DETAIL-${i}`);
      await page
        .getByRole("combobox", { name: "Visibility", exact: true })
        .nth(i)
        .selectOption("hidden");
    }
  }
  await page.getByRole("button", { name: "Save assessment" }).click();
  await expect(
    page.getByRole("heading", {
      name: "Controlled even filtering",
      exact: true,
    }),
  ).toBeVisible();
  const taskId = Number(page.url().split("/").at(-1));
  await page.getByRole("link", { name: "Evaluate", exact: true }).click();
  const editor = page.getByRole("textbox", {
    name: "Assessment response editor",
  });
  await expect(editor).toBeVisible({ timeout: 30000 });
  await editor.press("ControlOrMeta+a");
  await editor.press("Backspace");
  await editor.fill(
    "def filter_even(numbers):\n    return [n for n in numbers if n % 2 == 0]",
  );
  await page
    .getByRole("button", { name: "Submit response", exact: true })
    .click();
  await expect(
    page.getByRole("progressbar", { name: "Score 100 out of 100" }),
  ).toBeVisible({ timeout: 60000 });
  await expect(
    page.getByText("5 of 5 tests passed.", { exact: false }),
  ).toBeVisible();
  await editor.press("ControlOrMeta+a");
  await editor.press("Backspace");
  await editor.fill("def filter_even(numbers):\n    return numbers");
  await page
    .getByRole("button", { name: "Submit response", exact: true })
    .click();
  await expect(
    page.getByRole("progressbar", { name: "Score 40 out of 100" }),
  ).toBeVisible({ timeout: 60000 });
  await expect(
    page.getByText("2 of 5 tests passed.", { exact: false }),
  ).toBeVisible();
  await page
    .getByRole("link", { name: "View full result & AI feedback" })
    .click();
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Evidence, not just a score." }),
  ).toBeVisible();
  await expect(
    page.getByRole("progressbar", { name: "Score 40 out of 100" }),
  ).toBeVisible();
  const adminLogin = await request.post(
    "http://127.0.0.1:8010/api/v1/auth/login",
    {
      data: { email: "admin@example.com", password: process.env.E2E_PASSWORD! },
    },
  );
  const adminHeaders = {
    Authorization: `Bearer ${(await adminLogin.json()).access_token}`,
  };
  expect(
    (
      await request.put(
        `http://127.0.0.1:8010/api/v1/tasks/${taskId}/access/4`,
        { headers: adminHeaders, data: { permission: "reader" } },
      )
    ).status(),
  ).toBe(200);
  const viewerLogin = await request.post(
    "http://127.0.0.1:8010/api/v1/auth/login",
    {
      data: {
        email: "viewer@example.com",
        password: process.env.E2E_PASSWORD!,
      },
    },
  );
  const viewerHeaders = {
    Authorization: `Bearer ${(await viewerLogin.json()).access_token}`,
  };
  const read = await request.get(
    `http://127.0.0.1:8010/api/v1/tasks/${taskId}`,
    { headers: viewerHeaders },
  );
  expect(read.status()).toBe(200);
  const readText = await read.text();
  expect(readText).not.toContain("Private reference:");
  expect(readText).not.toContain("HIDDEN-CASE-DETAIL");
  const task = JSON.parse(readText);
  expect(task.expected_outcome).toBeNull();
  expect(task.functional_assessment.test_cases).toHaveLength(2);
  const history = await request.get(
    `http://127.0.0.1:8010/api/v1/tasks/${taskId}/evaluations`,
    { headers: viewerHeaders },
  );
  expect(history.status()).toBe(200);
  const historyText = await history.text();
  expect(historyText).not.toContain("Private reference:");
  expect(historyText).not.toContain("HIDDEN-CASE-DETAIL");
  const results = JSON.parse(historyText).items;
  expect(results).toHaveLength(2);
  for (const result of results) {
    expect(result.response).toBeNull();
    expect(result.test_results).toHaveLength(5);
    for (const check of result.test_results) {
      if (check.visibility === "hidden") {
        expect(check).not.toHaveProperty("expected");
        expect(check).not.toHaveProperty("actual");
        expect(Object.keys(check).sort()).toEqual([
          "status",
          "visibility",
          "weight",
        ]);
      }
    }
  }
});
