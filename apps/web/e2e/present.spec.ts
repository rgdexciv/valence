import { type Page, expect, test } from "@playwright/test";

// Presenting: a workbench (the controller) steers a stage (the big screen). The local test
// pairs two windows of one browser; the relay test pairs a phone-sized page with a stage
// through the public brokers and needs an internet connection.

interface Probe {
  ready: boolean;
  atomCount(): number;
  isFlat(): boolean;
  settled(): boolean;
  smiles(): string;
  positions(): number[];
  view(): string;
  selected(): number;
  project(i: number): { x: number; y: number; visible: boolean };
  atomAt(x: number, y: number): number;
  emptySpot(): { x: number; y: number };
  latticeOn(): boolean;
  pose(): { p: number; a: number; k: number; t: number[] };
}

// expressions, not functions: acceptance.spec.ts types window.__valence with its own probe
const ready = (page: Page) => page.waitForFunction("window.__valence?.ready === true", null, { timeout: 90_000 });
const atRest = (page: Page) => page.waitForFunction("!window.__valence.isFlat() && window.__valence.settled()", null, { timeout: 60_000 });
/** Run `fn` against the page's probe (it is serialised, so it must not close over anything). */
const probe = <T,>(page: Page, fn: (v: Probe) => T) => page.evaluate(`(${fn.toString()})(window.__valence)`) as Promise<T>;

async function load(page: Page, smiles: string) {
  await page.getByTestId("smiles").fill(smiles);
  await page.getByTestId("smiles").press("Enter");
}

/** Largest distance between matching atoms of two position lists, angstroms. */
function maxShift(a: number[], b: number[]): number {
  let m = 0;
  for (let i = 0; i < a.length; i += 3) m = Math.max(m, Math.hypot(a[i] - b[i], a[i + 1] - b[i + 1], a[i + 2] - b[i + 2]));
  return m;
}

/** The stage shows the same molecule, settled at the same geometry. */
async function mirrored(phone: Page, stage: Page) {
  await atRest(phone);
  const want = await probe(phone, (v) => v.smiles());
  await expect.poll(() => probe(stage, (v) => v.smiles()), { timeout: 30_000 }).toBe(want);
  await expect
    .poll(
      async () => {
        const [a, b] = await Promise.all([probe(phone, (v) => v.positions()), probe(stage, (v) => v.positions())]);
        return a.length === b.length ? maxShift(a, b) : 99;
      },
      { message: "stage geometry matches the controller", timeout: 30_000 },
    )
    .toBeLessThan(0.01);
}

test("a stage window on this computer mirrors the workbench, with selection, hold, blank and caption", async ({ page, context }) => {
  await page.addInitScript(() => {
    indexedDB.deleteDatabase("valence");
    localStorage.clear();
  });
  await page.goto("/");
  await ready(page);
  await atRest(page);

  await page.getByTestId("open-present").click();
  const popup = context.waitForEvent("page");
  await page.getByTestId("open-local-stage").click();
  const stage = await popup;
  await stage.setViewportSize({ width: 1600, height: 900 });
  await ready(stage);
  await expect(stage.getByTestId("stage-status")).toHaveAttribute("data-phase", "live", { timeout: 30_000 });
  await expect(stage.getByTestId("stage-status")).toHaveAttribute("data-carrier", "local");
  await expect(page.getByTestId("present-bar")).toHaveAttribute("data-phase", "live");
  // the first-visit molecule is on the stage, at the controller's exact geometry
  await mirrored(page, stage);
  await expect(stage.getByTestId("stage-title")).toContainText("Tetrahydrofuran");

  // a new molecule, folded on the workbench, folds on the stage
  await page.getByTestId("open-present").click(); // close the panel to reach the SMILES bar on smaller screens
  await load(page, "Cn1cnc2c1c(=O)n(C)c(=O)n2C");
  await mirrored(page, stage);
  expect(await probe(stage, (v) => v.atomCount())).toBe(24);

  // the rendering style follows
  await page.getByTestId("view-fill").click();
  await expect.poll(() => probe(stage, (v) => v.view())).toBe("fill");

  // selecting an atom describes it on the stage
  const spot = await probe(page, (v) => {
    for (let i = 0; i < v.atomCount(); i++) {
      const p = v.project(i);
      if (p.visible && v.atomAt(p.x, p.y) === i) return { ...p, i };
    }
    return null;
  });
  expect(spot).not.toBeNull();
  await page.mouse.click(spot!.x, spot!.y);
  await expect.poll(() => probe(stage, (v) => v.selected())).toBe(spot!.i);
  await expect(stage.getByTestId("stage-details")).toBeVisible();

  // hold: the stage keeps caffeine while benzene is prepared, then catches up in one step
  await page.getByTestId("open-present").click();
  await page.getByTestId("present-hold").click();
  await page.getByTestId("open-present").click();
  await load(page, "c1ccccc1");
  await atRest(page);
  await stage.waitForTimeout(800);
  expect(await probe(stage, (v) => v.atomCount())).toBe(24);
  await page.getByTestId("open-present").click();
  // Reloading the projector during Hold must restore caffeine, not the private benzene draft.
  await stage.reload();
  await ready(stage);
  await expect(stage.getByTestId("stage-status")).toHaveAttribute("data-phase", "live");
  expect(await probe(stage, (v) => v.atomCount())).toBe(24);
  await page.getByTestId("present-hold").click();
  await mirrored(page, stage);
  expect(await probe(stage, (v) => v.atomCount())).toBe(12);

  // caption and blank
  await page.getByTestId("caption-input").fill("Why is benzene flat?");
  await expect(stage.getByTestId("stage-caption")).toHaveText("Why is benzene flat?");
  await page.getByTestId("present-blank").click();
  await expect(stage.getByTestId("stage-blank")).toHaveAttribute("data-on", "true");
  await page.getByTestId("present-blank").click();
  await expect(stage.getByTestId("stage-blank")).toHaveAttribute("data-on", "false");

  // stopping hands the stage back
  await page.getByTestId("present-blank").click();
  await expect(stage.getByTestId("stage-blank")).toHaveAttribute("data-on", "true");
  await page.getByTestId("present-stop").click();
  await expect(page.getByTestId("present-bar")).toHaveCount(0);
  await expect(stage.getByTestId("pair-link")).toBeVisible();
  await expect(stage.getByTestId("stage-blank")).toHaveAttribute("data-on", "false");
  await expect(stage.getByTestId("stage-caption")).toHaveCount(0);
  await expect.poll(() => probe(stage, (v) => v.atomCount())).toBe(13);

  // Reuse the named projector window after stopping a blanked presentation.
  await page.getByTestId("open-local-stage").click();
  await expect(stage.getByTestId("stage-status")).toHaveAttribute("data-phase", "live");
  await expect(stage.getByTestId("stage-blank")).toHaveAttribute("data-on", "false");
  await mirrored(page, stage);
});

test("a phone pairs with a stage from its QR link over the relay, and the code works only once", async ({ browser }) => {
  test.setTimeout(300_000);
  const big = await browser.newContext({ viewport: { width: 1600, height: 900 } });
  const stage = await big.newPage();
  await stage.goto("/stage");
  await ready(stage);
  const link = stage.getByTestId("pair-link");
  await expect(link).toBeVisible({ timeout: 30_000 });
  const qr = new URL((await link.getAttribute("href"))!);
  expect(qr.hash).toMatch(/^#pair=[A-Za-z0-9_-]{22}$/);
  // Exercise the controller from this build even when a loopback QR opens the public site.
  const href = new URL(`/${qr.hash}`, stage.url()).href;

  const phoneCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const phone = await phoneCtx.newPage();
  await phone.addInitScript(() => indexedDB.deleteDatabase("valence"));
  await phone.goto(href);
  await ready(phone);
  // the pairing secret leaves the address bar at once
  await expect.poll(() => phone.evaluate("window.location.hash")).toBe("");
  // nothing reaches the big screen until the presenter says yes
  await expect(phone.getByTestId("pair-offer")).toBeVisible();
  await expect(phone.getByTestId("present-bar")).toHaveCount(0);
  await phone.waitForTimeout(1500);
  await expect(stage.getByTestId("pair-link")).toBeVisible();
  await phone.getByTestId("pair-accept").click();
  await expect(phone.getByTestId("present-bar")).toHaveAttribute("data-phase", "live", { timeout: 60_000 });
  await expect(stage.getByTestId("stage-status")).toHaveAttribute("data-phase", "live", { timeout: 30_000 });
  await expect(stage.getByTestId("pair-link")).toHaveCount(0);

  await load(phone, "C1CCCCC1");
  await mirrored(phone, stage);
  expect(await probe(stage, (v) => v.atomCount())).toBe(18);

  // the same code a second time (a photo of the screen, say) gets nowhere
  const thief = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await thief.goto(href);
  await ready(thief);
  await thief.getByTestId("pair-accept").click();
  await expect(thief.getByText("may already have been used")).toBeVisible({ timeout: 40_000 });
  await expect(thief.getByTestId("present-bar")).toHaveCount(0);
  // and the stage still belongs to the phone
  await load(phone, "c1ccccc1");
  await mirrored(phone, stage);
  expect(await probe(stage, (v) => v.atomCount())).toBe(12);

  // a reload gives the stage a new link; the phone meets it again and it catches up
  await stage.reload();
  await ready(stage);
  await expect(stage.getByTestId("stage-status")).toHaveAttribute("data-phase", "live", { timeout: 60_000 });
  await expect.poll(() => probe(stage, (v) => v.atomCount()), { timeout: 30_000 }).toBe(12);
  await load(phone, "C1CCCCC1");
  await mirrored(phone, stage);
  expect(await probe(stage, (v) => v.atomCount())).toBe(18);

  await big.close();
  await phoneCtx.close();
});

test("the stage follows the presenter's camera, lattices, orbitals and a lesson deck", async ({ page, context }) => {
  await page.addInitScript(() => {
    indexedDB.deleteDatabase("valence");
    localStorage.clear();
  });
  await page.goto("/");
  await ready(page);
  await atRest(page);
  await page.getByTestId("open-present").click();
  const popup = context.waitForEvent("page");
  await page.getByTestId("open-local-stage").click();
  const stage = await popup;
  await stage.setViewportSize({ width: 1600, height: 900 });
  await ready(stage);
  await expect(stage.getByTestId("stage-status")).toHaveAttribute("data-phase", "live", { timeout: 30_000 });
  await page.getByTestId("open-present").click();

  // orbit on the workbench: the stage turns to the same viewing direction
  const spot = await probe(page, (v) => v.emptySpot());
  await page.mouse.move(spot.x, spot.y);
  await page.mouse.down();
  await page.mouse.move(spot.x + 220, spot.y + 60, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(1500);
  const want = await probe(page, (v) => v.pose());
  await expect
    .poll(async () => {
      const got = await probe(stage, (v) => v.pose());
      return Math.abs(got.p - want.p) + Math.abs(Math.atan2(Math.sin(got.a - want.a), Math.cos(got.a - want.a)));
    }, { message: "stage viewing direction", timeout: 10_000 })
    .toBeLessThan(0.02);

  // The camera buttons bypass pointer gestures but still steer a following stage.
  await page.getByRole("button", { name: "Zoom in" }).click();
  const zoom = await probe(page, (v) => v.pose().k);
  expect(zoom).toBeLessThan(want.k);
  await expect.poll(() => probe(stage, (v) => v.pose().k)).toBeCloseTo(zoom, 2);
  const rotate = page.getByRole("button", { name: "Rotate model" });
  await rotate.click();
  await expect.poll(async () => Math.abs((await probe(stage, (v) => v.pose().a)) - want.a)).toBeGreaterThan(0.05);
  await rotate.click();
  // Both cameras ease to a stop. Compare their settled angles, including across ±π.
  await expect.poll(async () => {
    const a = await probe(page, (v) => v.pose().a);
    await page.waitForTimeout(250);
    const b = await probe(page, (v) => v.pose().a);
    const delta = (await probe(stage, (v) => v.pose().a)) - b;
    return Math.abs(b - a) + Math.abs(Math.atan2(Math.sin(delta), Math.cos(delta)));
  }).toBeLessThan(0.005);

  // a lesson: two slides, stepped through
  await page.getByTestId("open-present").click();
  await page.getByTestId("add-slide").click();
  await page.getByTestId("open-present").click();
  await load(page, "c1ccccc1");
  await atRest(page);
  await page.getByTestId("open-present").click();
  await page.getByTestId("add-slide").click();
  await page.getByRole("button", { name: "Previous slide" }).first().click();
  await mirrored(page, stage);
  expect(await probe(stage, (v) => v.atomCount())).toBe(13); // tetrahydrofuran
  await page.getByRole("button", { name: "Next slide" }).first().click();
  await mirrored(page, stage);
  expect(await probe(stage, (v) => v.atomCount())).toBe(12); // benzene
  await page.getByTestId("open-present").click();

  // orbitals: benzene's HOMO
  await page.getByTestId("view-orbital").click();
  await expect.poll(() => probe(stage, (v) => v.view())).toBe("orbital");
  await expect(stage.getByTestId("stage-readout")).toContainText("HOMO");

  // a crystal lattice, and back
  await page.getByTestId("open-lattice").click();
  await expect.poll(() => probe(stage, (v) => v.latticeOn())).toBe(true);
  await expect(stage.getByTestId("stage-title")).toContainText("cubic");
  await page.getByTestId("open-lattice").click();
  await expect.poll(() => probe(stage, (v) => v.latticeOn())).toBe(false);
});

test("Stage offers a fresh code and a same-computer presenter with explicit consent", async ({ page: stage, context }) => {
  await stage.goto("/stage");
  await ready(stage);
  const link = stage.getByTestId("pair-link");
  await expect(link).toBeVisible();
  const first = await link.getAttribute("href");
  await stage.getByRole("button", { name: "New code" }).click();
  await expect(link).toBeVisible();
  await expect(link).not.toHaveAttribute("href", first!);
  const current = await link.getAttribute("href");
  const popup = context.waitForEvent("page");
  await stage.getByTestId("present-here").click();
  const desk = await popup;
  await ready(desk);
  await expect(desk.getByTestId("pair-offer")).toContainText("this computer");
  await expect(link).toHaveAttribute("href", current!);
  await desk.getByTestId("pair-accept").click();
  const status = stage.getByTestId("stage-status");
  await expect(status).toHaveAttribute("data-carrier", "local");
  await expect(link).toHaveCount(0);
  await mirrored(desk, stage);
  const background = desk.getByRole("group", { name: "Background", exact: true });
  for (const name of ["Graphite", "Black", "Grid", "White"]) {
    await background.getByRole("button", { name, exact: true }).click();
    await expect(stage.getByRole("main")).toHaveAttribute("data-ground", name.toLowerCase());
    const ink = await stage.getByTestId("stage-title").evaluate((el) => getComputedStyle(el).color);
    expect(ink).toBe(["Graphite", "Black"].includes(name) ? "rgb(250, 250, 250)" : "rgb(24, 27, 31)");
  }
  await stage.keyboard.press("p");
  await expect(link).toBeVisible();
  await expect(link).not.toHaveAttribute("href", current!);
  await stage.keyboard.press("p");
  await expect(link).toHaveCount(0);
  await expect(status).toHaveAttribute("data-phase", "live");
  await desk.getByTestId("present-stop").click();
  await expect(link).toBeVisible();
  await expect(link).not.toHaveAttribute("href", current!);
});
