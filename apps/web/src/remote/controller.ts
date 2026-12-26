// The controller's side of presenting: the workbench on a phone (or a laptop) steers a stage.
//
// Entry points:
//   a pairing link from a stage's QR code   /#pair=<secret>   (asks before it connects)
//   a stage window opened from this browser  openLocalStage()
//   a session saved earlier                  resumes on load
//
// Everything the workbench does to its engine is queued here and sent in small batches, so a
// drag that changes the molecule sixty times a second costs a handful of messages.

import { create } from "zustand";
import { type Mirror, buildSnapshot, getScene, notify, restingPositions, setMirror, setStage, useWorkspace } from "@/store/workspace";
import { floatsToText, fromBase64Url, randomBytes, toBase64Url } from "./bytes";
import { deviceId, deviceName, keepAwake, readJson, writeJson } from "./device";
import { type Carrier, type Envelope, Link } from "./link";
import { type CamPose, DEFAULT_STAGE, type Snapshot, type StageSettings, isNum, isObj, isStr, parseStagePatch } from "./protocol";

/** `offer`: a pairing link was opened and waits for the presenter to say yes. */
export type PresentPhase = "off" | "offer" | "pairing" | "connecting" | "live" | "lost";

interface PresentState {
  phase: PresentPhase;
  carrier: Carrier;
  brokers: number;
  /** Round trip to the stage, ms. */
  rtt: number | null;
  /** Hold: the stage keeps showing what it has while the presenter prepares the next thing. */
  hold: boolean;
  local: boolean;
  error: string | null;
}

export const usePresent = create<PresentState>(() => ({
  phase: "off",
  carrier: "none",
  brokers: 0,
  rtt: null,
  hold: false,
  local: false,
  error: null,
}));

const set = usePresent.setState;
const get = usePresent.getState;

const SAVED = "valence-present-session";
const SETTINGS = "valence-stage-settings";
const RESUME_FOR = 4 * 3600 * 1000;

type Item = ["o", string, unknown[]] | ["a", string, Record<string, unknown>] | ["p", string, number];

interface Session {
  link: Link;
  secret: Uint8Array;
  ready: boolean;
  nonce: string | null;
  /** The stage's link id, pinned by a ready addressed to this link. */
  stage: string | null;
  lastPong: number;
  lastGreet: number;
  timers: ReturnType<typeof setInterval>[];
}

let session: Session | null = null;
let cancelPairing: (() => void) | null = null;
let held: Snapshot | null = null;
/** The secret from a pairing link, held until the presenter confirms. */
let offered: { secret: Uint8Array; mode: Link["mode"] } | null = null;
let releaseWake: (() => void) | null = null;
let outbox: Item[] = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let camTimer: ReturnType<typeof setTimeout> | null = null;
let camPending: CamPose | null = null;
let camLast = 0;

// ---------------------------------------------------------------- starting

/** Called once the workbench is up: pair from the URL, or resume a recent session. */
export function startController() {
  const saved = readJson<Partial<StageSettings>>(SETTINGS);
  if (saved) useWorkspace.setState({ stage: { ...DEFAULT_STAGE, ...parseStagePatch(saved), blank: false } });
  const m = /(?:^#|&)(pair|pairLocal)=([A-Za-z0-9_-]{22})(?:&|$)/.exec(window.location.hash);
  if (m) {
    // the pairing key works once: take it out of the address bar and history
    history.replaceState(null, "", window.location.pathname);
    // a link can come from anywhere, so nothing is shown on another screen until the presenter agrees
    const local = m[1] === "pairLocal";
    offered = { secret: fromBase64Url(m[2]), mode: local ? "local" : "relay" };
    set({ phase: "offer", error: null, local });
    useWorkspace.setState({ panel: "present" });
    return;
  }
  const s = readJson<{ secret: string; at: number }>(SAVED);
  if (s?.secret && Date.now() - s.at < RESUME_FOR) void connect(fromBase64Url(s.secret), "relay");
}

/** The presenter agreed: pair with the stage whose code was scanned. */
export function acceptPairing() {
  const offer = offered;
  offered = null;
  if (offer) void pair(offer.secret, offer.mode);
}

export function declinePairing() {
  offered = null;
  set({ phase: "off" });
}

function secureEnough(): boolean {
  if (window.isSecureContext && crypto.subtle) return true;
  set({ phase: "off", error: "Presenting needs a secure page. Open Valence over https (the live site) and scan the stage's code again." });
  return false;
}

/** Pair with a stage from the secret in its QR code. */
async function pair(secret: Uint8Array, mode: Link["mode"]) {
  stopPresenting(false);
  if (!secureEnough()) return;
  set({ phase: "pairing", error: null, local: mode === "local" });
  const hello = { dev: deviceId(), name: deviceName() };
  const pending: { link?: Link; retry?: ReturnType<typeof setInterval>; giveUp?: ReturnType<typeof setTimeout> } = {};
  const cancel = () => {
    cancelPairing = null;
    clearInterval(pending.retry);
    clearTimeout(pending.giveUp);
    pending.link?.close();
  };
  cancelPairing = cancel;
  const link = await Link.open(secret, "controller", mode, {
    message: (e) => {
      if (cancelPairing !== cancel || e.t !== "welcome" || e.r !== link.id || !isObj(e.d) || !isStr(e.d.s, 64)) return;
      cancel();
      void connect(fromBase64Url(e.d.s), mode);
    },
    gap: () => {},
    status: (st) => {
      if (cancelPairing === cancel) set({ carrier: st.carrier, brokers: st.brokers });
    },
  });
  if (cancelPairing !== cancel) return link.close();
  pending.link = link;
  link.broadcast("hello", hello);
  pending.retry = setInterval(() => link.broadcast("hello", hello), 1500);
  pending.giveUp = setTimeout(() => {
    cancel();
    set({ phase: "off", error: mode === "local"
      ? "The stage did not answer. Choose Present from this computer on the stage again."
      : "The stage did not answer. That QR code may already have been used. Press P on the stage for a new one, then scan again." });
  }, 20000);
}

/** Present in a second window of this browser (a laptop driving a projector, say). */
export async function openLocalStage(): Promise<boolean> {
  const secret = randomBytes(16);
  const w = window.open(`/stage#local=${toBase64Url(secret)}`, "valence-stage", "popup,width=1280,height=720");
  if (!w) {
    notify("The browser blocked the stage window. Allow pop-ups for this site and try again.", "error");
    return false;
  }
  await connect(secret, "local");
  return true;
}

async function connect(secret: Uint8Array, mode: "relay" | "local") {
  stopPresenting(false);
  if (!secureEnough()) return;
  set({ phase: "connecting", error: null, local: mode === "local", rtt: null });
  if (mode === "relay") writeJson(SAVED, { secret: toBase64Url(secret), at: Date.now() });
  const s: Session = { link: null as unknown as Link, secret, ready: false, nonce: null, stage: null, lastPong: Date.now(), lastGreet: 0, timers: [] };
  session = s;
  s.link = await Link.open(secret, "controller", mode, {
    message: (e) => onMessage(s, e),
    gap: () => {},
    status: (st) => {
      if (session === s) set({ carrier: st.carrier, brokers: st.brokers });
    },
  });
  if (session !== s) {
    s.link.close();
    return;
  }
  greet(s);
  s.timers.push(
    setInterval(() => {
      if (!s.ready) greet(s);
    }, 1500),
    setInterval(() => {
      if (!s.ready) return;
      s.link.send("ping", { ts: Date.now() }, true);
      if (Date.now() - s.lastPong > 10000 && get().phase === "live") set({ phase: "lost" });
    }, 2500),
  );
  releaseWake ??= keepAwake();
}

/** Introduce this link to whichever stage holds the key; it answers with a ready addressed here. */
function greet(s: Session) {
  s.lastGreet = Date.now();
  s.link.broadcast("hello", { dev: deviceId(), name: deviceName() });
}

function onMessage(s: Session, e: Envelope) {
  if (session !== s) return;
  const d = e.d;
  const directed = e.r === s.link.id;
  // only the pinned stage, writing to this link, may end the session or touch the connection
  const fromStage = directed && e.i === s.stage;
  switch (e.t) {
    case "ready":
      // the answer to this link's own hello: the one message that can pin a stage
      if (!directed || !isObj(d) || !isStr(d.nonce, 64)) return;
      s.stage = e.i;
      s.link.to = e.i;
      s.nonce = d.nonce;
      sendSnapshot(s);
      if (!s.ready) {
        s.ready = true;
        s.lastPong = Date.now();
        setMirror(mirror);
        if (s.link.mode === "relay") writeJson(SAVED, { secret: toBase64Url(s.secret), at: Date.now() });
      }
      set({ phase: "live" });
      break;
    case "resync":
      if (fromStage) {
        sendSnapshot(s);
      } else if (Date.now() - s.lastGreet > 1000) {
        // a stage this link has not met (it reloaded, or a window just opened): start over with it
        greet(s);
      }
      break;
    case "pong":
      if (fromStage && isObj(d) && isNum(d.ts, 0, 1e13)) {
        s.lastPong = Date.now();
        set({ rtt: Math.max(0, Date.now() - d.ts), ...(get().phase === "lost" ? { phase: "live" } : {}) });
      }
      break;
    case "rtc":
      if (fromStage) void s.link.rtc(d);
      break;
    case "bye":
      if (!fromStage) return;
      stopPresenting(false);
      writeJson(SAVED, null);
      notify(isObj(d) && d.reason === "ended" ? "The stage ended the presentation." : "Another device took over the stage.");
      break;
  }
}

function sendSnapshot(s: Session) {
  if (!s.nonce) return;
  // a snapshot supersedes anything still queued
  outbox = [];
  // A resync (including a projector reload) must not reveal work prepared on Hold.
  const snap = held ? { ...held, nonce: s.nonce, stage: useWorkspace.getState().stage } : buildSnapshot(s.nonce);
  if (snap) s.link.send("snap", snap);
}

/** Stop presenting. `tell` lets the stage know so it can show its pairing code again. */
export function stopPresenting(tell = true) {
  const s = session;
  session = null;
  if (s) {
    if (tell) s.link?.send("bye");
    s.timers.forEach(clearInterval);
    const link = s.link;
    // give the goodbye a moment to leave
    if (link) setTimeout(() => link.close(), tell ? 600 : 0);
  }
  if (tell) {
    writeJson(SAVED, null);
    const { stage } = useWorkspace.getState();
    if (stage.blank) useWorkspace.setState({ stage: { ...stage, blank: false } });
  }
  cancelPairing?.();
  held = null;
  if (camTimer) clearTimeout(camTimer);
  if (flushTimer) clearTimeout(flushTimer);
  camTimer = flushTimer = null;
  camPending = null;
  offered = null;
  setMirror(null);
  releaseWake?.();
  releaseWake = null;
  outbox = [];
  set({ phase: "off", carrier: "none", brokers: 0, rtt: null, hold: false });
}

// ---------------------------------------------------------------- the mirror

const queue = (item: Item) => {
  const s = session;
  if (!s?.ready) return;
  const last = outbox[outbox.length - 1];
  // a drag or a twist only needs its latest position
  if (last && last[0] === "o" && item[0] === "o" && last[1] === item[1]) {
    if (item[1] === "twist_set" || (item[1] === "drag_to" && last[2][0] === item[2][0])) {
      outbox[outbox.length - 1] = item;
      return;
    }
  }
  outbox.push(item);
  if (!flushTimer) flushTimer = setTimeout(flush, get().carrier === "relay" ? 45 : 16);
};

function flush() {
  flushTimer = null;
  const s = session;
  if (!s?.ready || outbox.length === 0) return;
  s.link.send("batch", { items: outbox });
  outbox = [];
}

const mirror: Mirror = {
  op(m, a) {
    if (!get().hold) queue(["o", m, a]);
  },
  act(k, d = {}) {
    // stage settings (blank, captions) work during a hold too
    if (get().hold && k !== "stage") return;
    queue(["a", k, d]);
  },
  rest() {
    if (get().hold) return;
    const r = restingPositions();
    if (r) queue(["p", floatsToText(r.xyz), r.sig]);
  },
  camera(pose) {
    if (get().hold || useWorkspace.getState().stage.camera !== "follow") return;
    camPending = pose;
    const gap = get().carrier === "relay" ? 70 : 30;
    const wait = Math.max(0, camLast + gap - Date.now());
    if (camTimer) return;
    camTimer = setTimeout(() => {
      camTimer = null;
      const p = camPending;
      camPending = null;
      if (!p || !session?.ready || get().hold) return;
      camLast = Date.now();
      session.link.send("cam", p, true);
    }, wait);
  },
};

// ---------------------------------------------------------------- presenter controls

export function setHold(hold: boolean) {
  if (get().hold === hold) return;
  held = hold ? buildSnapshot(session?.nonce ?? "") : null;
  // A phone reload loses the in-memory snapshot. Do not automatically publish
  // its autosaved draft to the room on a fresh page load.
  if (session?.link.mode === "relay") {
    writeJson(SAVED, hold ? null : { secret: toBase64Url(session.secret), at: Date.now() });
  }
  set({ hold });
  // back from a hold: the stage catches up in one step
  if (!hold && session?.ready) sendSnapshot(session);
}

/** Change what the big screen shows, and remember it for next time. */
export function updateStage(patch: Partial<StageSettings>) {
  setStage(patch);
  // switching to follow: the stage should take up this view straight away
  if (patch.camera === "follow") {
    const pose = getScene()?.cameraPose();
    if (pose) mirror.camera(pose);
  }
  const { blank: _blank, ...keep } = useWorkspace.getState().stage;
  void _blank;
  writeJson(SETTINGS, keep);
}

export const presenting = () => get().phase !== "off";
