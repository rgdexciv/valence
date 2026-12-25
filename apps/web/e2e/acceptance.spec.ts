import { type Page, expect, test } from "@playwright/test";

// The app exposes read-only probes on window.__valence (see canvas/scene.ts). Every edit in
// these tests goes through the real interface: clicks on the dock and on the canvas.
interface Probe {
  ready: boolean;
  atomCount(): number;
  isFlat(): boolean;
  settled(): boolean;
  energy(): number;
  smiles(): string;
  pointGroup(): string;
  element(i: number): number;
  neighbors(i: number): number[];
  angle(a: number, b: number, c: number): number;
  project(i: number): { x: number; y: number; visible: boolean };
  atomAt(x: number, y: number): number;
  emptySpot(): { x: number; y: number };
}
declare global {
  interface Window {
    __valence: Probe;
  }
}

async function open(page: Page) {
  // start from a clean device: no autosaved workspace
  await page.addInitScript(() => indexedDB.deleteDatabase("valence"));
  await page.goto("/");
  await page.waitForFunction(() => window.__valence?.ready === true, null, { timeout: 90_000 });
}

/** Wait until the live force-field solver has come to rest on a 3D model. */
async function atRest(page: Page) {
  await page.waitForFunction(() => !window.__valence.isFlat() && window.__valence.settled(), null, { timeout: 60_000 });
  await expect(page.getByTestId("solver-state")).toHaveText("At rest");
  // small molecules relax long before the fold's camera move ends: wait until atoms stop
  // moving on screen too, or a click aimed at one lands where it used to be
  await expect
    .poll(
      () =>
        page.evaluate(async () => {
          const v = window.__valence;
          const a = v.project(v.atomCount() - 1);
          await new Promise((r) => setTimeout(r, 250));
          const b = v.project(v.atomCount() - 1);
          return Math.hypot(a.x - b.x, a.y - b.y);
        }),
      { message: "camera at rest", timeout: 30_000 },
    )
    .toBeLessThan(0.5);
}

const atoms = (page: Page) =>
  page.evaluate(() => {
    const v = window.__valence;
    return Array.from({ length: v.atomCount() }, (_, i) => ({ i, z: v.element(i), nb: v.neighbors(i) }));
  });

/** Click an atom on the canvas, choosing one of `candidates` that is not hidden behind another. */
async function clickAtom(page: Page, candidates: number[]) {
  const spot = await page.evaluate((ids) => {
    const v = window.__valence;
    for (const i of ids) {
      const p = v.project(i);
      if (p.visible && v.atomAt(p.x, p.y) === i) return p;
    }
    return null;
  }, candidates);
  expect(spot, "a visible atom to click").not.toBeNull();
  await page.mouse.click(spot!.x, spot!.y);
}

test("a first visit folds a flat drawing into a named 3D molecule by itself", async ({ page }) => {
  await open(page);
  await atRest(page);
  await expect(page.getByRole("heading", { name: "Tetrahydrofuran" })).toBeVisible();
  await expect(page.getByTestId("formula")).toHaveText("C4H8O");
  expect(await page.evaluate(() => window.__valence.atomCount())).toBe(13);

  // the name goes as soon as it stops being that molecule
  await page.getByTestId("frag-Methyl").click();
  const list = await atoms(page);
  await clickAtom(page, list.filter((a) => a.z === 1).map((a) => a.i));
  await expect(page.getByTestId("formula")).toHaveText("C5H10O");
  await expect(page.getByRole("heading", { name: "Tetrahydrofuran" })).toHaveCount(0);
});

test("a flat hexagon folds into a chair", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "New sketch" }).click();
  await page.getByRole("button", { name: "Start from cyclohexane" }).click();
  expect(await page.evaluate(() => window.__valence.isFlat())).toBe(true);
  await expect(page.getByTestId("smiles")).toHaveValue("C1CCCCC1");
  await expect(page.getByTestId("formula")).toHaveText("C6H12");
  await page.getByTestId("fold").click();
  await atRest(page);
  expect(await page.evaluate(() => window.__valence.atomCount())).toBe(18);
  await expect(page.getByTestId("point-group")).toHaveText("D3d");
  await expect(page.getByText(/^chair/)).toBeVisible();
});

test("steric bulk: swapping a hydrogen of ethane for tert-butyl opens the C-C-C angle past 109.5°", async ({ page }) => {
  await open(page);
  // build ethane on the grid: place a carbon, then click it to grow a second one
  await page.getByRole("button", { name: "New sketch" }).click();
  await page.getByTestId("el-C").click();
  const spot = await page.evaluate(() => window.__valence.emptySpot());
  await page.mouse.click(spot.x, spot.y);
  await expect(page.getByTestId("smiles")).toHaveValue("C");
  await clickAtom(page, [0]);
  await expect(page.getByTestId("smiles")).toHaveValue("CC");
  await page.getByTestId("fold").click();
  await atRest(page);
  await expect(page.getByTestId("formula")).toHaveText("C2H6");

  let list = await atoms(page);
  const hydrogens = list.filter((a) => a.z === 1).map((a) => a.i);
  expect(hydrogens).toHaveLength(6);
  const h = hydrogens[0];
  const c0 = list[h].nb[0];
  const c1 = list[c0].nb.find((j) => list[j].z === 6)!;
  const before = await page.evaluate(([a, b, c]) => window.__valence.angle(a, b, c), [h, c0, c1]);

  // arm tert-butyl on the dock and click a hydrogen to replace it
  await page.getByTestId("frag-tert-Butyl").click();
  await clickAtom(page, hydrogens);
  await page.waitForFunction(() => window.__valence.atomCount() === 20);
  await atRest(page);
  await expect(page.getByTestId("formula")).toHaveText("C6H14");

  list = await atoms(page);
  const carbons = list.filter((a) => a.z === 6);
  // the CH2 carbon sits between the old methyl and the new quaternary carbon
  const ch2 = carbons.find((a) => a.nb.filter((j) => list[j].z === 1).length === 2 && a.nb.filter((j) => list[j].z === 6).length === 2)!;
  expect(ch2, "a CH2 flanked by two carbons").toBeTruthy();
  const [ca, cb] = ch2.nb.filter((j) => list[j].z === 6);
  const ccc = await page.evaluate(([a, b, c]) => window.__valence.angle(a, b, c), [ca, ch2.i, cb]);
  expect(ccc, `C-C-C angle ${ccc.toFixed(2)}°`).toBeGreaterThan(109.5);
  expect(ccc, `wider than the H-C-C it replaced (${before.toFixed(2)}°)`).toBeGreaterThan(before);
  expect(ccc).toBeLessThan(125);
});

test("inorganic geometry: platinum with four chlorines snaps square planar, not tetrahedral", async ({ page }) => {
  await open(page);
  // place a platinum atom from the periodic table and take it into 3D
  await page.getByRole("button", { name: "New sketch" }).click();
  await page.getByTestId("open-table").click();
  await page.getByTestId("pt-Pt").click();
  const spot = await page.evaluate(() => window.__valence.emptySpot());
  await page.mouse.click(spot.x, spot.y);
  await expect(page.getByTestId("smiles")).toHaveValue("[Pt]");
  await page.getByTestId("fold").click();
  await atRest(page);
  expect(await page.evaluate(() => window.__valence.atomCount())).toBe(1);

  // attach four chlorines, one click each, letting the solver settle in between
  await page.getByTestId("el-Cl").click();
  for (let k = 1; k <= 4; k++) {
    const pt = (await atoms(page)).find((a) => a.z === 78)!.i;
    await clickAtom(page, [pt]);
    await page.waitForFunction((n) => window.__valence.atomCount() === n, k + 1);
    await atRest(page);
  }

  const list = await atoms(page);
  const pt = list.find((a) => a.z === 78)!;
  expect(pt.nb).toHaveLength(4);
  expect(pt.nb.every((j) => list[j].z === 17)).toBe(true);
  const angles: number[] = [];
  for (let p = 0; p < 4; p++) {
    for (let q = p + 1; q < 4; q++) {
      angles.push(await page.evaluate(([a, b, c]) => window.__valence.angle(a, b, c), [pt.nb[p], pt.i, pt.nb[q]]));
    }
  }
  angles.sort((a, b) => a - b);
  const text = angles.map((a) => a.toFixed(1)).join(", ");
  // four cis angles of 90° and two trans angles of 180°; a tetrahedron would give six of 109.5°
  for (const a of angles.slice(0, 4)) expect(Math.abs(a - 90), `cis angles: ${text}`).toBeLessThan(3);
  for (const a of angles.slice(4)) expect(Math.abs(a - 180), `trans angles: ${text}`).toBeLessThan(5);
  expect(angles.some((a) => Math.abs(a - 109.47) < 8), `no tetrahedral angle in ${text}`).toBe(false);
  await expect(page.getByTestId("point-group")).toHaveText("D4h");
  await expect(page.getByText("square planar").first()).toBeVisible();
});

test("graph integrity: SMILES in, 3D out, flatten and fold again without losing an atom", async ({ page }) => {
  await open(page);
  const caffeine = "Cn1cnc2c1c(=O)n(C)c(=O)n2C";
  await page.getByTestId("smiles").fill(caffeine);
  await page.getByTestId("smiles").press("Enter");
  await atRest(page);
  await expect(page.getByTestId("formula")).toHaveText("C8H10N4O2");
  expect(await page.evaluate(() => window.__valence.atomCount())).toBe(24);
  const written = await page.getByTestId("smiles").inputValue();

  await page.getByTestId("unfold").click();
  await page.waitForFunction(() => window.__valence.isFlat(), null, { timeout: 20_000 });
  expect(await page.evaluate(() => window.__valence.atomCount())).toBe(14);
  await expect(page.getByTestId("formula")).toHaveText("C8H10N4O2");

  await page.getByTestId("fold").click();
  await atRest(page);
  expect(await page.evaluate(() => window.__valence.atomCount())).toBe(24);
  await expect(page.getByTestId("smiles")).toHaveValue(written);

  // a malformed string is refused and the molecule on screen is untouched
  await page.getByTestId("smiles").fill("C1CC(");
  await page.getByTestId("smiles").press("Enter");
  await expect(page.getByTestId("toast")).toContainText("SMILES");
  expect(await page.evaluate(() => window.__valence.atomCount())).toBe(24);
});

for (const size of [
  { name: "desktop", width: 1440, height: 900 },
  { name: "laptop", width: 1024, height: 768 },
  { name: "phone", width: 390, height: 844 },
]) {
  test(`layout: nothing overlaps or leaves the screen at ${size.name} width`, async ({ page }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    await open(page);
    await page.waitForFunction(() => !window.__valence.isFlat() && window.__valence.settled(), null, { timeout: 60_000 });
    const boxes = await page.evaluate(() => {
      const pick = (sel: string) => {
        const el = document.querySelector(sel);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return r.width === 0 || getComputedStyle(el).display === "none" ? null : { x: r.left, y: r.top, r: r.right, b: r.bottom };
      };
      return {
        top: pick("main > header"),
        dock: pick('aside[aria-label^="Tools"]'),
        inspector: pick('aside[aria-label="Molecule inspector"]'),
        bar: pick("footer"),
        rail: pick('[role="toolbar"][aria-orientation="vertical"]'),
        stage: pick('[data-testid="canvas"]'),
        scrollX: document.documentElement.scrollWidth - window.innerWidth,
      };
    });
    expect(boxes.scrollX, "no sideways scroll").toBeLessThanOrEqual(0);
    const shown = Object.entries(boxes).filter(([k, v]) => k !== "scrollX" && v !== null) as [string, { x: number; y: number; r: number; b: number }][];
    expect(shown.map(([k]) => k)).toEqual(expect.arrayContaining(["top", "bar"]));
    for (const [name, b] of shown) {
      expect(b.x, `${name} inside the left edge`).toBeGreaterThanOrEqual(0);
      expect(b.r, `${name} inside the right edge`).toBeLessThanOrEqual(size.width);
      expect(b.b, `${name} inside the bottom edge`).toBeLessThanOrEqual(size.height);
    }
    for (let p = 0; p < shown.length; p++) {
      for (let q = p + 1; q < shown.length; q++) {
        const [na, a] = shown[p];
        const [nb, b] = shown[q];
        const apart = a.r <= b.x || b.r <= a.x || a.b <= b.y || b.b <= a.y;
        expect(apart, `${na} and ${nb} do not overlap`).toBe(true);
      }
    }
    // every control in the top bar is at least 34px tall and none is clipped by its neighbour
    const cramped = await page.evaluate(() => {
      const els = [...document.querySelectorAll("main > header button")];
      const rects = els.map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0);
      let bad = 0;
      rects.forEach((a, i) => {
        if (a.height < 34) bad++;
        rects.forEach((b, j) => {
          if (j > i && a.right > b.left + 1 && b.right > a.left + 1 && a.bottom > b.top && b.bottom > a.top) bad++;
        });
        if (a.right > window.innerWidth || a.left < 0) bad++;
      });
      return bad;
    });
    expect(cramped, "top bar controls neither overlap nor shrink").toBe(0);
  });
}

test("camera tools change the view without editing the molecule", async ({ page }) => {
  await open(page);
  await atRest(page);
  const camera = page.getByRole("group", { name: "Camera" });
  const extent = () => page.evaluate(() => {
    const v = window.__valence;
    const points = Array.from({ length: v.atomCount() }, (_, i) => v.project(i).x);
    return Math.max(...points) - Math.min(...points);
  });
  const before = await extent();
  await camera.getByRole("button", { name: "Zoom in" }).click();
  await expect.poll(extent).toBeGreaterThan(before * 1.1);
  await camera.getByRole("button", { name: "Zoom out" }).click();
  await expect.poll(extent).toBeCloseTo(before, 0);
  const spin = camera.getByRole("button", { name: "Rotate model" });
  const x = () => page.evaluate(() => window.__valence.project(0).x);
  const start = await x();
  await spin.click();
  await expect.poll(async () => Math.abs((await x()) - start)).toBeGreaterThan(3);
  await spin.click();
  await expect(spin).toHaveAttribute("aria-pressed", "false");
  await camera.getByRole("button", { name: "Centre the view" }).click();
  await expect(page.getByTestId("formula")).toHaveText("C4H8O");
});

test("narrow phones retain the model title, rendering controls, Atlas tabs and crystal viewport", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 660 });
  await open(page);
  await expect(page.getByTestId("unfold")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Tetrahydrofuran" })).toBeInViewport({ ratio: 1 });
  const modes = page.getByRole("group", { name: "Rendering" }).getByRole("button");
  await expect(modes).toHaveCount(5);
  for (const mode of await modes.all()) await expect(mode).toBeInViewport({ ratio: 1 });

  await page.getByTestId("open-atlas").click();
  const tabs = page.getByRole("dialog", { name: "Chemical Atlas" }).getByRole("tab");
  await expect(tabs).toHaveCount(4);
  for (const tab of await tabs.all()) await expect(tab).toBeInViewport({ ratio: 1 });

  await page.getByTestId("open-lattice").click();
  const controls = page.getByRole("dialog", { name: "Crystal lattice" });
  await expect(controls).toBeVisible();
  const canvas = (await page.getByTestId("canvas").boundingBox())!;
  expect(canvas.height).toBeGreaterThan(250);
  expect(canvas.y + canvas.height).toBeLessThanOrEqual((await controls.boundingBox())!.y + 1);
});
