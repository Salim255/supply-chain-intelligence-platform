import { expect, test } from "@playwright/test";
import { adminCredentials, login } from "./support";

test.describe("Authentication in the browser", () => {
  test("redirects unauthenticated users to the login page and back after sign-in", async ({
    page,
  }) => {
    await page.goto("/admin/users");
    await expect(page).toHaveURL(/\/login\?returnUrl=%2Fadmin%2Fusers/);
    const { email, password } = adminCredentials();
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/admin\/users$/);
    await expect(
      page.getByRole("heading", { name: "Users", level: 1 }),
    ).toBeVisible();
  });

  test("shows a generic error for invalid credentials and validates the form", async ({
    page,
  }) => {
    await page.goto("/login");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByText("Email is required.")).toBeVisible();
    await page.getByLabel("Email address").fill("nobody@example.test");
    await page.getByLabel("Password", { exact: true }).fill("Wrong-password-1");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByTestId("login-error")).toHaveText(
      /Invalid email or password/,
    );
    await expect(page).toHaveURL(/\/login/);
  });

  test("toggles password visibility", async ({ page }) => {
    await page.goto("/login");
    const password = page.getByLabel("Password", { exact: true });
    await password.fill("secret-value-1");
    await expect(password).toHaveAttribute("type", "password");
    await page.getByRole("button", { name: "Show password" }).click();
    await expect(password).toHaveAttribute("type", "text");
  });

  test("restores the session after a reload, keeps tokens out of storage, and logs out", async ({
    page,
    context,
  }) => {
    const { email, password } = adminCredentials();
    await login(page, email, password);
    await page.reload();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByTestId("user-menu")).toBeVisible();

    const storage = await page.evaluate(() =>
      JSON.stringify({ ...localStorage, ...sessionStorage }),
    );
    expect(storage).not.toMatch(/scip_session|token/i);
    const session = (await context.cookies()).find(
      (c) => c.name === "scip_session",
    );
    expect(session?.httpOnly).toBe(true);
    expect(await page.evaluate(() => document.cookie)).not.toContain(
      "scip_session",
    );

    // An authenticated user visiting /login is sent to the dashboard.
    await page.goto("/login");
    await expect(page).toHaveURL(/\/dashboard$/);

    await page.getByTestId("user-menu").click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login$/);
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login/);
  });

  test("switches between light and dark themes", async ({ page }) => {
    await page.goto("/login");
    const html = page.locator("html");
    const before = await html.getAttribute("data-theme");
    await page
      .getByRole("button", { name: /Switch to (dark|light) theme/ })
      .click();
    await expect(html).not.toHaveAttribute("data-theme", before ?? "");
  });
});
