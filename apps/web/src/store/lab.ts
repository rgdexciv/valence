// Lab sessions. An instructor freezes a molecule and shares a link; the whole state travels
// inside the URL fragment (compressed), so it works with no server. When Supabase keys are
// configured, the same payloads are also broadcast live over a Realtime channel.

import { createClient, type RealtimeChannel, type SupabaseClient } from "@supabase/supabase-js";

export interface LabPayload {
  v: 1;
  /** What the students are asked to do. */
  task: string;
  /** MOL text of the molecule to work on (3D, explicit hydrogens). */
  mol: string;
  /** MOL text of the frozen reference geometry, for overlay comparison. */
  ref?: string;
  /** Who is sending this (set on submissions). */
  from?: string;
  /** Energy the sender reached, kcal/mol. */
  energy?: number;
}

function toBase64Url(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(s: string): Uint8Array {
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out;
}

// Links and room messages come from other people: nothing in them is trusted until it has
// been through parseLab.
const MAX_MOL = 150_000; // a full 999-atom V2000 file is under 100 kB
const MAX_TASK = 2_000;
const MAX_NAME = 80;
const MAX_RAW = 2 * MAX_MOL + 50_000;

/** Validate an untrusted payload. Returns a clean copy with only known fields, or null. */
export function parseLab(x: unknown): LabPayload | null {
  if (typeof x !== "object" || x === null) return null;
  const o = x as Record<string, unknown>;
  const text = (v: unknown, max: number): v is string => typeof v === "string" && v.length <= max;
  if (o.v !== 1 || !text(o.mol, MAX_MOL) || o.mol.length === 0 || !text(o.task, MAX_TASK)) return null;
  const p: LabPayload = { v: 1, task: o.task, mol: o.mol };
  if (o.ref !== undefined) {
    if (!text(o.ref, MAX_MOL)) return null;
    p.ref = o.ref;
  }
  if (o.from !== undefined) {
    if (!text(o.from, MAX_NAME)) return null;
    p.from = o.from;
  }
  if (o.energy !== undefined) {
    if (typeof o.energy !== "number" || !Number.isFinite(o.energy)) return null;
    p.energy = o.energy;
  }
  return p;
}

/** Run bytes through a (de)compression stream, giving up once the output passes `max` bytes. */
async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream, max = Infinity): Promise<Uint8Array> {
  const writer = stream.writable.getWriter();
  // a bad stream rejects on both ends; the reader below is the one that reports it
  writer.write(bytes as unknown as BufferSource).catch(() => {});
  writer.close().catch(() => {});
  const reader = stream.readable.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) {
      await reader.cancel();
      throw new Error("too large");
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

export async function encodeLab(p: LabPayload): Promise<string> {
  const raw = new TextEncoder().encode(JSON.stringify(p));
  return toBase64Url(await pipe(raw, new CompressionStream("deflate-raw")));
}

export async function decodeLab(s: string): Promise<LabPayload> {
  let p: LabPayload | null = null;
  try {
    const raw = await pipe(fromBase64Url(s), new DecompressionStream("deflate-raw"), MAX_RAW);
    p = parseLab(JSON.parse(new TextDecoder().decode(raw)));
  } catch {
    // truncated, oversized or not ours: reported below
  }
  if (!p) throw new Error("This lab link is damaged or incomplete.");
  return p;
}

export async function labLink(p: LabPayload): Promise<string> {
  const u = new URL(window.location.href);
  u.hash = "lab=" + (await encodeLab(p));
  return u.toString();
}

export function labFromLocation(): string | null {
  const m = /(?:^#|&)lab=([^&]+)/.exec(window.location.hash);
  return m ? m[1] : null;
}

// ---- optional live rooms (Supabase Realtime broadcast) -------------------------------------
//
// There are no accounts, so the server cannot tell an instructor from a student: whoever holds
// the room code can send to the room. The client limits what that is worth. Codes are 80 random
// bits, each role listens only to the messages meant for it, every message is validated, and a
// received molecule is offered to the student instead of replacing their work. Enforcing roles
// on the server needs Supabase Auth, private channels and RLS on realtime.messages.

const URL_KEY = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export const liveAvailable = Boolean(URL_KEY && ANON_KEY);

export type Role = "instructor" | "student";

let client: SupabaseClient | null = null;
let channel: RealtimeChannel | null = null;
let role: Role | null = null;

const ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789"; // 32 symbols, no l/o/0/1

/** A fresh, unguessable room code: 16 symbols of 5 bits. */
export function newRoomCode(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => ALPHABET[b & 31]).join("");
}

export const validRoomCode = (code: string) => /^[a-km-np-z2-9]{16}$/.test(code);

export interface RoomHandlers {
  /** Student only: the instructor sent a molecule. */
  onState(p: LabPayload): void;
  /** Instructor only: a student sent a result. */
  onSubmission(p: LabPayload): void;
  onPeers(count: number): void;
}

/** Join a lab room. Resolves once subscribed. */
export async function joinRoom(code: string, name: string, as: Role, h: RoomHandlers): Promise<void> {
  if (!URL_KEY || !ANON_KEY) throw new Error("Live rooms need Supabase keys (see README). Links still work.");
  if (!validRoomCode(code)) throw new Error("That is not a room code. Paste the 16 characters your instructor sent.");
  client ??= createClient(URL_KEY, ANON_KEY);
  await leaveRoom();
  const ch = client.channel(`valence-lab:${code}`, { config: { broadcast: { self: false }, presence: { key: crypto.randomUUID() } } });
  const receive = (event: "state" | "submission", deliver: (p: LabPayload) => void) =>
    ch.on("broadcast", { event }, (m) => {
      const p = parseLab(m.payload);
      if (p) deliver(p);
    });
  if (as === "student") receive("state", h.onState);
  else receive("submission", h.onSubmission);
  ch.on("presence", { event: "sync" }, () => h.onPeers(Object.keys(ch.presenceState()).length));
  await new Promise<void>((resolve, reject) => {
    ch.subscribe((status) => {
      if (status === "SUBSCRIBED") {
        void ch.track({ name: name.slice(0, MAX_NAME) });
        resolve();
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        reject(new Error("Could not join the room."));
      }
    });
  });
  channel = ch;
  role = as;
}

export async function leaveRoom(): Promise<void> {
  const ch = channel;
  channel = null;
  role = null;
  if (ch && client) await client.removeChannel(ch);
}

/** Instructors send `state`, students send `submission`; anything else is not sent. */
export async function broadcast(event: "state" | "submission", p: LabPayload): Promise<boolean> {
  if (!channel || role !== (event === "state" ? "instructor" : "student")) return false;
  const r = await channel.send({ type: "broadcast", event, payload: p });
  return r === "ok";
}

export const inRoom = () => channel !== null;
