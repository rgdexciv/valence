// The lesson deck: an ordered list of molecules, each kept exactly as it was (geometry, view,
// caption), stepped through with Next and Previous while presenting. It lives on this device.

import { create } from "zustand";
import type { ViewMode } from "@/canvas/scene";
import { type Slide, loadDeck, saveDeck } from "@/store/persist";
import { getScene, loadState, notify, setView, useWorkspace } from "@/store/workspace";
import { randomId } from "./bytes";
import { updateStage } from "./controller";
import { VIEWS } from "./protocol";

interface DeckState {
  slides: Slide[];
  /** Index of the slide on show, or -1. */
  current: number;
  loaded: boolean;
}

export const useDeck = create<DeckState>(() => ({ slides: [], current: -1, loaded: false }));
const set = useDeck.setState;
const get = useDeck.getState;

export async function initDeck() {
  if (get().loaded) return;
  set({ slides: await loadDeck(), loaded: true });
}

function save(slides: Slide[], current = get().current) {
  set({ slides, current: Math.min(current, slides.length - 1) });
  void saveDeck(slides);
}

/** Add what is on the workbench now, after the current slide. */
export function addSlide() {
  const scene = getScene();
  const w = useWorkspace.getState();
  if (!scene || !w.summary || w.summary.atoms === 0) {
    notify("Build or open a molecule first.");
    return;
  }
  const slide: Slide = {
    id: randomId(8),
    name: w.title?.name ?? w.summary.formula,
    formula: w.summary.formula,
    state: scene.engine.export_state(),
    flat: w.flat,
    view: w.view,
    title: w.title,
    caption: w.stage.captionOn ? w.stage.caption : "",
  };
  const at = get().current + 1;
  const slides = [...get().slides];
  slides.splice(at, 0, slide);
  save(slides, at);
  notify(`Added to the lesson as slide ${at + 1}.`);
}

export function showSlide(i: number) {
  const slide = get().slides[i];
  if (!slide) return;
  if (!loadState(slide.state, slide.title)) return;
  set({ current: i });
  if (!slide.flat && VIEWS.includes(slide.view as ViewMode) && slide.view !== "sticks") setView(slide.view as ViewMode);
  updateStage(slide.caption ? { caption: slide.caption, captionOn: true } : { captionOn: false });
}

export const nextSlide = () => showSlide(Math.min(get().current + 1, get().slides.length - 1));
export const prevSlide = () => showSlide(Math.max(get().current - 1, 0));

export function removeSlide(i: number) {
  const slides = get().slides.filter((_, k) => k !== i);
  const cur = get().current;
  save(slides, i < cur ? cur - 1 : i === cur ? -1 : cur);
}

export function moveSlide(i: number, by: -1 | 1) {
  const j = i + by;
  const slides = [...get().slides];
  if (j < 0 || j >= slides.length) return;
  [slides[i], slides[j]] = [slides[j], slides[i]];
  const cur = get().current;
  save(slides, cur === i ? j : cur === j ? i : cur);
}

export function renameSlide(i: number, name: string) {
  const slides = get().slides.map((s, k) => (k === i ? { ...s, name: name.slice(0, 80) } : s));
  save(slides);
}

/** Keep the slide's caption in step when the presenter edits it while that slide is on. */
export function captionCurrent(caption: string) {
  const i = get().current;
  if (i < 0) return;
  const slides = get().slides.map((s, k) => (k === i ? { ...s, caption } : s));
  save(slides);
}
