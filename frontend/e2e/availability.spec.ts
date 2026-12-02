import { test, expect } from "@playwright/test";
test("ordinary readers see public functional examples without an execution action", async ({
  page,
  request,
}) => {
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
    .fill("Functional availability demonstration");
  await page
    .getByLabel("Description", { exact: true })
    .fill("Implement a function that doubles a number.");
  await page
    .getByLabel("Expected outcome", { exact: false })
    .fill("PRIVATE-MANAGEMENT-REFERENCE");
  await page.getByLabel("Required function name").fill("double");
  await page
    .getByLabel("Positional arguments (JSON array)", { exact: true })
    .fill("[2]");
  await page
    .getByLabel("Expected return value (JSON)", { exact: true })
    .fill("4");
  await page.getByRole("button", { name: "Save assessment" }).click();
  await expect(
    page.getByRole("heading", {
      name: "Functional availability demonstration",
      exact: true,
    }),
  ).toBeVisible();
  const id = Number(page.url().split("/").at(-1));
  await page
    .getByLabel("Search accounts", { exact: true })
    .fill("viewer@example.com");
  await page
    .getByRole("combobox", { name: "Account", exact: true })
    .selectOption({ label: "viewer@example.com · viewer" });
  await page.getByRole("button", { name: "Grant access" }).click();
  await expect(page.getByText("Access saved", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /AD admin admin/ }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await page.getByLabel("Email address").fill("viewer@example.com");
  await page
    .getByLabel("Password", { exact: true })
    .fill(process.env.E2E_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Welcome back, viewer." }),
  ).toBeVisible();
  await page
    .getByRole("link", { name: "Evaluation workspace", exact: true })
    .click();
  await page.getByLabel("Select assessment").selectOption(String(id));
  await expect(
    page.getByRole("heading", {
      name: "Functional availability demonstration",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Submit response", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByText("Functional execution is unavailable for this account.", {
      exact: false,
    }),
  ).toBeVisible();
  await expect(page.getByText("PRIVATE-MANAGEMENT-REFERENCE")).toHaveCount(0);
  const login = await request.post("http://127.0.0.1:8010/api/v1/auth/login", {
    data: { email: "viewer@example.com", password: process.env.E2E_PASSWORD! },
  });
  const caps = await request.get("http://127.0.0.1:8010/api/v1/capabilities", {
    headers: { Authorization: `Bearer ${(await login.json()).access_token}` },
  });
  expect((await caps.json()).functional_execution).toBe(false);
});
