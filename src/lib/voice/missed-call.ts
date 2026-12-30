import type { SupabaseClient } from "@supabase/supabase-js";
import { missedCallTemplate, oneLine, sendWhatsAppFreeform, sendWhatsAppTemplate } from "@/lib/whatsapp";
import { renderMissedCallFreeMessage, renderMissedCallMessage } from "@/lib/whatsapp-template-text";
import { phoneKey, WINDOW_MS } from "@/lib/whatsapp-threads";

// The first step of the unanswered-call ladder: the voice agent rang and nobody picked up, so the person gets a short WhatsApp
// saying we tried and asking for a good time. Same guards as the button a recruiter presses by hand: never to someone who opted
// out or whose number is on hold, never twice in 12 hours, the approved template only for people who applied to this role, and a
// plain message only inside their open 24-hour chat window. Set VOICE_MISSED_CALL_WHATSAPP=no to switch it off.

const FREE_NAME = "missed_call:free";
/** The agent is an assistant, not a named recruiter, so the message says so. */
const WHO = "our assistant";

export type MissedCallResult = { sent: boolean; why: string };

export async function sendAutoMissedCall(admin: SupabaseClient, input: { candidateId: string; mandateId: string }): Promise<MissedCallResult> {
  if ((process.env.VOICE_MISSED_CALL_WHATSAPP ?? "").trim().toLowerCase() === "no") return { sent: false, why: "Switched off" };
  const { data: cand } = await admin.from("candidates").select("id, full_name, phone, phone_hold").eq("id", input.candidateId).maybeSingle();
  if (!cand) return { sent: false, why: "Person not found" };
  const key = phoneKey(cand.phone as string | null);
  if (cand.phone_hold || !key || key.length !== 10) return { sent: false, why: "No usable number" };
  const { data: contact } = await admin.from("whatsapp_contacts").select("opted_out").eq("phone_key", key).maybeSingle();
  if (contact?.opted_out) return { sent: false, why: "Opted out of messages" };

  const { data: m } = await admin.from("mandates").select("role_title").eq("id", input.mandateId).maybeSingle();
  const roleTitle = oneLine(String(m?.role_title ?? ""));
  // "Applied" = came in through the job link or answered this role's application questions. A recruiter adding someone is not an application.
  const [{ data: log }, { data: ans }] = await Promise.all([
    admin.from("audit_log").select("id").eq("action", "quick_apply_submitted").eq("entity_id", cand.id).eq("detail->>mandate_id", input.mandateId).limit(1),
    admin.from("mandate_application_answers").select("candidate_id").eq("candidate_id", cand.id).eq("mandate_id", input.mandateId).limit(1),
  ]);
  const applied = (log ?? []).length > 0 || (ans ?? []).length > 0;
  const useTemplate = applied && !!roleTitle;

  const { data: recent } = await admin.from("whatsapp_messages").select("id").eq("direction", "inbound").ilike("to_phone", `%${key}`).gte("created_at", new Date(Date.now() - WINDOW_MS).toISOString()).limit(1);
  const windowOpen = (recent ?? []).length > 0;
  const template = missedCallTemplate();
  if (!windowOpen && !useTemplate) return { sent: false, why: "Did not apply and chat window is closed" };
  if (!windowOpen && !template) return { sent: false, why: "Missed-call template is not set up" };

  const names = [FREE_NAME, ...(template ? [template] : [])];
  const { data: already } = await admin.from("whatsapp_messages").select("id").eq("direction", "outbound").eq("candidate_id", cand.id).in("template_name", names).neq("status", "failed").gte("created_at", new Date(Date.now() - 12 * 3_600_000).toISOString()).limit(1);
  if ((already ?? []).length > 0) return { sent: false, why: "Already sent in the last 12 hours" };

  const first = oneLine(String(cand.full_name ?? "").trim().split(/\s+/)[0] || "there");
  const about = roleTitle ? `the ${roleTitle} role` : "an opening that fits your profile";
  const text = useTemplate ? renderMissedCallMessage(first, WHO, roleTitle) : renderMissedCallFreeMessage(first, WHO, about);
  const res = windowOpen ? await sendWhatsAppFreeform({ to: key, body: text }) : await sendWhatsAppTemplate({ to: key, templateName: template as string, bodyParams: [first, WHO, roleTitle] });
  await admin.from("whatsapp_messages").insert({
    candidate_id: cand.id,
    direction: "outbound",
    to_phone: key,
    body_preview: text,
    status: res.ok ? "sent" : "failed",
    template_name: windowOpen ? FREE_NAME : template,
    meta_message_id: res.ok ? res.metaMessageId : null,
    error: res.ok ? null : res.error,
    sent_by: null,
  });
  return res.ok ? { sent: true, why: windowOpen ? "Sent as a chat message" : "Sent as the approved template" } : { sent: false, why: res.error };
}
