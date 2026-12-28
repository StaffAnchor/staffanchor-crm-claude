import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { missedCallTemplate, oneLine, sendWhatsAppFreeform, sendWhatsAppTemplate } from "@/lib/whatsapp";
import { renderMissedCallFreeMessage, renderMissedCallMessage } from "@/lib/whatsapp-template-text";
import { phoneKey, WINDOW_MS } from "@/lib/whatsapp-threads";

export const runtime = "nodejs";

const FREE_NAME = "missed_call:free";

// After a call nobody answered: send the person a WhatsApp saying we tried and asking for a good time. The recruiter sees the
// message first (preview) and presses Send; nothing goes out by itself. Inside their 24-hour chat window it goes as a plain
// message, otherwise as the approved template. Never twice in 12 hours, never to someone who opted out or whose number is on hold.
export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { data: me } = await supabase.from("profiles").select("role, full_name").eq("id", user.id).single();
  if (!me || !["admin", "recruiter", "partner"].includes(me.role)) return NextResponse.json({ error: "Not permitted" }, { status: 403 });
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceKey) return NextResponse.json({ error: "Not configured" }, { status: 503 });
  const admin = createSupabaseClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceKey, { auth: { persistSession: false } });

  const b = (await req.json().catch(() => ({}))) as { callId?: unknown; preview?: unknown };
  if (typeof b.callId !== "string" || !/^[0-9a-f-]{36}$/i.test(b.callId)) return NextResponse.json({ error: "Missing call." }, { status: 400 });

  // Only the person who made the call can send this.
  const { data: call } = await supabase.from("call_logs").select("candidate_id, mandate_id").eq("id", b.callId).eq("recruiter_id", user.id).maybeSingle();
  if (!call) return NextResponse.json({ error: "That call wasn't found." }, { status: 404 });
  const { data: cand } = await admin.from("candidates").select("id, full_name, phone, phone_hold").eq("id", call.candidate_id).maybeSingle();
  if (!cand) return NextResponse.json({ error: "That person wasn't found." }, { status: 404 });
  const key = phoneKey(cand.phone as string | null);
  if (cand.phone_hold || !key || key.length !== 10) return NextResponse.json({ error: "There is no usable number to message." }, { status: 409 });

  const { data: contact } = await admin.from("whatsapp_contacts").select("opted_out").eq("phone_key", key).maybeSingle();
  if (contact?.opted_out) return NextResponse.json({ error: "They opted out of messages." }, { status: 409 });

  let roleTitle = "";
  let applied = false;
  if (call.mandate_id) {
    const { data: m } = await supabase.from("mandates").select("role_title").eq("id", call.mandate_id).maybeSingle();
    roleTitle = oneLine(String(m?.role_title ?? ""));
    // "Applied" = came in through the job link or answered this role's application questions. A recruiter adding someone is not an application.
    const { data: log } = await admin.from("audit_log").select("id").eq("action", "quick_apply_submitted").eq("entity_id", cand.id).eq("detail->>mandate_id", call.mandate_id).limit(1);
    const { data: ans } = await admin.from("mandate_application_answers").select("candidate_id").eq("candidate_id", cand.id).eq("mandate_id", call.mandate_id).limit(1);
    applied = !!(log && log.length > 0) || !!(ans && ans.length > 0);
  }
  const first = oneLine(String(cand.full_name ?? "").trim().split(/\s+/)[0] || "there");
  const recruiter = oneLine(String(me.full_name ?? "").trim().split(/\s+/)[0] || "your recruiter");
  const about = roleTitle ? `the ${roleTitle} role` : "an opening that fits your profile";
  // The approved template talks about their application, so it is only used for people who applied to this role.
  const useTemplate = applied && !!roleTitle;
  const text = applied && roleTitle ? renderMissedCallMessage(first, recruiter, roleTitle) : renderMissedCallFreeMessage(first, recruiter, about);

  const { data: recent } = await admin.from("whatsapp_messages").select("id").eq("direction", "inbound").ilike("to_phone", `%${key}`).gte("created_at", new Date(Date.now() - WINDOW_MS).toISOString()).limit(1);
  const windowOpen = !!recent && recent.length > 0;
  const template = missedCallTemplate();
  if (!windowOpen && !useTemplate) return NextResponse.json({ error: "They didn't apply for this role, and their chat window is closed, so the approved message can't be used. Try again once they reply." }, { status: 409 });
  if (!windowOpen && !template) return NextResponse.json({ ok: false, needsTemplate: true, error: "The missed-call message isn't set up yet. It needs an approved WhatsApp template." });

  const names = [FREE_NAME, ...(template ? [template] : [])];
  const { data: already } = await admin.from("whatsapp_messages").select("id").eq("direction", "outbound").eq("candidate_id", cand.id).in("template_name", names).neq("status", "failed").gte("created_at", new Date(Date.now() - 12 * 3_600_000).toISOString()).limit(1);
  if (already && already.length > 0) return NextResponse.json({ error: "A missed-call message was already sent to them in the last 12 hours." }, { status: 409 });

  if (b.preview === true) return NextResponse.json({ ok: true, preview: { text, route: windowOpen ? "free" : "template" } });

  const res = windowOpen ? await sendWhatsAppFreeform({ to: key, body: text }) : await sendWhatsAppTemplate({ to: key, templateName: template as string, bodyParams: [first, recruiter, roleTitle] });
  await admin.from("whatsapp_messages").insert({
    candidate_id: cand.id,
    direction: "outbound",
    to_phone: key,
    body_preview: text,
    status: res.ok ? "sent" : "failed",
    template_name: windowOpen ? FREE_NAME : template,
    meta_message_id: res.ok ? res.metaMessageId : null,
    error: res.ok ? null : res.error,
    sent_by: user.id,
  });
  if (!res.ok) return NextResponse.json({ ok: false, error: res.error });
  return NextResponse.json({ ok: true });
}
