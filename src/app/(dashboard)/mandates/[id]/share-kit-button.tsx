"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { Check, Copy, Download, Loader2, Megaphone, RefreshCw, X } from "lucide-react";

type Kit = {
  post: string;
  note: string | null;
  applyUrl: string | null;
  jd: { title: string; location: string; workplace: string | null; html: string; text: string; removed: string[] };
};

// The LinkedIn post, the LinkedIn job and the JD PDF for one role, in one place. Nothing is posted from here.
export default function ShareKitButton({ mandateId }: { mandateId: string }) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"post" | "job">("post");
  const [kit, setKit] = useState<Kit | null>(null);
  const [post, setPost] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  async function load(body: { rewrite?: boolean; post?: string } = {}) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/mandates/${mandateId}/share-kit`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || !j.post) throw new Error(j.error ?? "Couldn't prepare the post.");
      setKit(j as Kit);
      setPost(j.post);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't prepare the post.");
    } finally {
      setBusy(false);
    }
  }

  async function copy(key: string, text: string, html?: string) {
    try {
      if (html && typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
        await navigator.clipboard.write([new ClipboardItem({ "text/html": new Blob([html], { type: "text/html" }), "text/plain": new Blob([text], { type: "text/plain" }) })]);
      } else {
        await navigator.clipboard.writeText(text);
      }
      setCopied(key);
      setTimeout(() => setCopied(null), 2500);
    } catch {
      setError("Couldn't copy. Select the text and copy it by hand.");
    }
  }

  const field = (key: string, label: string, value: string) => (
    <div className="flex items-center gap-2">
      <span className="w-24 shrink-0 text-xs font-medium text-slate-500">{label}</span>
      <span className="min-w-0 flex-1 truncate text-[14px] text-slate-800 dark:text-slate-100">{value}</span>
      <button type="button" onClick={() => copy(key, value)} aria-label={`Copy ${label.toLowerCase()}`} className="p-1 text-slate-400 hover:text-slate-700">
        {copied === key ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
      </button>
    </div>
  );
  const primary = "inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-[14px] font-semibold text-white hover:bg-teal-700 disabled:opacity-50";

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
          if (!busy) void load();
        }}
        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50 text-[13px] font-medium px-3 py-1.5 transition-colors"
      >
        <Megaphone className="w-3.5 h-3.5" /> Job post and JD
      </button>
      {open && createPortal(
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-6" onClick={() => setOpen(false)}>
          <div className="flex max-h-[90vh] w-full max-w-xl flex-col rounded-ros-lg bg-white p-5 shadow-ros-md dark:bg-slate-900" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center gap-2">
              {([["post", "LinkedIn post"], ["job", "LinkedIn job"]] as const).map(([key, label]) => (
                <button key={key} type="button" onClick={() => setTab(key)} aria-pressed={tab === key} className={`rounded-full px-3 py-1.5 text-[14px] font-medium ${tab === key ? "bg-teal-600 text-white" : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"}`}>
                  {label}
                </button>
              ))}
              <a href={`/api/mandates/${mandateId}/jd-pdf`} className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[14px] font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800">
                <Download className="h-3.5 w-3.5" /> JD PDF
              </a>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="ml-auto p-1 text-slate-400 hover:text-slate-700"><X className="h-4 w-4" /></button>
            </div>
            <p className="mb-3 text-xs text-slate-500">The client is never named. Read it once before you post.</p>

            <div className="min-h-0 overflow-y-auto">
              {busy && !kit ? (
                <p className="flex items-center gap-2 py-10 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> Writing from the role…</p>
              ) : !kit ? null : tab === "post" ? (
                <>
                  <textarea value={post} onChange={(e) => setPost(e.target.value)} rows={15} className="w-full rounded-lg border border-slate-200 bg-white p-3 text-[14px] leading-relaxed text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100" />
                  {!kit.applyUrl && <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">This role is not published yet, so there is no apply link. It is added once you publish.</p>}
                  {kit.note && <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">{kit.note}</p>}
                </>
              ) : (
                <div className="space-y-2">
                  {field("title", "Job title", kit.jd.title)}
                  {kit.jd.location && field("location", "Location", kit.jd.location)}
                  {kit.jd.workplace && field("workplace", "Workplace", kit.jd.workplace)}
                  {kit.applyUrl && field("apply", "Apply link", kit.applyUrl)}
                  <div className="whitespace-pre-wrap rounded-lg border border-slate-200 bg-slate-50 p-3 text-[13px] leading-relaxed text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100">{kit.jd.text}</div>
                  {kit.jd.removed.length > 0 && (
                    <p className="text-xs text-amber-700 dark:text-amber-400">Left out because job posts may not say this: {kit.jd.removed.join(" · ")}</p>
                  )}
                </div>
              )}
              {error && <p className="mt-2 text-xs text-red-600">{error}</p>}
            </div>

            {kit && (
              <div className="mt-3 flex items-center justify-between gap-2">
                {tab === "post" ? (
                  <>
                    <button type="button" onClick={() => load({ rewrite: true })} disabled={busy} className="inline-flex items-center gap-1.5 text-[13px] font-medium text-slate-600 hover:text-slate-900 disabled:opacity-50 dark:text-slate-300">
                      <RefreshCw className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} /> Write again
                    </button>
                    <button
                      type="button"
                      disabled={!post}
                      onClick={() => {
                        void copy("post", post);
                        if (post !== kit.post) void load({ post });
                      }}
                      className={primary}
                    >
                      {copied === "post" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />} {copied === "post" ? "Copied" : "Copy post"}
                    </button>
                  </>
                ) : (
                  <button type="button" onClick={() => copy("jd", kit.jd.text, kit.jd.html)} className={`${primary} ml-auto`}>
                    {copied === "jd" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />} {copied === "jd" ? "Copied" : "Copy description"}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
