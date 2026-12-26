"use client";

import { useEffect } from "react";
import { acceptPairing, declinePairing, openLocalStage, setHold, stopPresenting, updateStage, usePresent } from "@/remote/controller";
import { addSlide, initDeck, moveSlide, nextSlide, prevSlide, removeSlide, showSlide, useDeck } from "@/remote/deck";
import type { CameraMode, LabelMode, StageSettings } from "@/remote/protocol";
import { clearReference, freezeReference, frame, notify, setPanel, useWorkspace } from "@/store/workspace";
import { Formula, Icon, Section, Sheet, SheetHeader } from "../ui";

export function carrierName(c: string) {
  return c === "direct" ? "Direct link" : c === "local" ? "Same computer" : c === "relay" ? "Relay" : "No connection";
}

function Seg<T extends string | number>({ value, options, onChange, label }: { value: T; options: { id: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={String(o.id)} data-on={value === o.id} aria-pressed={value === o.id} onClick={() => onChange(o.id)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Toggle({ label, hint, on, onChange, testid }: { label: string; hint?: string; on: boolean; onChange: (v: boolean) => void; testid?: string }) {
  return (
    <button className="row flex w-full items-center gap-3 rounded-ctl px-2 py-2 text-left" role="switch" aria-checked={on} onClick={() => onChange(!on)} data-testid={testid}>
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] text-ink">{label}</span>
        {hint && <span className="block text-[12px] leading-snug text-ink-3">{hint}</span>}
      </span>
      <span className="switch" data-on={on} />
    </button>
  );
}

export function PresentPanel() {
  const open = useWorkspace((s) => s.panel === "present");
  useEffect(() => {
    if (open) void initDeck();
  }, [open]);
  return (
    <Sheet open={open} from="right" label="Present" className="dock absolute inset-y-0 right-0 z-30 flex w-[min(400px,100%)] flex-col border-l">
      <SheetHeader title="Present" onClose={() => setPanel("present")} />
      <div className="scroll min-h-0 flex-1">
        <Connection />
        <CameraSection />
        <OnScreen />
        <CaptionSection />
        <Lesson />
        <Compare />
      </div>
    </Sheet>
  );
}

// ---------------------------------------------------------------- connection

function Connection() {
  const local = usePresent((s) => s.local);
  const phase = usePresent((s) => s.phase);
  const carrier = usePresent((s) => s.carrier);
  const rtt = usePresent((s) => s.rtt);
  const hold = usePresent((s) => s.hold);
  const error = usePresent((s) => s.error);
  const blank = useWorkspace((s) => s.stage.blank);
  // the workbench only ever renders in the browser
  const stageUrl = `${window.location.origin}/stage`;

  if (phase === "offer") {
    return (
      <Section title="Big screen">
        <div data-testid="pair-offer">
          <p className="text-[13px] leading-snug text-ink">{local ? "Connect to the stage on this computer?" : "Connect to the screen you just scanned?"}</p>
          <p className="mt-1 text-[12.5px] leading-snug text-ink-3">Everything on this workbench, including the molecule open now, will show on that screen until you stop.</p>
          <div className="mt-2.5 flex gap-1.5">
            <button className="ctl ctl-solid flex-1" onClick={acceptPairing} data-testid="pair-accept">
              <Icon.screen />
              Connect
            </button>
            <button className="ctl ctl-quiet" onClick={declinePairing}>
              Not now
            </button>
          </div>
        </div>
      </Section>
    );
  }

  if (phase === "off" || phase === "pairing" || phase === "connecting") {
    const busy = phase !== "off";
    return (
      <Section title="Big screen">
        {busy ? (
          <div className="flex items-center gap-2.5 py-1">
            <span className="dot" data-state="busy" />
            <span className="flex-1 text-[13px]">{phase === "pairing" ? "Pairing with the stage…" : "Connecting to the stage…"}</span>
            <button className="ctl ctl-quiet" onClick={() => stopPresenting()}>
              Cancel
            </button>
          </div>
        ) : (
          <>
            <p className="text-[13px] leading-snug text-ink-2">On the computer that drives the screen or projector, open this address, then scan the code it shows with your phone&apos;s camera.</p>
            <div className="mt-2 flex items-center gap-1.5">
              <code className="code field flex min-w-0 flex-1 items-center truncate text-[12.5px]">{stageUrl}</code>
              <button
                className="ctl ctl-quiet shrink-0 !px-2.5"
                aria-label="Copy the stage address"
                onClick={() => {
                  navigator.clipboard.writeText(stageUrl).then(
                    () => notify("Stage address copied."),
                    () => window.prompt("Copy this address", stageUrl),
                  );
                }}
              >
                <Icon.copy />
              </button>
            </div>
            <p className="mt-3 text-[12.5px] leading-snug text-ink-3">Presenting from this computer to a second screen or projector? Open the stage in its own window and drag it there.</p>
            <button className="ctl ctl-quiet mt-1.5 w-full" onClick={() => void openLocalStage()} data-testid="open-local-stage">
              <Icon.screen />
              Open a stage window
            </button>
          </>
        )}
        {error && <p className="mt-2 text-[12.5px] leading-snug text-alert">{error}</p>}
      </Section>
    );
  }

  return (
    <Section
      title="Big screen"
      action={
        <span className="num text-[12px] text-ink-3">
          {carrierName(carrier)}
          {rtt !== null && ` · ${rtt} ms`}
        </span>
      }
    >
      <div className="flex items-center gap-2.5" data-testid="present-status" data-phase={phase}>
        <span className="dot" data-state={phase === "live" ? (hold ? "busy" : "live") : "warn"} />
        <span className="flex-1 text-[13px]">{phase === "lost" ? "Connection lost, reconnecting…" : hold ? "On hold: the stage is frozen" : "Live on the big screen"}</span>
      </div>
      <div className="mt-3 grid grid-cols-3 gap-1.5">
        <button className="ctl ctl-quiet" data-on={hold} aria-pressed={hold} onClick={() => setHold(!hold)} data-testid="present-hold">
          <Icon.pause />
          Hold
        </button>
        <button className="ctl ctl-quiet" data-on={blank} aria-pressed={blank} onClick={() => updateStage({ blank: !blank })} data-testid="present-blank">
          <Icon.blank />
          Blank
        </button>
        <button className="ctl ctl-quiet" onClick={() => stopPresenting()} data-testid="present-stop">
          <Icon.close />
          Stop
        </button>
      </div>
      <p className="mt-2 text-[12px] leading-snug text-ink-3">
        {hold ? "Prepare the next molecule here. Release Hold and the stage catches up in one step." : "Hold freezes the stage while you prepare. Blank fades it to black."}
      </p>
    </Section>
  );
}

// ---------------------------------------------------------------- camera

function CameraSection() {
  const camera = useWorkspace((s) => s.stage.camera);
  const spin = useWorkspace((s) => s.stage.spin);
  return (
    <Section title="Stage camera">
      <Seg<CameraMode>
        label="Stage camera"
        value={camera}
        onChange={(v) => updateStage({ camera: v })}
        options={[
          { id: "follow", label: "Follow me" },
          { id: "auto", label: "Auto frame" },
          { id: "turntable", label: "Turntable" },
        ]}
      />
      <p className="mt-2 text-[12px] leading-snug text-ink-3">
        {camera === "follow" ? "The stage turns and zooms as you do, re-framed for its wider screen." : camera === "auto" ? "The stage keeps the molecule framed in its own three-quarter view." : "The stage turns the model slowly on its own."}
      </p>
      {camera === "turntable" && (
        <label className="mt-2 flex items-center gap-3 text-[12.5px] text-ink-2">
          Speed
          <input type="range" className="flex-1" min={0.3} max={4} step={0.1} value={spin} onChange={(e) => updateStage({ spin: Number(e.target.value) })} aria-label="Turntable speed" />
        </label>
      )}
      <button className="ctl ctl-quiet mt-2 w-full" onClick={frame}>
        Re-frame the molecule
      </button>
    </Section>
  );
}

// ---------------------------------------------------------------- overlays

function OnScreen() {
  const st = useWorkspace((s) => s.stage);
  const set = (patch: Partial<StageSettings>) => updateStage(patch);
  return (
    <Section title="On the screen">
      <div className="-mx-2">
        <Toggle label="Name and formula" on={st.title} onChange={(v) => set({ title: v })} />
        <Toggle label="Live readout" hint="Energy, point group, dipole, orbital" on={st.readout} onChange={(v) => set({ readout: v })} />
        <Toggle label="Selection details" hint="Tap an atom or bond to describe it" on={st.details} onChange={(v) => set({ details: v })} />
        <Toggle label="Spotlight the selection" hint="A pulsing ring the room can follow" on={st.spotlight} onChange={(v) => set({ spotlight: v })} testid="toggle-spotlight" />
        <Toggle label="R/S and E/Z labels" on={st.stereo} onChange={(v) => set({ stereo: v })} />
        <Toggle label="Describe mechanisms" hint="Curly arrows and ring flips are narrated" on={st.narrate} onChange={(v) => set({ narrate: v })} />
        <Toggle label="Scale bar" on={st.scale} onChange={(v) => set({ scale: v })} />
      </div>
      <div className="mt-3 space-y-2.5">
        <div>
          <div className="label mb-1.5">Element labels</div>
          <Seg<LabelMode>
            label="Element labels"
            value={st.labels}
            onChange={(v) => set({ labels: v })}
            options={[
              { id: "off", label: "Off" },
              { id: "hetero", label: "Not C, H" },
              { id: "heavy", label: "Not H" },
              { id: "all", label: "All" },
            ]}
          />
        </div>
        <div>
          <div className="label mb-1.5">Text size</div>
          <Seg<number>
            label="Text size"
            value={st.size}
            onChange={(v) => set({ size: v })}
            options={[
              { id: 0, label: "S" },
              { id: 1, label: "M" },
              { id: 2, label: "L" },
              { id: 3, label: "XL" },
            ]}
          />
        </div>
        <div>
          <div className="label mb-1.5">Background</div>
          <Seg<StageSettings["ground"]>
            label="Background"
            value={st.ground}
            onChange={(v) => set({ ground: v })}
            options={[
              { id: "white", label: "White" },
              { id: "grid", label: "Grid" },
              { id: "graphite", label: "Graphite" },
              { id: "black", label: "Black" },
            ]}
          />
        </div>
      </div>
    </Section>
  );
}

function CaptionSection() {
  const caption = useWorkspace((s) => s.stage.caption);
  const on = useWorkspace((s) => s.stage.captionOn);
  return (
    <Section title="Caption" action={<span className="switch cursor-pointer" data-on={on} role="switch" aria-checked={on} aria-label="Show the caption" tabIndex={0} onClick={() => updateStage({ captionOn: !on })} onKeyDown={(e) => (e.key === " " || e.key === "Enter") && updateStage({ captionOn: !on })} />}>
      <textarea
        className="field !min-h-[64px] resize-none py-2 leading-snug"
        placeholder="A line for the room: a question, a hint, today's topic"
        maxLength={280}
        value={caption}
        onChange={(e) => updateStage({ caption: e.target.value, ...(e.target.value && !on ? { captionOn: true } : {}) })}
        aria-label="Caption text"
        data-testid="caption-input"
      />
    </Section>
  );
}

// ---------------------------------------------------------------- lesson deck

function Lesson() {
  const slides = useDeck((s) => s.slides);
  const current = useDeck((s) => s.current);
  return (
    <Section
      title="Lesson"
      action={
        slides.length > 0 && (
          <div className="flex items-center gap-1">
            <button className="ctl !min-h-8 !px-1.5" onClick={prevSlide} disabled={current <= 0} aria-label="Previous slide">
              <Icon.prev />
            </button>
            <span className="num w-10 text-center text-[12px] text-ink-2">
              {current >= 0 ? current + 1 : "–"}/{slides.length}
            </span>
            <button className="ctl !min-h-8 !px-1.5" onClick={nextSlide} disabled={current >= slides.length - 1} aria-label="Next slide">
              <Icon.next />
            </button>
          </div>
        )
      }
    >
      {slides.length === 0 && <p className="mb-2 text-[12.5px] leading-snug text-ink-2">Line up molecules for a class: each slide keeps its exact shape, view and caption. Step through them from the bar at the top.</p>}
      <ol className="space-y-1">
        {slides.map((s, i) => (
          <li key={s.id} className="row group flex items-center gap-1 rounded-ctl pl-2" data-on={i === current}>
            <button className="flex min-w-0 flex-1 items-center gap-2.5 py-1.5 text-left" onClick={() => showSlide(i)}>
              <span className={`num grid size-6 shrink-0 place-items-center rounded-full text-[11.5px] font-bold ${i === current ? "bg-ink text-black" : "border border-line-strong text-ink-2"}`}>{i + 1}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px]">{s.name}</span>
                <span className="block truncate text-[11.5px] text-ink-3">
                  <Formula value={s.formula} />
                  {s.caption && ` · “${s.caption}”`}
                </span>
              </span>
            </button>
            <button className="ctl !min-h-8 !px-1" onClick={() => moveSlide(i, -1)} disabled={i === 0} aria-label={`Move ${s.name} up`}>
              <Icon.up />
            </button>
            <button className="ctl !min-h-8 !px-1" onClick={() => moveSlide(i, 1)} disabled={i === slides.length - 1} aria-label={`Move ${s.name} down`}>
              <Icon.down />
            </button>
            <button className="ctl !min-h-8 !px-1" onClick={() => removeSlide(i)} aria-label={`Remove ${s.name}`}>
              <Icon.trash />
            </button>
          </li>
        ))}
      </ol>
      <button className="ctl ctl-quiet mt-2 w-full" onClick={addSlide} data-testid="add-slide">
        <Icon.plus />
        Add this molecule
      </button>
    </Section>
  );
}

// ---------------------------------------------------------------- compare

function Compare() {
  const compare = useWorkspace((s) => s.compare);
  const flat = useWorkspace((s) => s.flat);
  return (
    <Section title="Compare shapes">
      {compare.on ? (
        <>
          <div className="flex items-baseline justify-between text-[13px]">
            <span className="text-ink-2">Moved from the ghost</span>
            <span className="num" data-testid="compare-rmsd">
              {compare.rmsd < 0 ? "different atoms" : `${compare.rmsd.toFixed(3)} Å`}
            </span>
          </div>
          <div className="flex items-baseline justify-between text-[13px]">
            <span className="text-ink-2">Energy change</span>
            <span className={`num ${compare.dE < -0.005 ? "text-signal" : compare.dE > 0.005 ? "text-alert" : ""}`}>
              {compare.dE > 0 ? "+" : ""}
              {compare.dE.toFixed(2)} kcal/mol
            </span>
          </div>
          <button className="ctl ctl-quiet mt-2 w-full" onClick={clearReference}>
            Clear the ghost
          </button>
        </>
      ) : (
        <>
          <p className="text-[12.5px] leading-snug text-ink-2">Freeze the shape you have now as a ghost outline. Then flip a ring or twist a bond and the room sees both, with how far and how much energy it moved.</p>
          <button className="ctl ctl-quiet mt-2 w-full" disabled={flat} onClick={freezeReference} data-testid="compare-freeze">
            Freeze this shape
          </button>
        </>
      )}
    </Section>
  );
}
