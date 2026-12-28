"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Loader2, StickyNote } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

// A note on a person without leaving the list: type, press Ctrl/Cmd + Enter, done. It lands on their profile under Notes.
export default function QuickNote({ candidateId, name, open, onOpen, onClose }: { candidateId: string; name: string; open: boolean; onOpen: () => void; onClose: () => void }) {
  const supabase = createClient();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (open) {
      const t = setTimeout(() => area.current?.focus(), 0);
      return () => clearTimeout(t);
    }
  }, [open]);

  async function save() {
    const content = text.trim();
    if (!content || busy) return;
    setBusy(true);
    setError(null);
    const { data: { user } } = await supabase.auth.getUser();
    const { error: err } = await supabase.from("recruiter_notes").insert({ candidate_id: candidateId, author_id: user?.id, note_type: "call_note", content });
    setBusy(false);
    if (err) return setError("Could not save the note. Try again.");
    await supabase.from("audit_log").insert({ actor: user?.id, action: "note_added", entity: "candidate", entity_id: candidateId, detail: { note_type: "call_note", via: "quick_note" } });
    setText("");
    setSaved(true);
    onClose();
    setTimeout(() => setSaved(false), 2500);
  }

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => (open ? onClose() : onOpen())}
        className="rounded-full border border-slate-200 p-1.5 text-slate-600 hover:bg-white dark:border-slate-700 dark:text-slate-300"
        title="Add a note (n)"
        aria-label={`Add a note about ${name}`}
      >
        {saved ? <Check className="h-4 w-4 text-emerald-600" /> : <StickyNote className="h-4 w-4" />}
      </button>
      {open && (
        <div className="absolute bottom-full right-0 z-30 mb-2 w-72 rounded-xl border border-slate-200 bg-white p-3 shadow-xl dark:border-slate-700 dark:bg-slate-900" onClick={(e) => e.stopPropagation()}>
          <textarea
            ref={area}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") onClose();
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void save();
            }}
            rows={3}
            placeholder={`A note about ${name}`}
            className="w-full resize-none rounded-lg border border-slate-300 px-3 py-2 text-[14px] text-slate-900 outline-none focus:ring-1 focus:ring-teal-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
          {error && <p className="mt-1 text-[13px] text-rose-700">{error}</p>}
          <div className="mt-2 flex items-center justify-between">
            <span className="text-xs text-slate-400">Ctrl or Cmd + Enter saves</span>
            <button type="button" onClick={() => void save()} disabled={busy || !text.trim()} className="inline-flex items-center gap-1.5 rounded-full bg-teal-700 px-3 py-1 text-[13px] font-semibold text-white hover:bg-teal-800 disabled:opacity-50">
              {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Save note
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
