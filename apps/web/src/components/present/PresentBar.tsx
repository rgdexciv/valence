"use client";

import { useEffect } from "react";
import { setHold, updateStage, usePresent } from "@/remote/controller";
import { initDeck, nextSlide, prevSlide, useDeck } from "@/remote/deck";
import { setPanel, useWorkspace } from "@/store/workspace";
import { Icon } from "../ui";

/** While presenting: the few controls a teacher reaches for mid-sentence, one thumb away. */
export function PresentBar() {
  const phase = usePresent((s) => s.phase);
  const rtt = usePresent((s) => s.rtt);
  const hold = usePresent((s) => s.hold);
  const blank = useWorkspace((s) => s.stage.blank);
  const slides = useDeck((s) => s.slides.length);
  const current = useDeck((s) => s.current);
  useEffect(() => {
    if (phase !== "off") void initDeck();
  }, [phase]);
  // "offer" is answered in the Present panel, which is already open
  if (phase === "off" || phase === "offer") return null;

  const live = phase === "live";
  const label = phase === "pairing" ? "Pairing" : phase === "connecting" ? "Connecting" : phase === "lost" ? "Reconnecting" : hold ? "On hold" : "Live";
  return (
    <div className="present-bar enter absolute left-1/2 top-3 z-20 flex max-w-[calc(100%-16px)] -translate-x-1/2 items-center gap-0.5 p-1" role="toolbar" aria-label="Presenting" data-testid="present-bar" data-phase={phase}>
      <button className="ctl !min-h-8 gap-2 !px-2.5" onClick={() => setPanel("present")} aria-label="Presenting options">
        <span className="dot" data-state={live ? (hold ? "busy" : "live") : phase === "lost" ? "warn" : "busy"} />
        <span className="text-[12.5px] text-ink">{label}</span>
        {live && rtt !== null && <span className="num text-[11.5px] text-ink-3 max-sm:hidden">{rtt} ms</span>}
      </button>
      {live && (
        <>
          <span className="mx-0.5 h-4 w-px bg-line-strong" />
          <button className="ctl !min-h-8 !px-2" data-on={hold} aria-pressed={hold} onClick={() => setHold(!hold)} aria-label="Hold the stage" title="Hold: freeze the stage while you prepare">
            <Icon.pause />
          </button>
          <button className="ctl !min-h-8 !px-2" data-on={blank} aria-pressed={blank} onClick={() => updateStage({ blank: !blank })} aria-label="Blank the stage" title="Blank the stage">
            <Icon.blank />
          </button>
          {slides > 0 && (
            <>
              <span className="mx-0.5 h-4 w-px bg-line-strong" />
              <button className="ctl !min-h-8 !px-1.5" onClick={prevSlide} disabled={current <= 0} aria-label="Previous slide">
                <Icon.prev />
              </button>
              <span className="num min-w-9 text-center text-[12px] text-ink-2">
                {current >= 0 ? current + 1 : "–"}/{slides}
              </span>
              <button className="ctl !min-h-8 !px-1.5" onClick={nextSlide} disabled={current >= slides - 1} aria-label="Next slide">
                <Icon.next />
              </button>
            </>
          )}
        </>
      )}
    </div>
  );
}
