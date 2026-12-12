// The remote link: one encrypted, ordered message stream between a stage and a controller.
//
// Carriers, best first:
//   direct  WebRTC data channel, phone to computer, negotiated over the relay
//   local   BroadcastChannel, when both windows are in the same browser
//   relay   two public MQTT brokers at once; either one can go down without dropping the link
//
// Every frame is sealed (see seal.ts) before it reaches a carrier, so the brokers and anyone
// listening on them see only ciphertext. Messages carry a per-sender sequence number: the
// receiver drops repeats (the relay delivers each frame twice, once per broker), holds early
// arrivals until the gap fills, and reports a gap it cannot fill so the session can resync.
//
// Messages meant for one end carry that end's link id (`r`). Link ids are new every time a link
// opens, so a frame recorded from an earlier link and played back later is addressed to an id
// that no longer exists and is dropped before it reaches the session.

import { concat, deflate, fromUtf8, inflate, randomId, utf8 } from "./bytes";
import { Mqtt, type MqttState } from "./mqtt";
import { type Direction, type Keys, deriveKeys, open, seal } from "./seal";

export const BROKERS = ["wss://broker.emqx.io:8084/mqtt", "wss://broker.hivemq.com:8884/mqtt"];
const ICE: RTCIceServer[] = [{ urls: ["stun:stun.l.google.com:19302", "stun:stun.cloudflare.com:3478"] }];

const CHUNK = 48 * 1024;
const MAX_MESSAGE = 8 * 1024 * 1024;
const COMPRESS_OVER = 600;
const GAP_WAIT = 1500;

export type Role = "stage" | "controller";
export type Carrier = "direct" | "local" | "relay" | "none";

export interface Envelope {
  /** Sender link id. */
  i: string;
  /** Sequence number: ordered stream, or the unordered counter when `u` is set. */
  n: number;
  /** Message type. */
  t: string;
  d?: unknown;
  u?: 1;
  /** Recipient link id; absent on a broadcast (a hello, or a stage looking for its controller). */
  r?: string;
}

export interface LinkStatus {
  carrier: Carrier;
  /** How many relay brokers are connected right now. */
  brokers: number;
}

export interface LinkHandlers {
  message(e: Envelope): void;
  /** Messages from this sender were lost: ask it for a fresh snapshot. */
  gap(sender: string): void;
  status(s: LinkStatus): void;
}

interface Peer {
  next: number;
  lastU: number;
  held: Map<number, Envelope>;
  timer: ReturnType<typeof setTimeout> | null;
}

export class Link {
  /** This end's sender id; a new one for every link, so replays of older links never match. */
  readonly id = randomId(9);
  /** The other end's link id once the session has pinned it: where `send` addresses messages. */
  to: string | null = null;
  private out: Direction;
  private in: Direction;
  private brokers: Mqtt[] = [];
  private bc: BroadcastChannel | null = null;
  private pc: RTCPeerConnection | null = null;
  private dc: RTCDataChannel | null = null;
  private seq = 0;
  private useq = 0;
  private msgId = 1;
  private peers = new Map<string, Peer>();
  private parts = new Map<number, { got: (Uint8Array | undefined)[]; count: number; at: number }>();
  private done = new Set<number>();
  private closed = false;
  private lastStatus = "";
  /** Frames are opened one at a time so decryption can never reorder them. */
  private inbox: Promise<void> = Promise.resolve();

  private constructor(
    private keys: Keys,
    role: Role,
    readonly mode: "relay" | "local",
    private h: LinkHandlers,
  ) {
    this.out = role === "stage" ? "s" : "c";
    this.in = role === "stage" ? "c" : "s";
  }

  static async open(secret: Uint8Array, role: Role, mode: "relay" | "local", h: LinkHandlers): Promise<Link> {
    const link = new Link(await deriveKeys(secret), role, mode, h);
    link.start();
    return link;
  }

  private start() {
    if (this.mode === "local") {
      this.bc = new BroadcastChannel(this.keys.local);
      this.bc.onmessage = (e) => {
        if (e.data instanceof Uint8Array) this.receive(e.data);
      };
    } else {
      const inbound = `${this.keys.topic}/${this.in}`;
      for (const url of BROKERS) {
        const m = new Mqtt(
          url,
          (topic, payload) => {
            if (topic === inbound) this.receive(payload);
          },
          () => this.report(),
        );
        m.subscribe(inbound);
        this.brokers.push(m);
      }
    }
    this.report();
  }

  get status(): LinkStatus {
    const brokers = this.brokers.filter((b) => b.state === "up").length;
    const carrier: Carrier = this.dc?.readyState === "open" ? "direct" : this.bc ? "local" : brokers > 0 ? "relay" : "none";
    return { carrier, brokers };
  }

  private report() {
    const s = this.status;
    const key = `${s.carrier}:${s.brokers}`;
    if (key === this.lastStatus || this.closed) return;
    this.lastStatus = key;
    this.h.status(s);
  }

  // ------------------------------------------------------------------ sending

  /** Queue a message for the pinned peer (`to`). Unordered messages (camera, pings) skip the ordering buffer. */
  send(t: string, d?: unknown, unordered = false): void {
    this.emit(t, d, unordered, this.to);
  }

  /** Queue a message for one particular link. */
  sendTo(to: string, t: string, d?: unknown): void {
    this.emit(t, d, false, to);
  }

  /** Queue a message for whoever holds the key. */
  broadcast(t: string, d?: unknown): void {
    this.emit(t, d, false, null);
  }

  private emit(t: string, d: unknown, unordered: boolean, to: string | null) {
    if (this.closed) return;
    const env: Envelope = unordered ? { i: this.id, n: ++this.useq, t, d, u: 1 } : { i: this.id, n: ++this.seq, t, d };
    if (to) env.r = to;
    void this.encodeAndSend(env);
  }

  private sending: Promise<void> = Promise.resolve();

  private encodeAndSend(env: Envelope): Promise<void> {
    // sealing is asynchronous; chain it so frames leave in the order they were queued
    this.sending = this.sending.then(async () => {
      let body: Uint8Array = utf8.encode(JSON.stringify(env));
      let flags = 0;
      // the stage's messages are small, and older phones (iOS before 16.4) cannot inflate
      if (this.out === "c" && body.length > COMPRESS_OVER && typeof CompressionStream !== "undefined") {
        body = await deflate(body);
        flags |= 1;
      }
      const frames: Uint8Array[] = [];
      if (body.length <= CHUNK) {
        frames.push(concat([Uint8Array.of(flags), body]));
      } else {
        const id = this.msgId++;
        const total = Math.ceil(body.length / CHUNK);
        for (let k = 0; k < total; k++) {
          const head = new Uint8Array(9);
          const v = new DataView(head.buffer);
          head[0] = flags | 2;
          v.setUint32(1, id);
          v.setUint16(5, k);
          v.setUint16(7, total);
          frames.push(concat([head, body.subarray(k * CHUNK, (k + 1) * CHUNK)]));
        }
      }
      for (const f of frames) this.transmit(await seal(this.keys, this.out, f));
    });
    return this.sending;
  }

  private transmit(bytes: Uint8Array) {
    if (this.dc?.readyState === "open") {
      try {
        this.dc.send(bytes as unknown as ArrayBuffer);
        return;
      } catch {
        // a channel that just died: fall through to the relay
      }
    }
    if (this.bc) {
      this.bc.postMessage(bytes);
      return;
    }
    const topic = `${this.keys.topic}/${this.out}`;
    for (const b of this.brokers) b.publish(topic, bytes);
  }

  // ------------------------------------------------------------------ receiving

  private receive(bytes: Uint8Array) {
    this.inbox = this.inbox.then(() => this.decode(bytes)).catch(() => {});
  }

  private async decode(bytes: Uint8Array) {
    if (this.closed) return;
    const frame = await open(this.keys, this.in, bytes);
    if (!frame || frame.length < 1) return;
    const flags = frame[0];
    let body: Uint8Array | null;
    if (flags & 2) {
      if (frame.length < 9) return;
      const v = new DataView(frame.buffer, frame.byteOffset, frame.byteLength);
      const id = v.getUint32(1);
      const k = v.getUint16(5);
      const total = v.getUint16(7);
      if (total === 0 || k >= total || total * CHUNK > MAX_MESSAGE * 2 || this.done.has(id)) return;
      body = this.collect(id, k, total, frame.subarray(9));
      if (!body) return;
    } else {
      body = frame.subarray(1);
    }
    if (flags & 1) {
      try {
        body = await inflate(body, MAX_MESSAGE);
      } catch {
        return;
      }
    }
    let env: Envelope;
    try {
      env = JSON.parse(fromUtf8.decode(body)) as Envelope;
    } catch {
      return;
    }
    if (typeof env !== "object" || env === null || typeof env.i !== "string" || env.i.length > 32 || typeof env.t !== "string" || env.t.length > 24) return;
    if (!Number.isSafeInteger(env.n) || env.n < 1) return;
    // addressed to another link (or to an earlier link of this end): not ours
    if (env.r !== undefined && env.r !== this.id) return;
    this.order(env);
  }

  private collect(id: number, k: number, total: number, data: Uint8Array): Uint8Array | null {
    const now = Date.now();
    for (const [key, p] of this.parts) if (now - p.at > 15000) this.parts.delete(key);
    let p = this.parts.get(id);
    if (!p) {
      if (this.parts.size > 16) return null;
      p = { got: new Array(total), count: 0, at: now };
      this.parts.set(id, p);
    }
    if (p.got.length !== total || p.got[k]) return null;
    p.got[k] = data.slice();
    p.count++;
    if (p.count < total) return null;
    this.parts.delete(id);
    this.done.add(id);
    if (this.done.size > 64) this.done.delete(this.done.values().next().value as number);
    return concat(p.got as Uint8Array[]);
  }

  private peer(i: string, first: number): Peer {
    let p = this.peers.get(i);
    if (!p) {
      // a sender we have not heard from yet starts wherever it is now
      p = { next: first, lastU: 0, held: new Map(), timer: null };
      this.peers.set(i, p);
      if (this.peers.size > 32) this.peers.delete(this.peers.keys().next().value as string);
    }
    return p;
  }

  private order(env: Envelope) {
    if (env.u) {
      const p = this.peer(env.i, 1);
      if (env.n <= p.lastU) return;
      p.lastU = env.n;
      this.h.message(env);
      return;
    }
    const p = this.peer(env.i, env.n);
    if (env.n < p.next) return; // a repeat or a replay
    if (env.n > p.next) {
      if (p.held.size < 400) p.held.set(env.n, env);
      p.timer ??= setTimeout(() => this.skip(env.i), GAP_WAIT);
      return;
    }
    this.flush(p, env);
  }

  private flush(p: Peer, env: Envelope) {
    this.h.message(env);
    p.next = env.n + 1;
    for (let e = p.held.get(p.next); e; e = p.held.get(p.next)) {
      p.held.delete(p.next);
      this.h.message(e);
      p.next++;
    }
    if (p.held.size === 0 && p.timer) {
      clearTimeout(p.timer);
      p.timer = null;
    }
  }

  /** The gap did not fill in time: continue from what we have and ask for a resync. */
  private skip(i: string) {
    const p = this.peers.get(i);
    if (!p) return;
    p.timer = null;
    if (p.held.size === 0) return;
    const first = Math.min(...p.held.keys());
    const env = p.held.get(first)!;
    p.held.delete(first);
    this.h.gap(i);
    this.flush(p, env);
  }

  // ------------------------------------------------------------------ direct (WebRTC)

  /** Stage side: offer a direct channel. Answers arrive through `rtc()`. */
  async offerDirect(): Promise<void> {
    if (this.mode !== "relay" || this.closed || typeof RTCPeerConnection === "undefined") return;
    this.dropDirect();
    const pc = new RTCPeerConnection({ iceServers: ICE });
    this.pc = pc;
    this.watch(pc);
    this.bind(pc.createDataChannel("valence", { ordered: true }));
    await pc.setLocalDescription(await pc.createOffer());
    await gathered(pc);
    if (this.pc !== pc || !pc.localDescription) return;
    this.send("rtc", { type: "offer", sdp: pc.localDescription.sdp });
  }

  /** Both sides: handle an offer or answer from the other end. */
  async rtc(d: unknown): Promise<void> {
    if (this.mode !== "relay" || this.closed || typeof RTCPeerConnection === "undefined") return;
    const o = d as { type?: unknown; sdp?: unknown };
    if (typeof o?.sdp !== "string" || o.sdp.length > 20000) return;
    try {
      if (o.type === "offer") {
        this.dropDirect();
        const pc = new RTCPeerConnection({ iceServers: ICE });
        this.pc = pc;
        this.watch(pc);
        pc.ondatachannel = (e) => this.bind(e.channel);
        await pc.setRemoteDescription({ type: "offer", sdp: o.sdp });
        await pc.setLocalDescription(await pc.createAnswer());
        await gathered(pc);
        if (this.pc !== pc || !pc.localDescription) return;
        this.send("rtc", { type: "answer", sdp: pc.localDescription.sdp });
      } else if (o.type === "answer" && this.pc && this.pc.signalingState === "have-local-offer") {
        await this.pc.setRemoteDescription({ type: "answer", sdp: o.sdp });
      }
    } catch {
      // the relay keeps carrying everything
      this.dropDirect();
    }
  }

  private watch(pc: RTCPeerConnection) {
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed" || pc.connectionState === "closed") {
        if (this.pc === pc) this.dropDirect();
      }
    };
  }

  private bind(dc: RTCDataChannel) {
    dc.binaryType = "arraybuffer";
    dc.onopen = () => {
      this.dc = dc;
      this.report();
    };
    dc.onclose = () => {
      if (this.dc === dc) this.dc = null;
      this.report();
    };
    dc.onmessage = (e) => {
      if (e.data instanceof ArrayBuffer) this.receive(new Uint8Array(e.data));
    };
  }

  dropDirect() {
    const pc = this.pc;
    this.pc = null;
    this.dc = null;
    try {
      pc?.close();
    } catch {
      // already gone
    }
    this.report();
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.dropDirect();
    for (const b of this.brokers) b.close();
    this.brokers = [];
    this.bc?.close();
    this.bc = null;
    for (const p of this.peers.values()) if (p.timer) clearTimeout(p.timer);
  }
}

/** Wait for ICE gathering to finish (non-trickle: one offer, one answer), at most 2.5 s. */
function gathered(pc: RTCPeerConnection): Promise<void> {
  if (pc.iceGatheringState === "complete") return Promise.resolve();
  return new Promise((resolve) => {
    const t = setTimeout(resolve, 2500);
    pc.addEventListener("icegatheringstatechange", () => {
      if (pc.iceGatheringState === "complete") {
        clearTimeout(t);
        resolve();
      }
    });
  });
}

export type { MqttState };
