const { test, expect } = require("@playwright/test");
const services = require("../../urls.js");

const { describe, beforeEach, beforeAll } = test;

describe("Marine Coastal > Index", () => {
  beforeAll(async ({ request }) => {
    const response = await request.get(
      services.apiProxy("/proxy/play/testing"),
    );
    expect(response.ok()).toBeTruthy();
  });

  beforeEach(async ({ page }) => {
    await page.goto(services.webApp("/forecast/marine/coastal/"), {
      waitUntil: "load",
    });
  });

  describe("Can view the main index page", () => {
    test("I expect the page to load", async ({ page }) => {
      const heading = page.getByRole("heading", {
        level: 1,
        name: "Find Coastal Zone Forecast",
      });
      const mapTab = page.getByRole("tab", { name: "Map" });
      const listTab = page.getByRole("tab", { name: "List" });
      await expect(heading).toBeVisible();
      await expect(mapTab).toBeVisible();
      await expect(listTab).toBeVisible();
    });
  });

  describe("Can view the index map page", () => {
    test("I expect the map tab to show on load", async ({ page }) => {
      const heading = page.getByRole("heading", {
        level: 1,
        name: "Find Coastal Zone Forecast",
      });
      const mapTab = page.getByRole("tab", { name: "Map" });
      const listTab = page.getByRole("tab", { name: "List" });
      await expect(heading).toBeVisible();
      await expect(mapTab).toBeVisible();
      await expect(listTab).toBeVisible();
      const searchBox = page.getByRole("textbox", { name: "Enter location" });
      await expect(searchBox).toBeVisible();
    });
  });

  describe("Can view the index list page", () => {
    test("I expect the list tab to show on clicking 'List'", async ({
      page,
    }) => {
      const heading = page.getByRole("heading", {
        level: 1,
        name: "Find Coastal Zone Forecast",
      });
      const listTab = page.getByRole("tab", { name: "List" });
      await expect(heading).toBeVisible();
      await expect(listTab).toBeVisible();

      listTab.click();
      const listFilterHeading = page.getByText("Filter by State");
      await expect(listFilterHeading).toBeVisible();
      const alabamaHeading = page.getByRole("heading", { name: "Alabama" });
      await expect(alabamaHeading).toBeVisible();
    });

    test("I expect to filter by state", async ({ page }) => {
      const listTab = page.getByRole("tab", { name: "List" });
      listTab.click();

      const comboInput = page.locator("#coastal-state-filter-input");
      await comboInput.fill("California");
      const californiaOption = page.getByRole("option", { name: "California" });
      await expect(californiaOption).toBeVisible();
      await californiaOption.click();
      await expect(comboInput).toHaveValue("California");
      const californiaHeading = page.getByRole("heading", {
        name: "California",
      });
      await expect(californiaHeading).toBeVisible();
      const alabamaHeading = page.getByRole("heading", { name: "Alabama" });
      await expect(alabamaHeading).not.toBeVisible();
    });

    test("I expect to clear state filter", async ({ page }) => {
      const listTab = page.getByRole("tab", { name: "List" });
      listTab.click();

      const comboInput = page.locator("#coastal-state-filter-input");
      await comboInput.fill("Georgia");
      const georgiaOption = page.getByRole("option", { name: "Georgia" });
      await expect(georgiaOption).toBeVisible();
      await georgiaOption.click();
      await expect(comboInput).toHaveValue("Georgia");
      const georgiaHeading = page.getByRole("heading", {
        name: "Georgia",
      });
      await expect(georgiaHeading).toBeVisible();
      const alabamaHeading = page.getByRole("heading", { name: "Alabama" });
      await expect(alabamaHeading).not.toBeVisible();

      const clearButton = page.getByRole("button", { name: "Clear" });
      await expect(clearButton).toBeVisible();
      await clearButton.click();
      await expect(georgiaHeading).toBeVisible();
      await expect(alabamaHeading).toBeVisible();
      await expect(clearButton).toBeHidden();
    });
  });
});
