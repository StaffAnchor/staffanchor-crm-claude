import type { CallPlan } from "@/lib/voice/plan";
import { parseSarvamCallEnd } from "@/lib/voice/sarvam";

// The voice vendor sits behind this small interface so the rest of the system never depends on one company. "mock" works
// without any account, for testing. Sarvam dials from a campaign, not one call at a time: the CRM exports the approved list
// (see sarvam.ts) and receives each result on the webhook, so "sarvam" here only reads results; placeCall stays closed.

export type NormalizedEvent = {
  providerCallId: string;
  status: "in_progress" | "completed" | "no_answer" | "failed";
  durationS?: number;
  transcript?: string;
  recordingUrl?: string;
  startedAt?: string;
  endedAt?: string;
  /** Our own voice_calls id, when the provider echoes back the identifier we gave it. */
  callId?: string;
  /** What the agent itself filled in after the call (structured, so no transcript reading is needed). */
  vars?: Record<string, string>;
};

export type PlaceCallInput = { callId: string; phone: string; plan: CallPlan; webhookUrl: string };

export interface VoiceProvider {
  name: string;
  configured(): boolean;
  /** Starts the call and returns the vendor's id for it. */
  placeCall(input: PlaceCallInput): Promise<{ providerCallId: string }>;
  /** Turns the vendor's callback into our shape, or null if it is not one we understand. */
  parseWebhook(body: unknown): NormalizedEvent | null;
}

const mock: VoiceProvider = {
  name: "mock",
  configured: () => true,
  async placeCall(i) {
    return { providerCallId: `mock-${i.callId}` };
  },
  parseWebhook(body) {
    const b = body as Partial<NormalizedEvent> | null;
    return b && typeof b.providerCallId === "string" && typeof b.status === "string" ? (b as NormalizedEvent) : null;
  },
};

const sarvam: VoiceProvider = {
  name: "sarvam",
  configured: () => !!process.env.SARVAM_API_KEY && !!process.env.SARVAM_AGENT_ID && process.env.SARVAM_CONNECTED === "yes",
  async placeCall() {
    throw new Error("Sarvam calls are started from a campaign: export the call list from this campaign and upload it in Sarvam. The CRM does not dial one by one.");
  },
  parseWebhook(body) {
    return parseSarvamCallEnd(body);
  },
};

export function getProvider(name: string): VoiceProvider {
  return name === "mock" ? mock : sarvam;
}
