// Every CV upload goes through here. If this exact file is already stored, the stored copy is used and nothing new is
// written, so the same CV uploaded twice takes space once. If the check itself fails, the file is uploaded as before.
import type { SupabaseClient } from "@supabase/supabase-js";

// `reused` means the path belongs to an earlier upload that other records may point at: never remove it.
export type StoredResume = { path: string; reused: boolean; error: { message: string } | null };

export async function storeResume(client: SupabaseClient, path: string, file: Blob | ArrayBuffer | Uint8Array, options?: { contentType?: string; upsert?: boolean }): Promise<StoredResume> {
  try {
    const bytes = file instanceof Uint8Array ? file : new Uint8Array(file instanceof ArrayBuffer ? file : await file.arrayBuffer());
    const { data } = await client.rpc("find_resume_copy", { p_md5: md5(bytes), p_size: bytes.length });
    if (typeof data === "string" && data) return { path: data, reused: true, error: null };
  } catch {
    // Fall through to a normal upload.
  }
  const { error } = await client.storage.from("resumes").upload(path, file, options);
  return { path, reused: false, error };
}

// MD5 is the fingerprint Supabase Storage keeps for each file. The browser has no built-in one.
const SHIFTS = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
const K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) >>> 0);

export function md5(input: Uint8Array): string {
  const length = input.length;
  const padded = new Uint8Array((((length + 8) >>> 6) + 1) * 64);
  padded.set(input);
  padded[length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, (length * 8) >>> 0, true);
  view.setUint32(padded.length - 4, Math.floor(length / 0x20000000), true);
  const state = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476];
  for (let chunk = 0; chunk < padded.length; chunk += 64) {
    let [a, b, c, d] = state;
    for (let i = 0; i < 64; i++) {
      const round = i >> 4;
      const f = round === 0 ? (b & c) | (~b & d) : round === 1 ? (d & b) | (~d & c) : round === 2 ? b ^ c ^ d : c ^ (b | ~d);
      const g = round === 0 ? i : round === 1 ? (5 * i + 1) % 16 : round === 2 ? (3 * i + 5) % 16 : (7 * i) % 16;
      const shift = SHIFTS[round * 4 + (i % 4)];
      const sum = (a + f + K[i] + view.getUint32(chunk + g * 4, true)) | 0;
      a = d;
      d = c;
      c = b;
      b = (b + ((sum << shift) | (sum >>> (32 - shift)))) | 0;
    }
    state[0] = (state[0] + a) | 0;
    state[1] = (state[1] + b) | 0;
    state[2] = (state[2] + c) | 0;
    state[3] = (state[3] + d) | 0;
  }
  return state.map((word) => [0, 8, 16, 24].map((s) => ((word >>> s) & 0xff).toString(16).padStart(2, "0")).join("")).join("");
}
