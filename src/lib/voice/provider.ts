import type { CallPlan } from "@/lib/voice/plan";
import { parseSarvamCallEnd } from "@/lib/voice/sarvam";

// The voice vendor sits behind this small interface so the rest of the system never depends on one company. "mock" works
// without any account, for testing. Sarvam is called one call at a time through its outbound-call API: the CRM decides when
// each call is placed (so callbacks land at the time the person asked) and receives the result on the webhook.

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
  /** Why a call could not be placed, as the vendor says it. */
  failure?: string;
};

/** Which Sarvam agent speaks: the Team Lead screener, or the general profile agent used for paid and click-to-call calls. */
export type AgentKind = "screener" | "profile";
export type PlaceCallInput = { callId: string; phone: string; plan: CallPlan; webhookUrl: string; agent?: AgentKind; /** What the agent is told at the start of the call. */ variables: Record<string, string> };

export interface VoiceProvider {
  name: string;
  configured(agent?: AgentKind): boolean;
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

/**
 * A value pasted into Vercel often arrives with a trailing line break, spaces, quotation marks or a header name in front.
 * Strip those so a correct key is not refused for how it was pasted. The key itself is never changed or logged.
 */
function cleanSecret(v: string | undefined): string {
  return (v ?? "")
    .replace(/^\s*(x-api-key\s*[:=]|bearer\s+)/i, "")
    .replace(/\s+/g, "")
    .replace(/^["'`]+|["'`]+$/g, "");
}

const sarvam: VoiceProvider = {
  name: "sarvam",
  configured: (agent = "screener") => {
    const e = process.env;
    const agentSet = agent === "profile" ? !!(e.SARVAM_PROFILE_AGENT_ID && e.SARVAM_PROFILE_AGENT_VERSION) : !!(e.SARVAM_AGENT_ID && e.SARVAM_AGENT_VERSION);
    return !!(e.SARVAM_API_KEY && e.SARVAM_ORG_ID && e.SARVAM_WORKSPACE_ID && agentSet && e.SARVAM_CONNECTION_ID && e.SARVAM_AGENT_PHONE) && e.SARVAM_CONNECTED === "yes";
  },
  async placeCall(i) {
    const e = process.env;
    const profile = i.agent === "profile";
    const key = cleanSecret(e.SARVAM_API_KEY);
    const res = await fetch(`https://apps.sarvam.ai/api/outbounds/v1/orgs/${cleanSecret(e.SARVAM_ORG_ID)}/workspaces/${cleanSecret(e.SARVAM_WORKSPACE_ID)}/outbounds`, {
      method: "POST",
      headers: { "content-type": "application/json", "X-API-Key": key },
      body: JSON.stringify({
        app_config: {
          app_id: profile ? e.SARVAM_PROFILE_AGENT_ID : e.SARVAM_AGENT_ID,
          app_version: Number(profile ? e.SARVAM_PROFILE_AGENT_VERSION : e.SARVAM_AGENT_VERSION),
          connection_config: { connection_id: e.SARVAM_CONNECTION_ID, agent_phone_number: e.SARVAM_AGENT_PHONE },
          agent_variables: i.variables,
        },
        user_config: { user_phone_number: i.phone },
        // Our own call id comes back inside the result, so a result is matched to its call without guessing.
        webhook_config: { url: i.webhookUrl, metadata: { call_id: i.callId } },
      }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) {
      const body = (await res.text().catch(() => "")).slice(0, 160);
      // Only the length of the key is shown, never the key, so the wrong key can be told apart from a cut-off one.
      throw new Error(`Sarvam did not accept the call (${res.status}): ${body}${res.status === 401 ? ` [the key set in Vercel is ${key.length} characters long]` : ""}`);
    }
    const j = (await res.json().catch(() => null)) as { attempt_id?: unknown } | null;
    if (!j || typeof j.attempt_id !== "string") throw new Error("Sarvam accepted the call but returned no attempt id.");
    return { providerCallId: j.attempt_id };
  },
  parseWebhook(body) {
    return parseSarvamCallEnd(body);
  },
};

export function getProvider(name: string): VoiceProvider {
  return name === "mock" ? mock : sarvam;
}
