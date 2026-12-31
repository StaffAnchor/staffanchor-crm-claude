"use client";

import { Eye } from "lucide-react";
import { VIEW_COOKIE } from "@/lib/view-as";

// Database functions that only read. Everything else that could change something is refused while looking as someone else.
const READS = /\/rest\/v1\/rpc\/(recruiter_touches|get_my_inbox|client_share_blockers_for_link|client_share_blockers_bulk_links|calls_for_candidates|calls_today|call_history_today|call_backs_pending|call_person_lookup|role_call_board|role_match_rows|role_match_candidates|role_playbook|candidate_facets|candidate_header_counts|candidate_lists_with_counts|people_readiness|untouched_candidate_count|untouched_candidate_ids|top_tier_counts|current_user_role|get_mandate_option_sets|whatsapp_identity_lookup)(\?|$)/;

let guarded = false;
function guard() {
  if (guarded || typeof window === "undefined") return;
  guarded = true;
  const real = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    const url = input instanceof Request ? input.url : String(input);
    if (method === "GET" || method === "HEAD" || method === "OPTIONS" || url.includes("/auth/v1/") || READS.test(url)) return real(input, init);
    const why = "Read only: you are looking as someone else. Press Exit to make changes.";
    return new Response(JSON.stringify({ error: why, message: why }), { status: 403, headers: { "Content-Type": "application/json" } });
  };
}

function look(id: string | null) {
  document.cookie = `${VIEW_COOKIE}=${id ?? ""}; path=/; max-age=${id ? 3600 : 0}; samesite=lax`;
  window.location.reload();
}

export default function ViewAsBar({ people, current }: { people: { id: string; name: string }[]; current: { id: string; name: string } | null }) {
  if (current) {
    guard();
    return (
      <div className="fixed bottom-3 left-1/2 z-[60] flex -translate-x-1/2 items-center gap-3 whitespace-nowrap rounded-full bg-amber-500 px-4 py-2 text-[14px] font-semibold text-slate-900 shadow-lg md:bottom-auto md:top-2">
        <Eye className="h-4 w-4" aria-hidden /> Viewing as {current.name} · read only
        <button type="button" onClick={() => look(null)} className="rounded-full bg-slate-900 px-3 py-1 text-[13px] text-white">Exit</button>
      </div>
    );
  }
  if (!people.length) return null;
  // Invisible until the pointer or keyboard focus reaches it, so a screen shown to a client has nothing on it.
  return (
    <div className="fixed left-1/2 top-2.5 z-[60] hidden -translate-x-1/2 items-center gap-2 md:flex">
      {people.map((p) => (
        <button key={p.id} type="button" onClick={() => look(p.id)} className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-[13px] font-semibold text-slate-600 opacity-0 transition-opacity hover:bg-slate-50 hover:opacity-100 focus-visible:opacity-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
          <Eye className="h-3.5 w-3.5" aria-hidden /> View as {p.name}
        </button>
      ))}
    </div>
  );
}
