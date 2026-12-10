"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Mail, Phone, Building2, Briefcase, ArrowRight, Trash2, ChevronDown, ChevronUp, Users2, Clock, Search } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Card } from "@/components/ui/card";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import WhatsAppMenu from "@/components/whatsapp-menu";
import { employerTemplates, jobseekerTemplates } from "@/lib/whatsapp-link";

export type InquiryStatus = "new" | "contacted" | "converted" | "dismissed";
export type InquiryKind = "employer" | "jobseeker" | "spam";
export type InquirySource = "employers_page" | "contact_page" | "client_mandate_request";

export interface EmployerInquiryRow {
  id: string;
  created_at: string;
  company_name: string | null;
  industry: string | null;
  custom_industry: string | null;
  full_name: string;
  designation: string | null;
  work_email: string;
  mobile_number: string | null;
  audience: string | null;
  message: string | null;
  role_title: string | null;
  category: string | null;
  city: string | null;
  budget_min: number | null;
  budget_max: number | null;
  source: InquirySource;
  status: InquiryStatus;
  notes: string | null;
  converted_client_id: string | null;
  converted_mandate_id: string | null;
  converted_lead_id: string | null;
  // Deeper brief fields -- present when the client filled these in
  // themselves via the shared mandate-request link, or when a recruiter
  // fills them in manually before promoting to a real mandate.
  sub_domains: string[] | null;
  cities: string[] | null;
  experience_min: number | null;
  experience_max: number | null;
  hiring_reason: string | null;
  team_handling: string | null;
  team_size_band: string | null;
  work_mode: string | null;
  working_days: string | null;
  shift_timing: string | null;
  reporting_manager_title: string | null;
  company_size_band: string | null;
  company_highlight_links: string[] | null;
  sales_cycle: string | null;
  deal_size_currency: string | null;
  deal_size_band: string | null;
  customer_profile: string | null;
  expectation_3_month: string | null;
  expectation_6_month: string | null;
  expectation_1_year: string | null;
  selling_style: string | null;
  preferred_industries: string[] | null;
  industries_sold_to: string[] | null;
  languages_required: string[] | null;
  week_off: string[] | null;
  week_off_type: string | null;
  rotational_offs_per_week: number | null;
  mandatory_working_days: string[] | null;
  b2c_customer_types: string[] | null;
  client_profile: string[] | null;
  // Set only when this brief was submitted by a client who already has
  // Client Portal access (self-service, no shareable link needed) --
  // lets Create Mandate auto-link the new mandate to their existing
  // client record instead of leaving mandates.client_id unset.
  existing_client_id: string | null;
  owner_id: string | null;
  kind: InquiryKind;
  kind_reason: string | null;
}

export type TeamMember = {
  id: string;
  full_name: string | null;
  email: string;
  role: string;
  specialties: string[] | null;
};

const SOURCE_LABEL: Partial<Record<InquirySource, string>> = {
  employers_page: "Employer form",
  client_mandate_request: "Client brief",
};

const STATUS_TONE: Record<InquiryStatus, BadgeTone> = {
  new: "info",
  contacted: "warning",
  converted: "success",
  dismissed: "neutral",
};

const STATUS_LABEL: Record<InquiryStatus, string> = {
  new: "New",
  contacted: "Contacted",
  converted: "Converted",
  dismissed: "Dismissed",
};

const CATEGORY_LABEL: Record<string, string> = {
  b2b_sales: "B2B Sales",
  b2c_sales: "B2C Sales",
  non_sales: "Non-Sales / Other",
};

const KIND_TABS: { key: InquiryKind; label: string }[] = [
  { key: "employer", label: "Employer leads" },
  { key: "jobseeker", label: "Jobseekers" },
  { key: "spam", label: "Spam & tests" },
];

const KIND_LABEL: Record<InquiryKind, string> = { employer: "an employer lead", jobseeker: "a jobseeker query", spam: "spam" };

const FILTERS: { key: InquiryStatus | "all"; label: string }[] = [
  { key: "all", label: "All" },
  { key: "new", label: "New" },
  { key: "contacted", label: "Contacted" },
  { key: "converted", label: "Converted" },
  { key: "dismissed", label: "Dismissed" },
];

// All dates are shown in Indian time, so "today" and "3 Oct" mean the same thing to everyone.
const IST = "Asia/Kolkata";
const dayKeyOf = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: IST }); // YYYY-MM-DD

function dayHeading(key: string, now: number) {
  const today = dayKeyOf(new Date(now).toISOString());
  const yesterday = dayKeyOf(new Date(now - 86_400_000).toISOString());
  const pretty = new Date(`${key}T12:00:00+05:30`).toLocaleDateString("en-IN", {
    timeZone: IST,
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  if (key === today) return `Today · ${pretty}`;
  if (key === yesterday) return `Yesterday · ${pretty}`;
  return pretty;
}

const receivedAt = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { timeZone: IST, day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true });

function ageText(iso: string, now: number) {
  const mins = Math.floor(Math.max(0, now - new Date(iso).getTime()) / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

const waitingDays = (iso: string, now: number) => Math.floor((now - new Date(iso).getTime()) / 86_400_000);

type DateRange = "all" | "today" | "7d" | "30d";
const DATE_RANGES: { key: DateRange; label: string; days: number | null }[] = [
  { key: "all", label: "Any date", days: null },
  { key: "today", label: "Today", days: 0 },
  { key: "7d", label: "Last 7 days", days: 7 },
  { key: "30d", label: "Last 30 days", days: 30 },
];

const SOURCE_FILTERS: { key: InquirySource | "all"; label: string }[] = [
  { key: "all", label: "All sources" },
  { key: "employers_page", label: "Employer form" },
  { key: "contact_page", label: "Contact page" },
  { key: "client_mandate_request", label: "Client brief" },
];

export default function EmployerInquiriesView({
  initialRows,
  teamMembers,
}: {
  initialRows: EmployerInquiryRow[];
  teamMembers: TeamMember[];
}) {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const [rows, setRows] = useState(initialRows);
  const [kindTab, setKindTab] = useState<InquiryKind>("employer");
  const [activeFilter, setActiveFilter] = useState<InquiryStatus | "all">("all");
  const [dateRange, setDateRange] = useState<DateRange>("all");
  const [sourceFilter, setSourceFilter] = useState<InquirySource | "all">("all");
  const [query, setQuery] = useState("");
  // Fixed when the page opens, so "3 days ago" doesn't change under your cursor.
  const [now] = useState(() => Date.now());
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Which row an error belongs to, so it renders under that specific card
  // instead of one generic banner at the top the user has to guess about --
  // null means the error isn't tied to a row (e.g. a bulk-delete failure).
  const [errorRowId, setErrorRowId] = useState<string | null>(null);
  const [assigningId, setAssigningId] = useState<string | null>(null);
  // Cards show a truncated preview by default (company/role summary +
  // 2-line message clamp); expanding shows the full message and every
  // deeper-brief field the client filled in, since a lot of that was
  // previously only reachable by truncated summary lines with no way to
  // see the untruncated values.
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());

  function toggleExpanded(id: string) {
    setExpandedIds((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  // Bulk-select for spam cleanup -- most spam here is bot-submitted garbage
  // (garbled names, dotted-gmail-trick emails, random digit "phone numbers")
  // that a recruiter wants gone permanently, not just relabeled "Dismissed"
  // while still cluttering the list. This is a hard delete, not a status
  // change -- there is deliberately no undo, since these rows have zero
  // legitimate value once identified as spam.
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [deleting, setDeleting] = useState(false);

  // For a given inquiry's category, show the specialists first (matching
  // team member specialties), then everyone else -- so the recruiter doesn't
  // have to hunt through the whole team list to find the right person.
  function teamOptionsFor(category: string | null) {
    const specialists = teamMembers.filter((m) => category && m.specialties?.includes(category));
    const specialistIds = new Set(specialists.map((m) => m.id));
    const others = teamMembers.filter((m) => !specialistIds.has(m.id));
    return { specialists, others };
  }

  async function assignOwner(inquiryId: string, ownerId: string) {
    if (!ownerId) return;
    setAssigningId(inquiryId);
    setError(null);
    const { error: err } = await supabase.rpc("assign_inquiry_owner", {
      p_inquiry_id: inquiryId,
      p_owner_id: ownerId,
    });
    setAssigningId(null);
    if (err) {
      setError(err.message);
      return;
    }
    setRows((cur) => cur.map((r) => (r.id === inquiryId ? { ...r, owner_id: ownerId } : r)));
  }

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const range = DATE_RANGES.find((d) => d.key === dateRange);
    const todayKey = dayKeyOf(new Date(now).toISOString());
    return rows
      .filter((r) => r.kind === kindTab)
      .filter((r) => activeFilter === "all" || r.status === activeFilter)
      .filter((r) => sourceFilter === "all" || r.source === sourceFilter)
      .filter((r) => {
        if (!range || range.days === null) return true;
        if (range.days === 0) return dayKeyOf(r.created_at) === todayKey;
        return now - new Date(r.created_at).getTime() <= range.days * 86_400_000;
      })
      .filter(
        (r) =>
          !q ||
          [r.company_name, r.full_name, r.work_email, r.role_title, r.message, r.designation]
            .filter(Boolean)
            .some((v) => String(v).toLowerCase().includes(q))
      )
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  }, [rows, kindTab, activeFilter, sourceFilter, dateRange, query, now]);

  // Newest day first, newest inquiry first within each day.
  const grouped = useMemo(() => {
    const map = new Map<string, EmployerInquiryRow[]>();
    for (const r of filtered) {
      const key = dayKeyOf(r.created_at);
      map.set(key, [...(map.get(key) ?? []), r]);
    }
    return Array.from(map.entries());
  }, [filtered]);

  // The same person submitting twice (same email or mobile) shows as one lead with a note on the later entry.
  const repeatOf = useMemo(() => {
    const key = (r: EmployerInquiryRow) => [r.work_email?.trim().toLowerCase(), (r.mobile_number ?? "").replace(/\D/g, "").slice(-10)].filter((v) => v && v.length >= 5);
    const sorted = [...rows].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
    const seen = new Map<string, string>();
    const out = new Map<string, number>();
    for (const r of sorted) {
      if (r.kind === "spam") continue;
      let first: string | undefined;
      for (const k of key(r)) { first = seen.get(k) ?? first; }
      if (first) out.set(r.id, (out.get(first) ?? 1) + 1);
      for (const k of key(r)) if (!seen.has(k)) seen.set(k, first ?? r.id);
      if (first) out.set(first, Math.max(out.get(first) ?? 1, (out.get(r.id) ?? 2)));
    }
    return out;
  }, [rows]);

  // New inquiries nobody has touched for a week: these are leads going cold.
  const stale = useMemo(() => rows.filter((r) => r.kind === "employer" && r.status === "new" && waitingDays(r.created_at, now) >= 7), [rows, now]);

  async function moveTo(id: string, kind: InquiryKind) {
    const prev = rows;
    setRows((cur) => cur.map((r) => (r.id === id ? { ...r, kind } : r)));
    const { error: moveError } = await supabase.rpc("mark_inquiry_kind", { p_id: id, p_kind: kind });
    if (moveError) {
      setRows(prev);
      setErrorRowId(id);
      setError(moveError.message);
    }
  }

  async function setStatus(id: string, status: InquiryStatus) {
    const prev = rows;
    setRows((cur) => cur.map((r) => (r.id === id ? { ...r, status } : r)));
    const {
      data: { user },
    } = await supabase.auth.getUser();
    const { error: updateError } = await supabase
      .from("employer_inquiries")
      .update({ status, reviewed_by: user?.id ?? null })
      .eq("id", id);
    if (updateError) {
      setRows(prev);
      setError(updateError.message);
    }
  }

  // Recruiter-gated publish step, part 1: a mandate submitted via a public
  // form lands here, not in public.mandates directly. Clicking this creates
  // the mandate record but as status "draft" -- NOT "open" -- so it still
  // can never appear live on jobs.staffanchor.com yet. It only shows up on
  // the internal Mandates page, where a recruiter reviews/edits it (existing
  // edit controls) and then explicitly clicks "Publish mandate" there (part
  // 2, in basic-details-panel.tsx) to flip it to "open" and make it public.
  async function createMandate(row: EmployerInquiryRow) {
    if (row.converted_mandate_id) {
      router.push(`/mandates/${row.converted_mandate_id}`);
      return;
    }
    if (!row.company_name || !row.role_title) return;
    setBusyId(row.id);
    setError(null);
    setErrorRowId(null);
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();

      const contactLines = [
        `Contact: ${row.full_name}${row.designation ? ` (${row.designation})` : ""}`,
        `Email: ${row.work_email}`,
        row.mobile_number ? `Mobile: ${row.mobile_number}` : null,
        "",
        row.message ?? "",
      ]
        .filter((l) => l !== null)
        .join("\n");

      // cities/sub_domains can come back as an empty array (not null) when
      // the client left the field blank, so `?? []` alone doesn't fall back
      // to the singular `city` column -- check length explicitly.
      const cities = row.cities?.length ? row.cities : row.city ? [row.city] : [];
      const subDomains = row.sub_domains ?? [];

      const { data: mandate, error: mandateError } = await supabase
        .from("mandates")
        .insert({
          client_id: row.existing_client_id,
          client_name: row.company_name,
          role_title: row.role_title,
          category: row.category,
          sub_domains: subDomains,
          sub_domain: subDomains.join(", ") || null,
          cities,
          city: cities[0] ?? null,
          budget_min: row.budget_min,
          budget_max: row.budget_max,
          experience_min: row.experience_min,
          experience_max: row.experience_max,
          hiring_reason: row.hiring_reason,
          team_handling: row.team_handling,
          team_size_band: row.team_size_band,
          work_mode: row.work_mode,
          working_days: row.working_days,
          shift_timing: row.shift_timing,
          reporting_manager_title: row.reporting_manager_title,
          company_size_band: row.company_size_band,
          company_highlight_links: row.company_highlight_links ?? [],
          sales_cycle: row.sales_cycle,
          deal_size_currency: row.deal_size_currency,
          deal_size_band: row.deal_size_band,
          customer_profile: row.customer_profile,
          expectation_3_month: row.expectation_3_month,
          expectation_6_month: row.expectation_6_month,
          expectation_1_year: row.expectation_1_year,
          selling_style: row.selling_style,
          preferred_industries: row.preferred_industries ?? [],
          industries_sold_to: row.industries_sold_to ?? [],
          languages_required: row.languages_required ?? [],
          week_off: row.week_off ?? [],
          week_off_type: row.week_off_type,
          rotational_offs_per_week: row.rotational_offs_per_week,
          mandatory_working_days: row.mandatory_working_days ?? [],
          b2c_customer_types: row.b2c_customer_types ?? [],
          client_profile: row.client_profile ?? [],
          notes: contactLines,
          status: "draft",
        })
        .select("id")
        .single();
      if (mandateError || !mandate) throw mandateError ?? new Error("Failed to create mandate");

      // Carry the inquiry's assigned owner (if any) over as mandate staffing,
      // so ownership doesn't get lost the moment it's promoted to a mandate.
      if (row.owner_id) {
        await supabase.rpc("assign_mandate_staff", { p_mandate_id: mandate.id, p_freelancer_id: row.owner_id });
      }

      const { error: inquiryError } = await supabase
        .from("employer_inquiries")
        .update({ status: "converted", converted_mandate_id: mandate.id, reviewed_by: user?.id ?? null })
        .eq("id", row.id);
      if (inquiryError) throw inquiryError;

      setRows((cur) =>
        cur.map((r) => (r.id === row.id ? { ...r, status: "converted", converted_mandate_id: mandate.id } : r))
      );
      router.push(`/mandates/${mandate.id}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create mandate");
      setErrorRowId(row.id);
    } finally {
      setBusyId(null);
    }
  }

  // Contact-form enquiries carry no company name, so they had no convert button. Ask for the company
  // right on the card (prefilled when the message names it), then convert as usual.
  const [companyAskFor, setCompanyAskFor] = useState<string | null>(null);
  const [companyDraft, setCompanyDraft] = useState("");
  function guessCompany(msg: string | null) {
    const m = (msg ?? "").match(/(?:Company:|from|at)\s+([A-Z][\w&-]*(?: [A-Z][\w&-]*){0,3})/);
    return m ? m[1].trim() : "";
  }

  async function convertToClient(row: EmployerInquiryRow) {
    if (row.converted_client_id) {
      router.push(`/clients/${row.converted_client_id}`);
      return;
    }
    if (!row.company_name) return; // Contact Us submissions carry no company name -- nothing to convert.
    setBusyId(row.id);
    setError(null);
    setErrorRowId(null);
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();

      // Owner defaults to whoever is doing the converting, so the record
      // doesn't disappear from their own "my clients" list right after they
      // created it. A pre-existing inquiry assignment (row.owner_id) still
      // wins if one was set, since that reflects a deliberate handoff.
      const { data: client, error: clientError } = await supabase
        .from("clients")
        .insert({
          name: row.company_name,
          industry: row.industry === "Other" ? row.custom_industry : row.industry,
          owner_id: row.owner_id ?? user?.id ?? null,
        })
        .select("id")
        .single();
      if (clientError || !client) throw clientError ?? new Error("Failed to create client");

      const { error: contactError } = await supabase.from("client_contacts").insert({
        client_id: client.id,
        full_name: row.full_name,
        designation: row.designation,
        email: row.work_email,
        phone: row.mobile_number,
        is_primary: true,
      });
      if (contactError) throw contactError;

      const { error: inquiryError } = await supabase
        .from("employer_inquiries")
        .update({ status: "converted", converted_client_id: client.id, reviewed_by: user?.id ?? null })
        .eq("id", row.id);
      if (inquiryError) throw inquiryError;

      setRows((cur) =>
        cur.map((r) => (r.id === row.id ? { ...r, status: "converted", converted_client_id: client.id } : r))
      );
      router.push(`/clients/${client.id}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to convert to client");
      setErrorRowId(row.id);
    } finally {
      setBusyId(null);
    }
  }

  // Alternate conversion path: for an inquiry that isn't ready to become a
  // real mandate yet (or is a B2B/B2C prospect rather than a hiring
  // request), send it into the Sales pipeline instead so it isn't lost.
  // Source is always "website" -- these came from staffanchor.com forms,
  // not manual entry or a paid sourcing tool.
  async function convertToSalesLead(row: EmployerInquiryRow) {
    if (row.converted_lead_id) {
      router.push(`/client-acquisition/sales/${row.converted_lead_id}`);
      return;
    }
    if (!row.company_name) return;
    setBusyId(row.id);
    setError(null);
    setErrorRowId(null);
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();

      const noteLines = [row.message ?? "", row.role_title ? `\nRole of interest: ${row.role_title}` : null]
        .filter((l) => l)
        .join("\n");

      const { data: lead, error: leadError } = await supabase
        .from("sales_leads")
        .insert({
          company_name: row.company_name,
          company_industry: row.industry === "Other" ? row.custom_industry : row.industry,
          contact_name: row.full_name,
          contact_title: row.designation,
          contact_email: row.work_email,
          contact_phone: row.mobile_number,
          source: "website",
          notes: noteLines || null,
        })
        .select("id")
        .single();
      if (leadError || !lead) throw leadError ?? new Error("Failed to create sales lead");

      // Same owner-defaulting rule as convertToClient above: fall back to
      // the converting user so the lead doesn't vanish from their own
      // scoped Sales view the moment they create it.
      await supabase.from("sales_leads").update({ owner_id: row.owner_id ?? user?.id ?? null }).eq("id", lead.id);

      const { error: inquiryError } = await supabase
        .from("employer_inquiries")
        .update({ status: "converted", converted_lead_id: lead.id, reviewed_by: user?.id ?? null })
        .eq("id", row.id);
      if (inquiryError) throw inquiryError;

      setRows((cur) =>
        cur.map((r) => (r.id === row.id ? { ...r, status: "converted", converted_lead_id: lead.id } : r))
      );
      router.push(`/client-acquisition/sales/${lead.id}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create sales lead");
      setErrorRowId(row.id);
    } finally {
      setBusyId(null);
    }
  }

  function toggleSelected(id: string) {
    setSelected((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSelectAllFiltered() {
    setSelected((cur) => {
      const allSelected = filtered.length > 0 && filtered.every((r) => cur.has(r.id));
      if (allSelected) return new Set();
      return new Set(filtered.map((r) => r.id));
    });
  }

  async function deleteSelected() {
    if (selected.size === 0) return;
    const ids = Array.from(selected);
    if (!window.confirm(`Permanently delete ${ids.length} inquir${ids.length === 1 ? "y" : "ies"}? This can't be undone.`)) {
      return;
    }
    setDeleting(true);
    setError(null);
    const { error: deleteError } = await supabase.from("employer_inquiries").delete().in("id", ids);
    setDeleting(false);
    if (deleteError) {
      setError(deleteError.message);
      setErrorRowId(null);
      return;
    }
    setRows((cur) => cur.filter((r) => !selected.has(r.id)));
    setSelected(new Set());
  }

  return (
    <div>
      {selected.size > 0 && (
        <div className="flex items-center justify-between gap-3 mb-3 rounded-ros-md border border-rose-200 dark:border-rose-900/50 bg-rose-50 dark:bg-rose-950/30 px-3 py-2">
          <p className="text-[13px] font-medium text-rose-700 dark:text-rose-300">
            {selected.size} selected
          </p>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setSelected(new Set())}
              className="text-[13px] font-medium text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
            >
              Clear
            </button>
            <button
              onClick={deleteSelected}
              disabled={deleting}
              className="flex items-center gap-1.5 text-[13px] font-medium px-2.5 py-1.5 rounded-ros-md bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white transition-colors duration-200 ease-ros"
            >
              <Trash2 className="w-3 h-3" />
              {deleting ? "Deleting…" : "Delete permanently"}
            </button>
          </div>
        </div>
      )}

      <div className="mb-3 flex items-center gap-1 border-b border-slate-200 dark:border-slate-700">
        {KIND_TABS.map((t) => {
          const count = rows.filter((r) => r.kind === t.key).length;
          const active = kindTab === t.key;
          return (
            <button
              key={t.key}
              onClick={() => {
                setKindTab(t.key);
                setActiveFilter("all");
                setSelected(new Set());
              }}
              className={`-mb-px border-b-2 px-3 py-2 text-[14px] font-medium transition-colors ${
                active
                  ? "border-slate-900 text-slate-900 dark:border-slate-100 dark:text-slate-100"
                  : "border-transparent text-slate-500 hover:text-slate-700 dark:text-slate-400"
              }`}
            >
              {t.label} <span className="ml-1 text-xs text-slate-400">{count}</span>
            </button>
          );
        })}
      </div>

      {kindTab === "jobseeker" && (
        <p className="mb-3 text-[13px] text-slate-500 dark:text-slate-400">
          People who wrote in as jobseekers. Reply by email, then mark them as replied.
        </p>
      )}
      {kindTab === "spam" && (
        <p className="mb-3 text-[13px] text-slate-500 dark:text-slate-400">
          Caught automatically (marketing pitches, tests, blocked senders). If something here is real, use &ldquo;Not spam&rdquo;.
        </p>
      )}

      <div className="flex items-center gap-1.5 mb-3">
        <label className="flex items-center gap-1.5 text-[13px] font-medium text-slate-500 dark:text-slate-400 mr-1 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={filtered.length > 0 && filtered.every((r) => selected.has(r.id))}
            onChange={toggleSelectAllFiltered}
            className="rounded border-slate-300 dark:border-slate-600"
          />
          Select all
        </label>
        {FILTERS.map((f) => (
          <button
            key={f.key}
            onClick={() => setActiveFilter(f.key)}
            className={`text-[13px] font-medium px-2.5 py-1 rounded-ros-full border transition-colors duration-200 ease-ros ${
              activeFilter === f.key
                ? "bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-900 dark:border-slate-100"
                : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600"
            }`}
          >
            {f.label}
            {f.key !== "all" && ` (${rows.filter((r) => r.kind === kindTab && r.status === f.key).length})`}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-1.5 mb-3">
        {DATE_RANGES.map((d) => (
          <button
            key={d.key}
            onClick={() => setDateRange(d.key)}
            className={`text-[13px] font-medium px-2.5 py-1 rounded-ros-full border transition-colors duration-200 ease-ros ${
              dateRange === d.key
                ? "bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-900 dark:border-slate-100"
                : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700 hover:border-slate-300"
            }`}
          >
            {d.label}
          </button>
        ))}
        <select
          value={sourceFilter}
          onChange={(e) => setSourceFilter(e.target.value as InquirySource | "all")}
          className="text-[13px] rounded-ros-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-slate-600 dark:text-slate-300"
        >
          {SOURCE_FILTERS.map((f) => (
            <option key={f.key} value={f.key}>
              {f.label}
            </option>
          ))}
        </select>
        <div className="relative ml-auto">
          <Search className="absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search name, company, email, message"
            className="w-64 rounded-ros-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 py-1 pl-7 pr-2 text-[13px]"
          />
        </div>
      </div>

      {kindTab === "employer" && stale.length > 0 && activeFilter !== "new" && (
        <button
          type="button"
          onClick={() => {
            setActiveFilter("new");
            setDateRange("all");
          }}
          className="mb-3 flex w-full items-center gap-2 rounded-ros-md border border-amber-200 bg-amber-50 px-3 py-2 text-left text-[13px] text-amber-800 hover:bg-amber-100"
        >
          <Clock className="h-3.5 w-3.5 shrink-0" />
          <span suppressHydrationWarning>
            <strong>{stale.length}</strong> new inquir{stale.length === 1 ? "y has" : "ies have"} been waiting a week or more. Show them.
          </span>
        </button>
      )}

      {error && !errorRowId && (
        <p className="text-[13px] text-rose-600 dark:text-rose-400 mb-3">{error}</p>
      )}

      <div className="space-y-5">
        {grouped.map(([key, items]) => (
          <section key={key}>
            <div className="sticky top-0 z-10 -mx-1 mb-2 flex items-baseline gap-2 bg-white/90 dark:bg-slate-950/90 px-1 py-1.5 backdrop-blur">
              <h2 className="text-[13px] font-semibold text-slate-800 dark:text-slate-100" suppressHydrationWarning>{dayHeading(key, now)}</h2>
              <span className="text-xs text-slate-400">
                {items.length} inquir{items.length === 1 ? "y" : "ies"}
              </span>
            </div>
            <div className="space-y-2.5">
        {items.map((row) => {
          const isMandate = (row.source === "employers_page" || row.source === "client_mandate_request") && !!row.role_title;
          return (
            <Card key={row.id} padded={false} className="p-4">
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-start gap-3 min-w-0">
                  <input
                    type="checkbox"
                    checked={selected.has(row.id)}
                    onChange={() => toggleSelected(row.id)}
                    className="mt-1 rounded border-slate-300 dark:border-slate-600 shrink-0"
                  />
                  <div className="min-w-0">
                  <div className="flex items-center gap-2 mb-1">
                    <p className="text-[15px] font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {row.company_name ?? row.full_name}
                    </p>
                    <Badge tone={STATUS_TONE[row.status]} size="sm">
                      {STATUS_LABEL[row.status]}
                    </Badge>
                    {isMandate ? (
                      <Badge tone="accent" size="sm" icon={<Briefcase className="w-2.5 h-2.5" />}>
                        Mandate
                      </Badge>
                    ) : (
                      <Badge tone="neutral" size="sm">Contact</Badge>
                    )}
                    {SOURCE_LABEL[row.source] && (
                      <Badge tone="neutral" size="sm" className="normal-case tracking-normal">
                        {SOURCE_LABEL[row.source]}
                      </Badge>
                    )}
                    {row.existing_client_id && (
                      <Badge tone="success" size="sm" className="normal-case tracking-normal">
                        Existing client
                      </Badge>
                    )}
                    {row.kind !== "employer" && row.kind_reason && (
                      <Badge tone="neutral" size="sm" className="normal-case tracking-normal">
                        {row.kind_reason}
                      </Badge>
                    )}
                    {row.audience && (
                      <Badge tone="info" size="sm" className="normal-case tracking-normal">
                        {row.audience}
                      </Badge>
                    )}
                    {(row.industry || row.custom_industry) && (
                      <Badge tone="neutral" size="sm" className="normal-case tracking-normal">
                        {row.industry === "Other" ? row.custom_industry : row.industry}
                      </Badge>
                    )}
                    <button
                      onClick={() => toggleExpanded(row.id)}
                      className="ml-auto flex items-center gap-0.5 text-xs font-medium text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors duration-200 ease-ros shrink-0"
                    >
                      {expandedIds.has(row.id) ? (
                        <>
                          Less <ChevronUp className="w-3 h-3" />
                        </>
                      ) : (
                        <>
                          Full details <ChevronDown className="w-3 h-3" />
                        </>
                      )}
                    </button>
                  </div>

                  {isMandate && (
                    <>
                      <p className="text-[13px] text-slate-700 dark:text-slate-300 font-medium">
                        {row.role_title}
                        {row.category && (
                          <span className="text-slate-400 dark:text-slate-500 font-normal">
                            {" "}
                            · {CATEGORY_LABEL[row.category] ?? row.category}
                          </span>
                        )}
                        {(row.cities?.length ? row.cities.join(", ") : row.city) && (
                          <span className="text-slate-400 dark:text-slate-500 font-normal">
                            {" "}
                            · {row.cities?.length ? row.cities.join(", ") : row.city}
                          </span>
                        )}
                        {(row.budget_min !== null || row.budget_max !== null) && (
                          <span className="text-slate-400 dark:text-slate-500 font-normal">
                            {" "}
                            · ₹{row.budget_min ?? "0"}-{row.budget_max ?? "+"}L
                          </span>
                        )}
                      </p>
                      {(row.sub_domains?.length ||
                        row.sales_cycle ||
                        row.deal_size_band ||
                        row.work_mode ||
                        row.selling_style ||
                        row.languages_required?.length ||
                        row.preferred_industries?.length) && (
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          {[
                            row.sub_domains?.length ? row.sub_domains.join(", ") : null,
                            row.sales_cycle ? `${row.sales_cycle} cycle` : null,
                            row.deal_size_band ? `${row.deal_size_currency ?? ""} ${row.deal_size_band} deals`.trim() : null,
                            row.work_mode,
                            row.selling_style ? `${row.selling_style} seller` : null,
                            row.preferred_industries?.length ? `Background: ${row.preferred_industries.join(", ")}` : null,
                            row.industries_sold_to?.length ? `Sells to: ${row.industries_sold_to.join(", ")}` : null,
                            row.languages_required?.length ? `Languages: ${row.languages_required.join(", ")}` : null,
                            row.week_off_type === "fixed" && row.week_off?.length ? `Off: ${row.week_off.join(", ")}` : null,
                            row.week_off_type === "rotational" && row.rotational_offs_per_week
                              ? `${row.rotational_offs_per_week} rotational off${row.rotational_offs_per_week > 1 ? "s" : ""}/week${
                                  row.mandatory_working_days?.length ? ` (${row.mandatory_working_days.join(", ")} mandatory)` : ""
                                }`
                              : null,
                            row.b2c_customer_types?.length ? `Consumers: ${row.b2c_customer_types.join(", ")}` : null,
                            row.client_profile?.length ? `Talks to: ${row.client_profile.join(", ")}` : null,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      )}
                    </>
                  )}

                  {row.company_name && (
                    <p className="text-[13px] text-slate-600 dark:text-slate-400">
                      {row.full_name}
                      {row.designation && <span className="text-slate-400 dark:text-slate-500"> · {row.designation}</span>}
                    </p>
                  )}
                  {row.message && (
                    <p
                      className={`text-[13px] text-slate-600 dark:text-slate-400 mt-1 whitespace-pre-line ${
                        expandedIds.has(row.id) ? "" : "line-clamp-2"
                      }`}
                    >
                      {row.message}
                    </p>
                  )}
                  <div className="flex items-center gap-3 mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                    <span className="flex items-center gap-1">
                      <Mail className="w-3 h-3" /> {row.work_email}
                    </span>
                    {row.mobile_number && (
                      <span className="flex items-center gap-1">
                        <Phone className="w-3 h-3" /> {row.mobile_number}
                      </span>
                    )}
                    <span className="flex items-center gap-1 font-medium text-slate-600 dark:text-slate-300" title={new Date(row.created_at).toISOString()}>
                      <Clock className="w-3 h-3" /> Received {receivedAt(row.created_at)}
                      <span className="font-normal text-slate-400" suppressHydrationWarning> · {ageText(row.created_at, now)}</span>
                    </span>
                    {(repeatOf.get(row.id) ?? 0) > 1 && (
                      <Badge tone="neutral" size="sm" className="normal-case tracking-normal">Sent {repeatOf.get(row.id)} times, same person</Badge>
                    )}
                    {row.status === "new" && waitingDays(row.created_at, now) >= 2 && (
                      <span suppressHydrationWarning>
                        <Badge tone={waitingDays(row.created_at, now) >= 7 ? "danger" : "warning"} size="sm" className="normal-case tracking-normal">
                          Waiting {waitingDays(row.created_at, now)} days
                        </Badge>
                      </span>
                    )}
                  </div>

                  {expandedIds.has(row.id) && (
                    <div className="mt-2.5 pt-2.5 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                      {[
                        ["Category", row.category ? CATEGORY_LABEL[row.category] ?? row.category : null],
                        ["Sub-domains", row.sub_domains?.length ? row.sub_domains.join(", ") : null],
                        ["Cities", row.cities?.length ? row.cities.join(", ") : row.city],
                        ["Budget", row.budget_min !== null || row.budget_max !== null ? `₹${row.budget_min ?? "0"}-${row.budget_max ?? "+"}L` : null],
                        ["Experience", row.experience_min !== null || row.experience_max !== null ? `${row.experience_min ?? "0"}-${row.experience_max ?? "+"} yrs` : null],
                        ["Hiring reason", row.hiring_reason],
                        ["Team handling", row.team_handling],
                        ["Team size", row.team_size_band],
                        ["Work mode", row.work_mode],
                        ["Working days", row.working_days],
                        ["Shift timing", row.shift_timing],
                        ["Reports to", row.reporting_manager_title],
                        ["Company size", row.company_size_band],
                        ["Sales cycle", row.sales_cycle],
                        ["Deal size", row.deal_size_band ? `${row.deal_size_currency ?? ""} ${row.deal_size_band}`.trim() : null],
                        ["Customer profile", row.customer_profile],
                        ["3-month expectation", row.expectation_3_month],
                        ["6-month expectation", row.expectation_6_month],
                        ["1-year expectation", row.expectation_1_year],
                        ["Selling style", row.selling_style],
                        ["Background industries", row.preferred_industries?.length ? row.preferred_industries.join(", ") : null],
                        ["Sells to industries", row.industries_sold_to?.length ? row.industries_sold_to.join(", ") : null],
                        ["Languages required", row.languages_required?.length ? row.languages_required.join(", ") : null],
                        [
                          "Week off",
                          row.week_off_type === "fixed"
                            ? row.week_off?.length
                              ? row.week_off.join(", ")
                              : null
                            : row.week_off_type === "rotational" && row.rotational_offs_per_week
                            ? `${row.rotational_offs_per_week}/week rotational${row.mandatory_working_days?.length ? ` (${row.mandatory_working_days.join(", ")} mandatory)` : ""}`
                            : null,
                        ],
                        ["Consumer types", row.b2c_customer_types?.length ? row.b2c_customer_types.join(", ") : null],
                        ["Client profile / talks to", row.client_profile?.length ? row.client_profile.join(", ") : null],
                        ["Company links", row.company_highlight_links?.length ? row.company_highlight_links.join(", ") : null],
                        ["Audience", row.audience],
                        ["Notes", row.notes],
                      ]
                        .filter(([, value]) => value)
                        .map(([label, value]) => (
                          <div key={label}>
                            <span className="text-slate-400 dark:text-slate-500">{label}: </span>
                            <span className="text-slate-700 dark:text-slate-300">{value}</span>
                          </div>
                        ))}
                    </div>
                  )}

                  {errorRowId === row.id && error && (
                    <p className="text-xs text-rose-600 dark:text-rose-400 mt-2">{error}</p>
                  )}
                  </div>
                </div>

                <div className="flex flex-col items-end gap-2 shrink-0">
                  <select
                    value={row.status}
                    onChange={(e) => setStatus(row.id, e.target.value as InquiryStatus)}
                    className="text-[13px] rounded-ros-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 outline-none focus:ring-2 focus:ring-teal-500/30"
                  >
                    <option value="new">New</option>
                    <option value="contacted">Contacted</option>
                    <option value="converted">Converted</option>
                    <option value="dismissed">Dismissed</option>
                  </select>

                  {teamMembers.length > 0 && (() => {
                    const { specialists, others } = teamOptionsFor(row.category);
                    return (
                      <select
                        value={row.owner_id ?? ""}
                        onChange={(e) => assignOwner(row.id, e.target.value)}
                        disabled={assigningId === row.id}
                        className="text-[13px] rounded-ros-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 outline-none focus:ring-2 focus:ring-teal-500/30 disabled:opacity-50"
                      >
                        <option value="">Assign owner...</option>
                        {specialists.length > 0 && (
                          <optgroup label="Matching specialists">
                            {specialists.map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.full_name ?? m.email}
                              </option>
                            ))}
                          </optgroup>
                        )}
                        <optgroup label={specialists.length > 0 ? "Everyone else" : "Team"}>
                          {others.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.full_name ?? m.email}
                            </option>
                          ))}
                        </optgroup>
                      </select>
                    );
                  })()}

                  {row.kind !== "spam" && (
                    <WhatsAppMenu
                      phone={row.mobile_number}
                      templates={row.kind === "jobseeker" ? jobseekerTemplates(row.full_name) : employerTemplates(row.full_name, row.role_title)}
                      className="flex items-center gap-1 text-[13px] font-medium px-2.5 py-1.5 rounded-ros-md bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-emerald-700 dark:text-emerald-400 ring-1 ring-emerald-200 dark:ring-emerald-900 transition-colors duration-200 ease-ros"
                    />
                  )}

                  {row.kind === "jobseeker" && row.status === "new" && (
                    <button
                      onClick={() => setStatus(row.id, "contacted")}
                      className="flex items-center gap-1 text-[13px] font-medium px-2.5 py-1.5 rounded-ros-md bg-teal-600 hover:bg-teal-500 text-white transition-colors duration-200 ease-ros"
                    >
                      <Mail className="w-3 h-3" />
                      Mark replied
                    </button>
                  )}

                  {row.kind === "employer" && (isMandate ? (
                    <button
                      onClick={() => createMandate(row)}
                      disabled={busyId === row.id}
                      className="flex items-center gap-1 text-[13px] font-medium px-2.5 py-1.5 rounded-ros-md bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white transition-colors duration-200 ease-ros"
                    >
                      <Briefcase className="w-3 h-3" />
                      {row.converted_mandate_id
                        ? "View mandate"
                        : busyId === row.id
                        ? "Preparing…"
                        : "Prepare Mandate"}
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  ) : (
                    row.company_name && (
                      <button
                        onClick={() => convertToClient(row)}
                        disabled={busyId === row.id}
                        className="flex items-center gap-1 text-[13px] font-medium px-2.5 py-1.5 rounded-ros-md bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white transition-colors duration-200 ease-ros"
                      >
                        <Building2 className="w-3 h-3" />
                        {row.converted_client_id
                          ? "View client"
                          : busyId === row.id
                          ? "Converting…"
                          : "Convert to Client"}
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    )
                  ))}

                  {row.kind === "employer" && !isMandate && !row.company_name && !row.converted_client_id && !row.converted_mandate_id && !row.converted_lead_id && (
                    companyAskFor === row.id ? (
                      <div className="flex w-full flex-wrap items-center gap-1.5">
                        <input
                          autoFocus
                          value={companyDraft}
                          onChange={(e) => setCompanyDraft(e.target.value.slice(0, 80))}
                          placeholder="Company name"
                          className="w-44 rounded-ros-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-[13px]"
                        />
                        <button
                          disabled={busyId === row.id || companyDraft.trim().length < 2}
                          onClick={() => convertToClient({ ...row, company_name: companyDraft.trim() })}
                          className="flex items-center gap-1 text-[13px] font-medium px-2.5 py-1.5 rounded-ros-md bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white"
                        >
                          <Building2 className="w-3 h-3" /> {busyId === row.id ? "Converting…" : "Create client"}
                        </button>
                        <button
                          disabled={busyId === row.id || companyDraft.trim().length < 2}
                          onClick={() => convertToSalesLead({ ...row, company_name: companyDraft.trim() })}
                          className="flex items-center gap-1 text-[13px] font-medium px-2.5 py-1.5 rounded-ros-md bg-white dark:bg-slate-900 disabled:opacity-50 text-slate-600 dark:text-slate-300 ring-1 ring-slate-200 dark:ring-slate-700"
                        >
                          <Users2 className="w-3 h-3" /> Sales lead
                        </button>
                      </div>
                    ) : (
                      <button
                        onClick={() => {
                          setCompanyAskFor(row.id);
                          setCompanyDraft(guessCompany(row.message));
                        }}
                        className="flex items-center gap-1 text-[13px] font-medium px-2.5 py-1.5 rounded-ros-md bg-teal-600 hover:bg-teal-500 text-white transition-colors duration-200 ease-ros"
                      >
                        <Building2 className="w-3 h-3" />
                        Convert to Client
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    )
                  )}

                  {/* Not ready to be a mandate/client, or just want to keep
                      it warm without committing -- send it to the Sales
                      pipeline instead. Hidden once the inquiry has already
                      been converted some other way. */}
                  {row.kind === "employer" && row.company_name && !row.converted_mandate_id && !row.converted_client_id && (
                    <button
                      onClick={() => convertToSalesLead(row)}
                      disabled={busyId === row.id}
                      className="flex items-center gap-1 text-[13px] font-medium px-2.5 py-1.5 rounded-ros-md bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 text-slate-600 dark:text-slate-300 ring-1 ring-slate-200 dark:ring-slate-700 transition-colors duration-200 ease-ros"
                    >
                      <Users2 className="w-3 h-3" />
                      {row.converted_lead_id
                        ? "View sales lead"
                        : busyId === row.id
                        ? "Moving…"
                        : "Move to Sales Lead"}
                    </button>
                  )}

                  <div className="flex flex-col items-end gap-0.5 text-xs">
                    {(["employer", "jobseeker", "spam"] as InquiryKind[])
                      .filter((k) => k !== row.kind)
                      .map((k) => (
                        <button
                          key={k}
                          onClick={() => moveTo(row.id, k)}
                          className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 underline-offset-2 hover:underline"
                        >
                          {row.kind === "spam" && k === "employer" ? "Not spam" : `This is ${KIND_LABEL[k]}`}
                        </button>
                      ))}
                  </div>
                </div>
              </div>
            </Card>
          );
        })}
            </div>
          </section>
        ))}

        {filtered.length === 0 && (
          <p className="text-[14px] text-slate-500 dark:text-slate-400 text-center py-8">No inquiries in this filter.</p>
        )}
      </div>
    </div>
  );
}
