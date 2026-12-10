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

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const writer = stream.writable.getWriter();
  void writer.write(bytes as unknown as BufferSource);
  void writer.close();
  return new Uint8Array(await new Response(stream.readable).arrayBuffer());
}

export async function encodeLab(p: LabPayload): Promise<string> {
  const raw = new TextEncoder().encode(JSON.stringify(p));
  return toBase64Url(await pipe(raw, new CompressionStream("deflate-raw")));
}

export async function decodeLab(s: string): Promise<LabPayload> {
  const raw = await pipe(fromBase64Url(s), new DecompressionStream("deflate-raw"));
  const p = JSON.parse(new TextDecoder().decode(raw)) as LabPayload;
  if (p.v !== 1 || typeof p.mol !== "string") throw new Error("This lab link is not valid.");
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

const URL_KEY = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export const liveAvailable = Boolean(URL_KEY && ANON_KEY);

let client: SupabaseClient | null = null;
let channel: RealtimeChannel | null = null;

export interface RoomHandlers {
  onState(p: LabPayload): void;
  onSubmission(p: LabPayload): void;
  onPeers(count: number): void;
}

/** Join a lab room. Resolves once subscribed. */
export async function joinRoom(code: string, name: string, h: RoomHandlers): Promise<void> {
  if (!URL_KEY || !ANON_KEY) throw new Error("Live rooms need Supabase keys (see README). Links still work.");
  client ??= createClient(URL_KEY, ANON_KEY);
  await leaveRoom();
  const ch = client.channel(`valence-lab:${code}`, { config: { broadcast: { self: false }, presence: { key: name || "guest" } } });
  ch.on("broadcast", { event: "state" }, (m) => h.onState(m.payload as LabPayload));
  ch.on("broadcast", { event: "submission" }, (m) => h.onSubmission(m.payload as LabPayload));
  ch.on("presence", { event: "sync" }, () => h.onPeers(Object.keys(ch.presenceState()).length));
  await new Promise<void>((resolve, reject) => {
    ch.subscribe((status) => {
      if (status === "SUBSCRIBED") {
        void ch.track({ name });
        resolve();
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        reject(new Error("Could not join the room."));
      }
    });
  });
  channel = ch;
}

export async function leaveRoom(): Promise<void> {
  if (channel && client) await client.removeChannel(channel);
  channel = null;
}

export async function broadcast(event: "state" | "submission", p: LabPayload): Promise<boolean> {
  if (!channel) return false;
  const r = await channel.send({ type: "broadcast", event, payload: p });
  return r === "ok";
}

export const inRoom = () => channel !== null;
