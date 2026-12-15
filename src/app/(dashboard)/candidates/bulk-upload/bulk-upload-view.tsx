"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { UploadCloud, FileText, X, Loader2, AlertTriangle, Check, ArrowRight, Link2 } from "lucide-react";
import { profileTypeOptions, languageOptions, level1OptionsForProfileType } from "@/lib/candidate-options";
import { createClient } from "@/lib/supabase/client";
import { b2bSoldGroups, b2cSoldGroups, yourLevelOptions } from "@/lib/candidate-taxonomy";

const SOURCE_CHANNEL_OPTIONS = ["Naukri", "LinkedIn", "IIMJobs", "Monster", "Referral", "Other"];
const MAX_FILES = 100;
// Each request carries a few CVs: server functions cap the request size, and a
// small batch finishes well inside the time limit.
import { ctcFromFileName } from "@/lib/ctc-from-filename";

const CHUNK_FILES = 5;
const CHUNK_BYTES = 3_500_000;
const CHUNK_CONCURRENCY = 2;

type MandateOption = { id: string; role_title: string; client_name: string };

type Row = {
  fileName: string;
  ok: boolean;
  error?: string;
  // The file isn't a CV at all; it was thrown away and can't be added.
  notResume?: boolean;
  resumeFileUrl?: string;
  duplicate?: { candidateId: string; fullName: string } | null;
  // Editable fields, seeded from the AI extraction but the recruiter can
  // fix anything the model got wrong (or fill in what it couldn't find)
  // before anything is actually saved.
  full_name: string;
  email: string;
  phone: string;
  current_location: string;
  current_employer: string;
  current_job_title: string;
  total_experience_years: string;
  languages_known: string[];
  // Read from the CV to line up with the candidate registration form.
  category: string;
  sells_now: string[];
  sells_before: string[];
  role_level: string;
  team_size: string;
  industries: string[];
  customer_segments: string[];
  tools: string[];
  skills: string[];
  current_industry: string;
  highest_qualification: string;
  linkedin_url: string;
  current_fixed_ctc: string;
  // True when the current CTC was read from the file name (e.g. "Name_12L.pdf").
  ctcFromFileName?: boolean;
  expected_fixed_ctc: string;
  notice_period: string;
  // Optional: a batch might be sourced for one specific mandate, or just
  // general pipeline-building with no mandate in mind -- so this defaults
  // to "" (unlinked), not required to create the candidate.
  mandate_id: string;
  included: boolean;
  createState: "idle" | "saving" | "saved" | "error";
  createError?: string;
  createdCandidateId?: string;
  linkError?: string;
  // Inside a role: this person was already in the CRM and was added to the role as they are.
  addedExisting?: boolean;
  alreadyInRole?: boolean;
};

export default function BulkUploadView({
  mandates,
  fixedMandate,
  defaultProfileType,
}: {
  mandates: MandateOption[];
  // Set when the upload is started from inside one role: every CV goes into that role.
  fixedMandate?: MandateOption;
  defaultProfileType?: string;
}) {
  const router = useRouter();
  const supabase = createClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  // "auto" = not sure: read the type (and what they sell) from each CV.
  const [profileType, setProfileType] = useState(defaultProfileType && ["b2b_sales", "b2c_sales", "non_sales"].includes(defaultProfileType) ? defaultProfileType : "auto");
  // Optional, batch-level Function/Specialization -- previously bulk-uploaded
  // candidates got a Profile Type (B2B/B2C/Non-Sales) but no sub_domain at
  // all, since the AI extraction never inferred it and there was no field to
  // set it manually. Same "applies to the whole batch" convention as Profile
  // Type/Source above (a bulk upload is usually all for one role), and
  // resets whenever Profile Type changes since the option list depends on it.
  const [subDomain, setSubDomain] = useState("");
  const [subDomainOther, setSubDomainOther] = useState("");
  const subDomainOptions = level1OptionsForProfileType(profileType === "auto" ? null : profileType || null);
  const [sourceChannel, setSourceChannel] = useState("");
  const [extracting, setExtracting] = useState(false);
  const [extractError, setExtractError] = useState<string | null>(null);
  const [extractProgress, setExtractProgress] = useState(0);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [creating, setCreating] = useState(false);
  // On by default: each new profile is queued a "confirm your profile" email, sent gradually.
  const [emailThem, setEmailThem] = useState(true);
  const [bulkMandateId, setBulkMandateId] = useState("");
  const pickable = fixedMandate ? [] : mandates;

  function handleFilePick(e: React.ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(e.target.files ?? []);
    const combined = [...files, ...picked].slice(0, MAX_FILES);
    setFiles(combined);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  function removeFile(name: string) {
    setFiles((prev) => prev.filter((f) => f.name !== name));
  }

  // Splits the picked files into small requests (by count and total size).
  function chunkFiles(list: File[]): File[][] {
    const chunks: File[][] = [];
    let cur: File[] = [];
    let bytes = 0;
    for (const f of list) {
      if (cur.length > 0 && (cur.length >= CHUNK_FILES || bytes + f.size > CHUNK_BYTES)) {
        chunks.push(cur);
        cur = [];
        bytes = 0;
      }
      cur.push(f);
      bytes += f.size;
    }
    if (cur.length) chunks.push(cur);
    return chunks;
  }

  async function handleExtract() {
    if (files.length === 0 || !profileType || !sourceChannel) return;
    setExtracting(true);
    setExtractError(null);
    setExtractProgress(0);
    try {
      const chunks = chunkFiles(files);
      const resultsByChunk: Array<Array<Record<string, unknown>>> = new Array(chunks.length);
      let done = 0;
      let next = 0;
      async function worker() {
        while (next < chunks.length) {
          const i = next++;
          const chunk = chunks[i];
          try {
            const formData = new FormData();
            chunk.forEach((f) => formData.append("files", f));
            formData.append("profileType", profileType);
            if (subDomain && subDomain !== "Other") formData.append("sells", subDomain);
            const res = await fetch("/api/candidates/bulk-extract", { method: "POST", body: formData });
            const json = await res.json().catch(() => ({}));
            resultsByChunk[i] =
              res.ok && Array.isArray(json.results)
                ? json.results
                : chunk.map((f) => ({ fileName: f.name, ok: false, error: json?.error ?? "This batch of resumes could not be read. Try these again." }));
          } catch {
            resultsByChunk[i] = chunk.map((f) => ({ fileName: f.name, ok: false, error: "Network error while reading this resume. Try again." }));
          }
          done += chunk.length;
          setExtractProgress(done);
        }
      }
      await Promise.all(Array.from({ length: Math.min(CHUNK_CONCURRENCY, chunks.length) }, () => worker()));
      const data = { results: resultsByChunk.flat() };
      // Rows are keyed by file name, and downloaded CVs often share one ("Resume.pdf"),
      // so make repeats unique.
      const seenNames = new Map<string, number>();
      const uniqueName = (name: string) => {
        const n = (seenNames.get(name) ?? 0) + 1;
        seenNames.set(name, n);
        return n === 1 ? name : name.replace(/(\.[^.]*)?$/, ` (${n})$1`);
      };
      const newRows: Row[] = (data.results as Array<Record<string, unknown>>).map((r) => {
        const extracted = (r.extracted as Record<string, unknown>) ?? {};
        return {
          fileName: uniqueName(r.fileName as string),
          ok: r.ok as boolean,
          error: r.error as string | undefined,
          notResume: r.notResume === true,
          resumeFileUrl: r.resumeFileUrl as string | undefined,
          duplicate: r.duplicate as Row["duplicate"],
          full_name: (extracted.full_name as string) ?? "",
          email: (extracted.email as string) ?? "",
          phone: (extracted.phone as string) ?? "",
          current_location: (extracted.current_location as string) ?? "",
          current_employer: (extracted.current_employer as string) ?? "",
          current_job_title: (extracted.current_job_title as string) ?? "",
          total_experience_years:
            extracted.total_experience_years !== null && extracted.total_experience_years !== undefined
              ? String(extracted.total_experience_years)
              : "",
          languages_known: (extracted.languages_known as string[]) ?? [],
          category: (extracted.category as string) ?? (profileType !== "auto" ? profileType : ""),
          sells_now: (extracted.sells_now as string[]) ?? [],
          sells_before: (extracted.sells_before as string[]) ?? [],
          role_level: (extracted.role_level as string) ?? "",
          team_size: (extracted.team_size as string) ?? "",
          industries: (extracted.industries as string[]) ?? [],
          customer_segments: (extracted.customer_segments as string[]) ?? [],
          tools: (extracted.tools as string[]) ?? [],
          skills: (extracted.skills as string[]) ?? [],
          current_industry: (extracted.current_industry as string) ?? "",
          highest_qualification: (extracted.highest_qualification as string) ?? "",
          linkedin_url: (extracted.linkedin_url as string) ?? "",
          // A CTC written into the file name by the recruiter wins over the CV's own figure.
          current_fixed_ctc:
            ctcFromFileName(String(r.fileName)) !== null
              ? String(ctcFromFileName(String(r.fileName)))
              : extracted.current_fixed_ctc != null
                ? String(extracted.current_fixed_ctc)
                : "",
          ctcFromFileName: ctcFromFileName(String(r.fileName)) !== null,
          expected_fixed_ctc: "",
          notice_period: (extracted.notice_period as string) ?? "",
          mandate_id: fixedMandate?.id ?? "",
          // Inside a role, someone already in the CRM is added to the role instead of skipped.
          included: (r.ok as boolean) && (!r.duplicate || !!fixedMandate),
          createState: "idle",
        };
      });
      setRows(newRows);
    } catch {
      setExtractError("Network error -- please try again.");
    } finally {
      setExtracting(false);
    }
  }

  function updateRow(fileName: string, patch: Partial<Row>) {
    setRows((prev) => (prev ? prev.map((r) => (r.fileName === fileName ? { ...r, ...patch } : r)) : prev));
  }

  async function handleCreateAll() {
    if (!rows) return;
    setCreating(true);
    const toCreate = rows.filter((r) => r.included && r.createState !== "saved");
    for (const row of toCreate) {
      updateRow(row.fileName, { createState: "saving" });
      try {
        // Already in the CRM: no second profile, just put them in this role.
        if (fixedMandate && row.duplicate) {
          const {
            data: { user },
          } = await supabase.auth.getUser();
          const { error: linkErr } = await supabase.from("candidate_mandate_links").insert({
            candidate_id: row.duplicate.candidateId,
            mandate_id: fixedMandate.id,
            added_by: user?.id ?? null,
            match_source: "bulk_upload",
            matched_at: new Date().toISOString(),
          });
          const already = linkErr?.code === "23505";
          if (linkErr && !already) {
            updateRow(row.fileName, { createState: "error", createError: "Couldn't add them to this role. Try again." });
          } else {
            updateRow(row.fileName, { createState: "saved", createdCandidateId: row.duplicate.candidateId, addedExisting: true, alreadyInRole: already });
          }
          continue;
        }
        const res = await fetch("/api/candidate-create", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            skipWelcomeEmail: !emailThem,
            allowNoEmail: true,
            candidate: (() => {
              const category = row.category || (profileType !== "auto" ? profileType : "");
              const sales = category === "b2b_sales" || category === "b2c_sales";
              const lead = yourLevelOptions.find((l) => l.value === row.role_level)?.lead ?? false;
              const segment: Record<string, unknown> = {};
              if (row.languages_known.length) segment.languages_known = row.languages_known;
              if (row.role_level) {
                segment.role_level = row.role_level;
                segment.role_type = lead ? "Team Lead" : "IC";
              }
              if (lead && row.team_size) segment.team_size = row.team_size;
              if (sales && row.sells_now.length) segment.sells_now = row.sells_now;
              if (sales && row.sells_before.length) segment.sells_before = row.sells_before;
              if (category === "b2b_sales" && row.customer_segments.length) segment.customer_segment_sold = row.customer_segments;
              if (row.tools.length) segment.crm_tools = row.tools;
              return {
                full_name: row.full_name || "Unknown",
                email: row.email,
                phone: row.phone || null,
                category: category || null,
                sub_domain: sales
                  ? row.sells_now[0] ?? (subDomain && subDomain !== "Other" ? subDomain : null)
                  : subDomain ? (subDomain === "Other" ? subDomainOther || null : subDomain) : null,
                secondary_sub_domains: sales ? [...row.sells_now.slice(1), ...row.sells_before] : [],
                industries: row.industries,
                current_industry: row.current_industry || null,
                skills: row.skills.length ? row.skills.join(", ") : null,
                highest_qualification: row.highest_qualification || null,
                linkedin_url: row.linkedin_url || null,
                current_fixed_ctc: parseLakhs(row.current_fixed_ctc),
                expected_fixed_ctc: parseLakhs(row.expected_fixed_ctc),
                notice_period: row.notice_period || null,
                current_location: row.current_location || null,
                current_employer: row.current_employer || null,
                current_job_title: row.current_job_title || null,
                total_experience_years: row.total_experience_years ? Number(row.total_experience_years) : null,
                resume_file_url: row.resumeFileUrl ?? null,
                segment_data: segment,
                status: "awaiting_input",
                created_by: "bulk_resume_upload",
                source_channel: sourceChannel,
              };
            })(),
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          updateRow(row.fileName, { createState: "error", createError: data?.error ?? "Could not save this candidate." });
          continue;
        }
        updateRow(row.fileName, { createState: "saved", createdCandidateId: data.candidateId });

        // Optional mandate link -- same candidate_mandate_links insert the
        // "Find matches" panel uses when a recruiter adds someone to a
        // pipeline manually. Non-fatal if it fails: the candidate is still
        // created either way, just flagged so the recruiter can link it
        // themselves from the candidate or mandate page.
        if (row.mandate_id) {
          const {
            data: { user },
          } = await supabase.auth.getUser();
          const { error: linkErr } = await supabase.from("candidate_mandate_links").insert({
            candidate_id: data.candidateId,
            mandate_id: row.mandate_id,
            added_by: user?.id ?? null,
            ...(fixedMandate ? { match_source: "bulk_upload", matched_at: new Date().toISOString() } : {}),
          });
          if (linkErr) updateRow(row.fileName, { linkError: "Created, but couldn't link to the mandate." });
        }
      } catch {
        updateRow(row.fileName, { createState: "error", createError: "Network error." });
      }
    }
    setCreating(false);
  }

  const savedCount = rows?.filter((r) => r.createState === "saved").length ?? 0;
  const includedCount = rows?.filter((r) => r.included).length ?? 0;
  const allDone = rows !== null && rows.filter((r) => r.included).every((r) => r.createState === "saved");

  return (
    <div className="space-y-4">
      {!rows && (
        <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-ros-lg p-4 shadow-ros-sm space-y-4">
          {fixedMandate && (
            <p className="flex items-center gap-1.5 rounded-lg bg-teal-50 dark:bg-teal-950/30 px-3 py-2 text-[13px] text-teal-800 dark:text-teal-200">
              <Link2 className="w-3.5 h-3.5 shrink-0" />
              Everyone you upload here is added to {fixedMandate.role_title} at {fixedMandate.client_name}. Nobody is shared with the client.
            </p>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                Current profile type <span className="text-red-500">*</span>
              </label>
              <p className="text-xs text-slate-400 mb-1.5">
                Applies to every resume in this batch. Not sure about older CVs? Leave it on &ldquo;read it from each CV&rdquo;.
              </p>
              <select
                value={profileType}
                onChange={(e) => {
                  setProfileType(e.target.value);
                  setSubDomain("");
                  setSubDomainOther("");
                }}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-[13px]"
              >
                <option value="auto">Not sure -- read it from each CV</option>
                {profileTypeOptions.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
            {profileType === "auto" && (
              <p className="self-end text-xs text-slate-400 pb-1.5">
                Profile type, what they sell, level, industries, tools and skills will be read from each CV. You can correct them before saving.
              </p>
            )}
            {(profileType === "b2b_sales" || profileType === "b2c_sales") && (
              <div>
                <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                  What do they sell? <span className="font-normal text-slate-400">(optional)</span>
                </label>
                <p className="text-xs text-slate-400 mb-1.5">Also applies to the whole batch. Leave on &ldquo;read it from each CV&rdquo; if unsure.</p>
                <select
                  value={subDomain}
                  onChange={(e) => setSubDomain(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-[13px]"
                >
                  <option value="">Not sure -- read it from each CV</option>
                  {(profileType === "b2c_sales" ? b2cSoldGroups : b2bSoldGroups).map((g) => (
                    <optgroup key={g.group} label={g.group}>
                      {g.options.map((o) => (
                        <option key={o} value={o}>
                          {o}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </div>
            )}
            {profileType === "non_sales" && subDomainOptions.length > 0 && (
              <div>
                <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                  Function <span className="font-normal text-slate-400">(optional)</span>
                </label>
                <p className="text-xs text-slate-400 mb-1.5">Also applies to the whole batch.</p>
                <select
                  value={subDomain}
                  onChange={(e) => {
                    setSubDomain(e.target.value);
                    if (e.target.value !== "Other") setSubDomainOther("");
                  }}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-[13px]"
                >
                  <option value="">Not sure -- leave blank</option>
                  {subDomainOptions.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
                {subDomain === "Other" && (
                  <input
                    value={subDomainOther}
                    onChange={(e) => setSubDomainOther(e.target.value)}
                    placeholder="Please specify"
                    className="w-full mt-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-[13px]"
                  />
                )}
              </div>
            )}
            <div>
              <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                Source <span className="text-red-500">*</span>
              </label>
              <p className="text-xs text-slate-400 mb-1.5">Where these CVs were downloaded from.</p>
              <select
                value={sourceChannel}
                onChange={(e) => setSourceChannel(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-[13px]"
              >
                <option value="">Select...</option>
                {SOURCE_CHANNEL_OPTIONS.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <label className="flex flex-col items-center justify-center gap-1.5 rounded-lg border-2 border-dashed border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40 px-4 py-8 cursor-pointer hover:border-teal-300 hover:bg-teal-50/40 transition-colors">
            <UploadCloud className="w-6 h-6 text-slate-400" />
            <span className="text-[14px] font-medium text-slate-600 dark:text-slate-300">
              Click to choose resumes, or drag them here
            </span>
            <span className="text-xs text-slate-400">PDF or DOCX -- up to {MAX_FILES} files at a time</span>
            <span className="text-xs text-slate-400">Tip: name a file like Priya_Sharma_12L.pdf and 12 is filled in as current CTC (LPA)</span>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".pdf,.docx"
              className="hidden"
              onChange={handleFilePick}
            />
          </label>

          {files.length > 0 && (
            <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
              {files.map((f) => (
                <div
                  key={f.name}
                  className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 px-3 py-1.5"
                >
                  <span className="flex items-center gap-2 text-[13px] text-slate-700 dark:text-slate-300 truncate">
                    <FileText className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                    {f.name}
                  </span>
                  <button type="button" onClick={() => removeFile(f.name)} className="text-slate-400 hover:text-slate-700">
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
              <p className="text-xs text-slate-400">
                {files.length} of {MAX_FILES} selected
              </p>
            </div>
          )}

          {extractError && (
            <p className="flex items-center gap-1.5 text-[13px] text-rose-600">
              <AlertTriangle className="w-3.5 h-3.5" /> {extractError}
            </p>
          )}

          <button
            type="button"
            onClick={handleExtract}
            disabled={files.length === 0 || !profileType || !sourceChannel || extracting}
            className="flex items-center gap-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 disabled:opacity-50 disabled:cursor-not-allowed text-white text-[14px] font-medium px-3.5 py-2 transition-all duration-200 ease-ros"
          >
            {extracting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ArrowRight className="w-3.5 h-3.5" />}
            {extracting ? `Reading resumes (${extractProgress}/${files.length})...` : "Extract & review"}
          </button>
        </div>
      )}

      {rows && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-[13px] text-slate-500 dark:text-slate-400">
              {rows.length} resume{rows.length === 1 ? "" : "s"} processed -- review and fix anything below before saving.
            </p>
            <button
              type="button"
              onClick={() => {
                setRows(null);
                setFiles([]);
              }}
              className="text-[13px] font-medium text-slate-500 hover:text-slate-800"
            >
              Start over
            </button>
          </div>

          {pickable.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40 px-3 py-2">
              <Link2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span className="text-[13px] text-slate-500 dark:text-slate-400">
                Link all uploaded candidates to a mandate (optional):
              </span>
              <select
                value={bulkMandateId}
                onChange={(e) => setBulkMandateId(e.target.value)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 px-2 py-1 text-[13px] max-w-[16rem]"
              >
                <option value="">No mandate -- general pipeline</option>
                {pickable.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.role_title} — {m.client_name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => setRows((prev) => (prev ? prev.map((r) => ({ ...r, mandate_id: bulkMandateId })) : prev))}
                className="text-[13px] font-medium text-teal-600 hover:text-teal-700"
              >
                Apply to all
              </button>
            </div>
          )}

          {rows
            .filter((row) => row.notResume)
            .map((row) => (
              <div key={row.fileName} className="flex items-start gap-2 rounded-ros-lg border border-rose-200 bg-rose-50/60 p-3 text-[13px] dark:border-rose-900 dark:bg-rose-950/20">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600" />
                <div className="min-w-0">
                  <p className="truncate font-medium text-slate-800 dark:text-slate-200">{row.fileName}</p>
                  <p className="text-rose-700 dark:text-rose-300">{row.error ?? "This doesn't look like a resume, so it was not added."}</p>
                </div>
              </div>
            ))}

          {rows.filter((row) => !row.notResume).map((row) => (
            <div
              key={row.fileName}
              className={`bg-white dark:bg-slate-900 border rounded-ros-lg p-3.5 shadow-ros-sm ${
                row.duplicate ? "border-amber-200 bg-amber-50/30" : "border-slate-100 dark:border-slate-800"
              }`}
            >
              <div className="flex items-start justify-between gap-3 mb-2.5">
                <div className="flex items-center gap-2 min-w-0">
                  {row.createState !== "saved" && (
                    // FIX: this used to be disabled whenever extraction
                    // failed (row.ok === false), which combined with the
                    // fields below being hidden in that same case meant an
                    // extraction failure was a dead end -- no error was ever
                    // shown (the backend silently reported ok: true with
                    // blank fields), and even now that it correctly reports
                    // ok: false, there'd be no way to manually fill the row
                    // in and still save it. The fields are now always
                    // editable, so this can stay enabled too -- the
                    // recruiter fills in what the AI couldn't find and
                    // checks the box themselves when it's ready.
                    <input
                      type="checkbox"
                      checked={row.included}
                      onChange={(e) => updateRow(row.fileName, { included: e.target.checked })}
                    />
                  )}
                  <FileText className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                  <span className="text-[13px] font-medium text-slate-700 dark:text-slate-300 truncate">
                    {row.fileName}
                  </span>
                </div>
                {row.createState === "saved" && row.createdCandidateId && (
                  <Link
                    target="_blank" rel="noopener noreferrer" href={`/candidates/${row.createdCandidateId}`}
                    className="flex items-center gap-1 text-[13px] font-medium text-emerald-700 bg-emerald-50 rounded-full px-2.5 py-1 shrink-0"
                  >
                    <Check className="w-3 h-3" /> {row.alreadyInRole ? "Already in this role" : row.addedExisting ? "Added to role" : row.mandate_id && !row.linkError ? "Created & linked" : "Created"}
                  </Link>
                )}
              </div>

              {!row.ok && (
                <p className="flex items-center gap-1.5 text-[13px] text-rose-600 mb-2">
                  <AlertTriangle className="w-3.5 h-3.5" /> {row.error ?? "Couldn't process this file."}
                </p>
              )}

              {row.createState !== "saved" && !row.email.trim() && (
                <p className="flex items-center gap-1.5 text-[13px] text-amber-700 mb-2.5">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  {row.phone.replace(/\D/g, "").length >= 10
                    ? "No email found on this CV. It will be saved with the mobile number only, with no email sent. Add the email later, or here now."
                    : "No email or mobile number found on this CV. Add one of them to save this profile."}
                </p>
              )}

              {row.duplicate && fixedMandate && row.createState !== "saved" && (
                <p className="flex items-center gap-1.5 text-[13px] text-teal-700 mb-2.5">
                  <Check className="w-3.5 h-3.5" />
                  Already in the CRM as{" "}
                  <Link target="_blank" rel="noopener noreferrer" href={`/candidates/${row.duplicate.candidateId}`} className="underline font-medium">
                    {row.duplicate.fullName}
                  </Link>
                  . No second profile is made. They are added to this role as they are, and the fields below are not used.
                </p>
              )}
              {row.duplicate && !fixedMandate && (
                <p className="flex items-center gap-1.5 text-[13px] text-amber-700 mb-2.5">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  Looks like this email already exists --{" "}
                  <Link target="_blank" rel="noopener noreferrer" href={`/candidates/${row.duplicate.candidateId}`} className="underline font-medium">
                    {row.duplicate.fullName}
                  </Link>
                  . Unchecked by default so a duplicate isn&apos;t created; open their profile instead if you want to
                  attach this resume there.
                </p>
              )}

              {
                // FIX: previously gated on row.ok, so a failed extraction
                // (or the old silent-null bug this masked) hid every field
                // entirely -- the recruiter had no way to type in what the
                // resume actually said. Always show the form; the error
                // banner above already explains why it's blank/partial.
              }
              {!(fixedMandate && row.duplicate) && (
              <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <Field label="Full name" value={row.full_name} onChange={(v) => updateRow(row.fileName, { full_name: v })} />
                  <Field label="Email" value={row.email} onChange={(v) => updateRow(row.fileName, { email: v })} />
                  <Field label="Mobile" value={row.phone} onChange={(v) => updateRow(row.fileName, { phone: v })} />
                  <Field
                    label="Current city"
                    value={row.current_location}
                    onChange={(v) => updateRow(row.fileName, { current_location: v })}
                  />
                  <Field
                    label="Current employer"
                    value={row.current_employer}
                    onChange={(v) => updateRow(row.fileName, { current_employer: v })}
                  />
                  <Field
                    label="Current title"
                    value={row.current_job_title}
                    onChange={(v) => updateRow(row.fileName, { current_job_title: v })}
                  />
                  <Field
                    label="Experience (years)"
                    value={row.total_experience_years}
                    onChange={(v) => updateRow(row.fileName, { total_experience_years: v })}
                  />
                  <Field
                    label={row.ctcFromFileName ? "Current fixed CTC (LPA) · from file name" : "Current fixed CTC (LPA)"}
                    value={row.current_fixed_ctc}
                    placeholder="e.g. 18"
                    inputMode="decimal"
                    invalid={!!row.current_fixed_ctc.trim() && parseLakhs(row.current_fixed_ctc) === null}
                    onChange={(v) => updateRow(row.fileName, { current_fixed_ctc: v })}
                  />
                  <Field
                    label="Expected fixed CTC (LPA)"
                    value={row.expected_fixed_ctc}
                    placeholder="e.g. 24"
                    inputMode="decimal"
                    invalid={!!row.expected_fixed_ctc.trim() && parseLakhs(row.expected_fixed_ctc) === null}
                    onChange={(v) => updateRow(row.fileName, { expected_fixed_ctc: v })}
                  />
                  {pickable.length > 0 && (
                    <div>
                      <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-0.5">
                        Mandate (optional)
                      </label>
                      <select
                        value={row.mandate_id}
                        onChange={(e) => updateRow(row.fileName, { mandate_id: e.target.value })}
                        disabled={row.createState === "saved"}
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 px-2 py-1 text-[13px] disabled:opacity-60"
                      >
                        <option value="">Not linked</option>
                        {pickable.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.role_title} — {m.client_name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  <div>
                    <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-0.5">
                      Languages known
                    </label>
                    <select
                      multiple
                      value={row.languages_known}
                      onChange={(e) =>
                        updateRow(row.fileName, {
                          languages_known: Array.from(e.target.selectedOptions).map((o) => o.value),
                        })
                      }
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 px-2 py-1 text-[13px] h-[62px]"
                    >
                      {languageOptions.map((l) => (
                        <option key={l} value={l}>
                          {l}
                        </option>
                      ))}
                    </select>
                  </div>
              </div>

              <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-2.5 border-t border-slate-100 dark:border-slate-800 pt-3">
                <div>
                  <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-0.5">Profile type</label>
                  <select
                    value={row.category}
                    onChange={(e) => updateRow(row.fileName, { category: e.target.value, sells_now: [], sells_before: [], customer_segments: [] })}
                    disabled={row.createState === "saved"}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 px-2 py-1 text-[13px]"
                  >
                    <option value="">Not sure</option>
                    {profileTypeOptions.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-0.5">Role level</label>
                  <select
                    value={row.role_level}
                    onChange={(e) => updateRow(row.fileName, { role_level: e.target.value, team_size: "" })}
                    disabled={row.createState === "saved"}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 px-2 py-1 text-[13px]"
                  >
                    <option value="">Not sure</option>
                    {yourLevelOptions.map((l) => (
                      <option key={l.value} value={l.value}>
                        {l.label}
                      </option>
                    ))}
                  </select>
                </div>
                {(row.category === "b2b_sales" || row.category === "b2c_sales") && (
                  <div>
                    <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-0.5">Add what they sell</label>
                    <select
                      value=""
                      onChange={(e) => e.target.value && updateRow(row.fileName, { sells_now: [...row.sells_now, e.target.value].slice(0, 3) })}
                      disabled={row.createState === "saved"}
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 px-2 py-1 text-[13px]"
                    >
                      <option value="">Choose...</option>
                      {(row.category === "b2c_sales" ? b2cSoldGroups : b2bSoldGroups).map((g) => (
                        <optgroup key={g.group} label={g.group}>
                          {g.options.filter((o) => !row.sells_now.includes(o)).map((o) => (
                            <option key={o} value={o}>
                              {o}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                  </div>
                )}
              </div>
              <div className="mt-2.5 space-y-1.5">
                <ChipList label="Sells now (first is main)" items={row.sells_now} onRemove={(v) => updateRow(row.fileName, { sells_now: row.sells_now.filter((x) => x !== v) })} />
                <ChipList label="Sold earlier" items={row.sells_before} onRemove={(v) => updateRow(row.fileName, { sells_before: row.sells_before.filter((x) => x !== v) })} />
                <ChipList label="Industries sold into" items={row.industries} onRemove={(v) => updateRow(row.fileName, { industries: row.industries.filter((x) => x !== v) })} />
                <ChipList label="Sells to" items={row.customer_segments} onRemove={(v) => updateRow(row.fileName, { customer_segments: row.customer_segments.filter((x) => x !== v) })} />
                <ChipList label="Tools" items={row.tools} onRemove={(v) => updateRow(row.fileName, { tools: row.tools.filter((x) => x !== v) })} />
                <ChipList label="Skills" items={row.skills} onRemove={(v) => updateRow(row.fileName, { skills: row.skills.filter((x) => x !== v) })} />
              </div>
              </>
              )}

              {row.createState === "error" && (
                <p className="mt-2 text-[13px] text-rose-600">{row.createError}</p>
              )}
              {row.linkError && <p className="mt-2 text-[13px] text-amber-600">{row.linkError}</p>}
            </div>
          ))}

          {!allDone ? (
            <>
            <label className="mb-2 flex items-start gap-2 text-[13px] text-slate-600 dark:text-slate-300">
              <input type="checkbox" className="mt-0.5" checked={emailThem} onChange={(e) => setEmailThem(e.target.checked)} />
              <span>
                Email them to confirm their profile and add CTC and notice period. Emails are queued and go out gradually (up to 30 a day at first),
                so a large upload never becomes a burst. Untick to create the profiles without emailing anyone.
              </span>
            </label>
            <button
              type="button"
              onClick={handleCreateAll}
              disabled={creating || includedCount === 0}
              className="flex items-center gap-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 disabled:opacity-50 disabled:cursor-not-allowed text-white text-[14px] font-medium px-3.5 py-2 transition-all duration-200 ease-ros"
            >
              {creating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
              {creating
                ? `${fixedMandate ? "Adding to the role" : "Creating candidates"} (${savedCount}/${includedCount})...`
                : fixedMandate
                  ? `Add ${includedCount} to this role`
                  : `Create ${includedCount} candidate${includedCount === 1 ? "" : "s"}`}
            </button>
            </>
          ) : (
            <div className="flex items-center justify-between rounded-lg bg-emerald-50 border border-emerald-200 px-3.5 py-2.5">
              <p className="text-[14px] font-medium text-emerald-800">
                {fixedMandate
                  ? `${savedCount} added to this role.`
                  : `${savedCount} candidate${savedCount === 1 ? "" : "s"} created.`}{" "}
                {rows && rows.every((r) => !r.included || r.addedExisting)
                  ? ""
                  : emailThem
                    ? "Confirmation emails for the new profiles are queued and go out gradually."
                    : "No emails were queued."}
              </p>
              <button
                type="button"
                onClick={() => router.push(fixedMandate ? `/mandates/${fixedMandate.id}` : "/candidates?origin=bulk_resume_upload")}
                className="text-[13px] font-medium text-emerald-700 underline"
              >
                {fixedMandate ? "Back to the role" : "View them"}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// CTC is typed in lakhs per annum. Accepts "18", "18.5", or "18 LPA"; anything else is
// treated as not a number so the box can warn instead of silently saving nothing.
function parseLakhs(raw: string): number | null {
  const t = raw.trim();
  if (!t) return null;
  const m = t.match(/^(\d+(?:\.\d+)?)\s*(?:l|lpa|lac|lacs|lakh|lakhs)?$/i);
  if (!m) return null;
  const n = Number(m[1]);
  return n >= 0 && n <= 120 ? n : null;
}

function Field({
  label,
  value,
  onChange,
  placeholder,
  inputMode,
  invalid,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  inputMode?: "decimal" | "numeric" | "text";
  invalid?: boolean;
}) {
  return (
    <div>
      <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-0.5">{label}</label>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        inputMode={inputMode}
        className={`w-full rounded-lg border px-2 py-1 text-[13px] ${invalid ? "border-rose-300" : "border-slate-200 dark:border-slate-700"}`}
      />
      {invalid && <p className="mt-0.5 text-xs text-rose-600">Enter a number in lakhs, like 18 or 18.5</p>}
    </div>
  );
}

// Read-from-CV values shown as removable chips, so a wrong guess is one tap to fix.
function ChipList({ label, items, onRemove }: { label: string; items: string[]; onRemove: (v: string) => void }) {
  if (items.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="text-xs font-medium text-slate-500 dark:text-slate-400 mr-0.5">{label}:</span>
      {items.map((t) => (
        <span key={t} className="inline-flex items-center gap-1 rounded-full bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-xs text-slate-700 dark:text-slate-200">
          {t}
          <button type="button" onClick={() => onRemove(t)} aria-label={`Remove ${t}`} className="text-slate-400 hover:text-slate-700">
            ×
          </button>
        </span>
      ))}
    </div>
  );
}
