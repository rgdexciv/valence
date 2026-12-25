import { test, expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

async function ready(page: Page) {
  await page.goto("/");
  await expect(page.getByTestId("unfold")).toBeVisible();
  await expect(page.getByTestId("solver-state")).toContainText("At rest");
}

test("one model supports measurement from the diagram, table and canvas", async ({ page }) => {
  await ready(page);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const canvas = await page.getByTestId("canvas").elementHandle();
  const smiles = await page.getByTestId("smiles").inputValue();
  await button("Analysis").click();
  const tool = page.getByLabel("Measurement", { exact: true });
  await tool.selectOption("2");
  await button("Select C1").click();
  await expect(button("C1")).toHaveAttribute("aria-pressed", "true");
  await button("C2").click();
  await expect(page.locator(".reading strong")).toHaveText(/1\.5\d\d Å/);
  await tool.selectOption("3");
  await button("C1").click();
  await button("Select C2").click();
  const pos = await page.evaluate(() => window.__valence.project(2));
  await page.mouse.click(pos.x, pos.y);
  const angle = await page.evaluate(() => window.__valence.angle(0, 1, 2));
  await expect(page.locator(".reading strong")).toHaveText(angle.toFixed(2) + "°");
  await expect(page.locator(".measure-pin:visible")).toHaveCount(3);
  await tool.selectOption("4");
  for (const label of ["C1", "C2", "C3", "O4"]) await button(label).click();
  await expect(page.locator(".reading strong")).toHaveText(/-?\d+\.\d{2}°/);
  await page.getByLabel("Heavy only").check();
  await page.getByLabel("Decimal places").selectOption("5");
  const download = page.waitForEvent("download");
  await button("Export coordinates CSV").click();
  const csv = await readFile(await (await download).path(), "utf8");
  expect(csv.split("\r\n")).toHaveLength(6);
  expect(csv).toMatch(/"C1","Carbon","tetrahedral","-?\d+\.\d{5}"/);
  await button("Lecture").click();
  await expect(page.locator(".selected-atom")).toContainText("O4");
  await button("Show slide").click();
  await expect(page.getByRole("heading", { name: "Tetrahydrofuran" })).toBeVisible();
  await expect(page.getByTestId("smiles")).toBeHidden();
  await page.keyboard.press("Escape");
  await button("Research").click();
  await expect(page.getByTestId("smiles")).toHaveValue(smiles);
  expect(await canvas?.evaluate(el => el.isConnected)).toBe(true);
});

test("lecture annotations, model preferences and panel dimensions persist locally", async ({ page }) => {
  await ready(page);
  await page.getByRole("button", { name: "Lecture", exact: true }).click();
  const split = page.getByRole("separator", { name: "Resize slide" });
  await split.press("ArrowRight");
  await expect(split).toHaveAttribute("aria-valuenow", "35");
  await page.getByText("Edit note", { exact: true }).click();
  await page.getByRole("textbox", { name: "Lecture note" }).fill("Discuss the five-membered ring.");
  await page.getByText("Save note").click();
  const display = page.getByRole("button", { name: "Display settings", exact: true });
  await display.click();
  await page.getByLabel("Show hydrogen atoms").uncheck();
  await page.getByLabel("Atom labels").selectOption("all");
  await expect(page.locator(".tag-label:visible")).toHaveCount(5);
  await page.getByLabel("Monochrome model").check();
  await page.getByLabel("Long edge").selectOption("1600");
  const file = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export model PNG" }).click();
  const png = await readFile(await (await file).path());
  expect(Math.max(png.readUInt32BE(16), png.readUInt32BE(20))).toBe(1600);
  await page.locator(".presets summary").click();
  await page.getByLabel("Preset name").fill("Seminar");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.reload();
  await expect(page.getByText("Discuss the five-membered ring.")).toBeVisible();
  await expect(split).toHaveAttribute("aria-valuenow", "35");
  await display.click();
  await expect(page.getByLabel("Show hydrogen atoms")).not.toBeChecked();
  await expect(page.getByLabel("Monochrome model")).toBeChecked();
  await page.getByRole("button", { name: "Reset", exact: true }).click();
  await expect(split).toHaveAttribute("aria-valuenow", "34");
  await expect(page.getByLabel("Show hydrogen atoms")).toBeChecked();
  await page.locator(".presets summary").click();
  await page.getByRole("button", { name: "Apply Seminar" }).click();
  await expect(split).toHaveAttribute("aria-valuenow", "35");
  await expect(page.locator(".tag-label:visible")).toHaveCount(5);
});

test("all workspaces are reachable on a narrow phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 660 });
  await ready(page);
  const mode = page.getByLabel("Workspace mode");
  for (const name of ["Analysis", "Lecture", "Research"]) {
    await mode.selectOption(name);
    await expect(page.getByTestId("canvas")).toBeInViewport({ ratio: 0.99 });
    await expect(page.getByTestId("open-present")).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId("view-orbital")).toBeInViewport({ ratio: 1 });
    await page.getByRole("button", { name: "Display settings" }).click();
    const sheet = page.getByRole("dialog", { name: "Display settings" });
    await expect(sheet).toBeVisible();
    const canvas = (await page.getByTestId("canvas").boundingBox())!;
    expect(canvas.y + canvas.height).toBeLessThanOrEqual((await sheet.boundingBox())!.y + 1);
    await page.getByRole("button", { name: "Close Display" }).click();
  }
});
