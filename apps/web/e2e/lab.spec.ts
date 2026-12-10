import { deflateRawSync } from "node:zlib";
import { type Page, expect, test } from "@playwright/test";

// Lab links come from other people. Live-room messages go through the same validator
// (parseLab), so these cases cover both.

const atom = (x: string, y: string, sym: string) => `${x.padStart(10)}${y.padStart(10)}${"0.0000".padStart(10)} ${sym.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`;
const water = (x = "0.0000") => ["", "  Valence", "", "  3  2  0  0  0  0  0  0  0  0999 V2000", atom(x, "0.0000", "O"), atom("0.9600", "0.0000", "H"), atom("-0.2400", "0.9300", "H"), "  1  2  1  0", "  1  3  1  0", "M  END", ""].join("\n");
const link = (payload: unknown) => "/#lab=" + deflateRawSync(Buffer.from(JSON.stringify(payload))).toString("base64url");

async function visit(page: Page, url: string) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => indexedDB.deleteDatabase("valence"));
  await page.goto(url);
  await page.waitForFunction(() => window.__valence?.ready === true, null, { timeout: 90_000 });
  return errors;
}

test("a valid lab link opens its molecule, task and reference", async ({ page }) => {
  const errors = await visit(page, link({ v: 1, task: "Measure the angle.", mol: water(), energy: 0.5 }));
  expect(await page.evaluate(() => window.__valence.atomCount())).toBe(3);
  await expect(page.getByTestId("lab-rmsd")).toContainText("Å");
  await expect(page.getByText("Measure the angle.").first()).toBeVisible();
  expect(errors).toEqual([]);
});

const hostile: [string, string][] = [
  ["energy is not a number", link({ v: 1, task: "", mol: water(), energy: "1" })],
  ["task is an object", link({ v: 1, task: { a: 1 }, mol: water() })],
  ["sender name is too long", link({ v: 1, task: "", mol: water(), from: "x".repeat(5000) })],
  ["payload is null", link(null)],
  ["it inflates to 40 MB", link({ v: 1, task: "", mol: "0".repeat(40_000_000) })],
  ["it is not compressed data", "/#lab=not-a-real-link"],
  ["a coordinate is NaN", link({ v: 1, task: "", mol: water("NaN") })],
];
for (const [name, url] of hostile) {
  test(`a lab link is refused when ${name}`, async ({ page }) => {
    const errors = await visit(page, url);
    // the app starts normally on the default molecule and says why
    expect(await page.evaluate(() => window.__valence.smiles())).toBe("C1CCOC1");
    await expect(page.getByTestId("toast")).toContainText(/lab link is damaged|coordinate out of range/);
    expect(errors).toEqual([]);
  });
}
