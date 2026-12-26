"use client";

import { useEffect, useState } from "react";
import { openPairing, returnToPairing, stageFrame, togglePairing, useStage } from "@/remote/stage";
import { applyStage, useWorkspace } from "@/store/workspace";
import { Formula, Icon, Mark } from "../ui";
import { QrCode } from "./QrCode";

type ScreenProps = { fullscreen: () => void };

function Fullscreen({ fullscreen }: ScreenProps) {
  const [full, setFull] = useState(!!document.fullscreenElement);
  useEffect(() => {
    const sync = () => setFull(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);
  if (!document.fullscreenEnabled) return null;
  return (
    <button onClick={fullscreen} title="Full screen (F)" aria-pressed={full}>
      <svg width="17" height="17" viewBox="0 0 20 20" stroke="currentColor" strokeWidth="1.6" fill="none" aria-hidden="true">
        <path d={full ? "M2 7h5V2m6 0v5h5M2 13h5v5m6 0v-5h5" : "M2 8V2h6m4 0h6v6M2 12v6h6m4 0h6v-6"} />
      </svg>
      {full ? "Exit full screen" : "Full screen"}
    </button>
  );
}

function Code({ url }: { url: string }) {
  return (
    <a href={url} className="stage-code" data-testid="pair-link" aria-label="Copy pairing link from the context menu" onClick={(e) => e.preventDefault()}>
      <QrCode value={url} label="Scan with your phone to control this display" />
    </a>
  );
}

function PreviewLabel() {
  const title = useWorkspace((s) => s.title);
  const summary = useWorkspace((s) => s.summary);
  const spinning = useWorkspace((s) => s.stage.camera === "turntable");
  if (!summary || !title) return null;
  return (
    <div className="stage-sample">
      <div>
        <strong>{title.name}</strong>
        <span><Formula value={summary.formula} /> <span aria-hidden="true"> · </span> {summary.mw.toFixed(2)} g/mol</span>
      </div>
      <button onClick={() => applyStage({ ...useWorkspace.getState().stage, camera: spinning ? "auto" : "turntable" })}>
        {spinning ? <Icon.pause /> : <Icon.next />}{spinning ? "Pause rotation" : "Rotate model"}
      </button>
    </div>
  );
}

export function Pairing({ fullscreen }: ScreenProps) {
  const { phase, pairUrl, localUrl, loopback, controller, local, brokers, error } = useStage();
  const bootError = useWorkspace((s) => s.bootError);
  const problem = error ?? (bootError && "This display needs WebGL 2 and WebAssembly. Try reloading in a current browser.");
  const connecting = phase === "connecting";
  const waiting = !pairUrl || connecting;
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setSlow(true), 8000);
    return () => clearTimeout(id);
  }, []);
  const disconnected = slow && !brokers && !local && !connecting;
  return (
    <div className="stage-setup">
      <header>
        <div className="stage-brand"><Mark size={25} />Valence <span>Stage</span></div>
        <Fullscreen fullscreen={fullscreen} />
      </header>
      <PreviewLabel />
      <section aria-labelledby="pair-title" className="stage-pair">
        <div className="stage-pair-inner">
          <h1 id="pair-title" data-testid="stage-heading" aria-live="polite">
            {problem ? "Display unavailable" : connecting ? "Connecting…" : "Scan to present"}
          </h1>
          <p>{problem || (connecting
            ? local ? "Waiting for the workbench on this computer." : controller ? `${controller} is connecting to this screen.` : "Reconnecting to your presenter."
            : <>Scan with your phone’s camera, open the link and tap <strong>Connect</strong> to control this screen.</>)}</p>
          {!problem && (waiting ? (
            <div className="stage-pending" role="status"><span className="dot" data-state="busy" />{connecting ? "Waiting for the lesson" : "Preparing code"}</div>
          ) : (
            <>
              <Code url={pairUrl} />
              <div className="stage-code-actions">
                Single-use code
                <button onClick={() => void openPairing()} title="Replace this code (P)">
                  <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                    <path d="M16 7a6.5 6.5 0 1 0 .5 5M16 2v5h-5" />
                  </svg>New code
                </button>
              </div>
            </>
          ))}
          {loopback && pairUrl && !disconnected && <p className="stage-host">Your phone will open {new URL(pairUrl).hostname}</p>}
          {disconnected && !problem && <p role="status" className="stage-warning">Cannot reach the phone relay. Check your connection or present from this computer.</p>}
        </div>
      </section>
      <footer>
        <div className="stage-keys"><kbd>F</kbd> Full screen <kbd>P</kbd> New code <kbd>0</kbd> Reframe</div>
        {localUrl && <a href={localUrl} target="_blank" rel="noopener" data-testid="present-here"><Icon.screen />Present from this computer</a>}
      </footer>
    </div>
  );
}

export function StageControls({ fullscreen }: ScreenProps) {
  const { phase, carrier, controller, pairUrl } = useStage();
  const offline = phase === "offline";
  const how = carrier === "direct" ? "Direct" : carrier === "local" ? "Same computer" : carrier === "relay" ? "Relay" : "Reconnecting…";
  return (
    <aside className="stage-controls" data-phase={phase} data-carrier={carrier} data-testid="stage-status" data-pairing={!!pairUrl}>
      <div role="status" key={phase}>
        <span className="dot" data-state={offline ? "warn" : "live"} />
        {offline ? "Presenter disconnected" : `${controller ?? "Presenter"} · ${how}`}
      </div>
      <div className="stage-actions">
        {offline ? <button onClick={returnToPairing}>End session</button> : <button onClick={stageFrame} title="Reframe (0)">Reframe</button>}
        <button onClick={togglePairing} title="Switch presenter (P)">{pairUrl ? "Hide code" : "Switch presenter"}</button>
        <Fullscreen fullscreen={fullscreen} />
      </div>
      {pairUrl && <><Code url={pairUrl} /><p>Scan and tap Connect to take control.</p></>}
    </aside>
  );
}
