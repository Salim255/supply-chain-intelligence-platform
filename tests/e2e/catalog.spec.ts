import { expect, test } from "@playwright/test";
import { adminCredentials, login } from "./support";

/**
 * Catalog master data through the real UI and API: product with SKU, supplier
 * with a priced catalog entry, warehouse with a nested location hierarchy.
 */
test.describe("catalog master data", () => {
  const run = Date.now().toString(36).toUpperCase();
  const sku = `E2E-${run}`;

  test.beforeEach(async ({ page }) => {
    const { email, password } = adminCredentials();
    await login(page, email, password);
  });

  test("create a product with a SKU, a supplier offering it and a warehouse with locations", async ({
    page,
  }) => {
    // Product + first SKU
    await page.goto("/products");
    await page.getByRole("button", { name: "New product" }).click();
    await page.getByLabel("Product name").fill(`E2E Widget ${run}`);
    await page.getByLabel("SKU code").fill(sku);
    await page.getByLabel("SKU name").fill("Standard");
    await page.getByRole("button", { name: "Create product" }).click();
    await expect(page).toHaveURL(/\/products\/[0-9a-f-]{36}$/);
    await expect(
      page.getByRole("heading", { name: `E2E Widget ${run}` }),
    ).toBeVisible();
    await expect(page.getByText(sku).first()).toBeVisible();

    // Duplicate SKU is rejected with a readable error
    await page.goto("/products");
    await page.getByRole("button", { name: "New product" }).click();
    await page.getByLabel("Product name").fill(`E2E Duplicate ${run}`);
    await page.getByLabel("SKU code").fill(sku.toLowerCase());
    await page.getByLabel("SKU name").fill("Duplicate");
    await page.getByRole("button", { name: "Create product" }).click();
    await expect(
      page.getByRole("alert").filter({ hasText: /already exists/i }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Cancel" }).click();

    // Supplier + catalog entry
    await page.goto("/suppliers");
    await page.getByRole("button", { name: "New supplier" }).click();
    await page.getByLabel("Code", { exact: true }).fill(`SUP-${run}`);
    await page.getByLabel("Name", { exact: true }).fill(`E2E Supplies ${run}`);
    await page.getByLabel("Email").fill("orders@supplier.example");
    await page.getByRole("button", { name: "Create supplier" }).click();
    await expect(page).toHaveURL(/\/suppliers\/[0-9a-f-]{36}$/);
    await page.getByRole("button", { name: "Add SKU" }).click();
    await page.getByRole("combobox", { name: "SKU" }).fill(sku);
    await page.getByRole("option", { name: new RegExp(sku) }).click();
    await page.getByLabel(/Purchase price/).fill("50.00");
    await page.getByRole("button", { name: "Add to catalog" }).click();
    const catalog = page.getByRole("table", { name: "Supplier catalog" });
    await expect(catalog.getByText(sku)).toBeVisible();
    await expect(catalog.getByText("50.00")).toBeVisible();

    // Warehouse + nested locations
    await page.goto("/warehouses");
    await page.getByRole("button", { name: "New warehouse" }).click();
    await page.getByLabel("Code", { exact: true }).fill(`WH-${run}`);
    await page.getByLabel("Name", { exact: true }).fill(`E2E Warehouse ${run}`);
    await page.getByRole("button", { name: "Create warehouse" }).click();
    await expect(page).toHaveURL(/\/warehouses\/[0-9a-f-]{36}$/);

    await page.getByRole("button", { name: "Add location" }).click();
    await page.getByLabel("Code", { exact: true }).fill("A");
    await page.getByLabel("Type").selectOption("zone");
    await page.getByLabel("Name", { exact: true }).fill("Zone A");
    await page.getByRole("button", { name: "Add location" }).last().click();
    await expect(
      page
        .getByRole("table", { name: "Storage locations" })
        .getByText("Zone A"),
    ).toBeVisible();

    await page
      .getByRole("button", { name: "Add child location under A" })
      .click();
    await page.getByLabel("Code", { exact: true }).fill("A-01");
    await page.getByLabel("Name", { exact: true }).fill("Bin A-01");
    await page.getByRole("button", { name: "Add location" }).last().click();
    await expect(page.getByText("A / A-01")).toBeVisible();

    // The UI never offers a descendant as a new parent for its ancestor
    await page.getByRole("button", { name: "Edit A", exact: true }).click();
    await expect(
      page.getByLabel("Parent location").locator("option"),
    ).toHaveText(["— None (top level) —"]);
  });
});
