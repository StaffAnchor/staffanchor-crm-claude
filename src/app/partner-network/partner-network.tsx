"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { ArrowRight, BadgeCheck, Briefcase, CalendarClock, Check, CheckCircle2, ChevronDown, Clock, Eye, EyeOff, FileText, FileUp, Laptop, Loader2, Lock, MapPin, ShieldCheck, Sparkles, Users, Wallet, X } from "lucide-react";
import { commissionFor, formatRupees, payRange, percentText } from "@/lib/partner-network";
import { experienceText } from "@/lib/public-listing";

export type PublicRole = {
  mandate_id: string;
  title: string;
  category: string | null;
  sub_domain: string | null;
  cities: string[] | null;
  work_mode: string | null;
  experience_min: number | null;
  experience_max: number | null;
  budget_min: number | null;
  budget_max: number | null;
  company: string;
  overview: string | null;
  commission_pct: number | null; // left out by the server until the visitor is fully registered
  guarantee_days: number | null;
  apply_deadline: string | null;
  spots_left: number | null;
  posted_at: string | null;
};

// Everything about the role a recruiter needs to start sourcing. Public: the server removes the client's name from every field.
export type RoleBrief = {
  level?: string; work_mode?: string; working_days?: string; shift?: string; week_off?: string; reports_to?: string;
  team_handling?: string; team_size?: string; headcount?: number; sales_cycle?: string; deal_currency?: string; deal_size?: string;
  company_size?: string; urgent?: boolean; own_device?: boolean; languages?: string[]; sells_to?: string[]; preferred_industries?: string[];
  selling_style?: string; customer_profile?: string; must_haves?: string[]; good_to_haves?: string[];
  first_3_months?: string; first_6_months?: string; first_year?: string;
  jd_overview?: string; jd_responsibilities?: string; jd_profile?: string; jd_pay?: string;
};

type State = { stage: "visitor" } | { stage: "verified"; name: string; email: string } | { stage: "member"; name: string; email: string };

const nice = (v: string) => {
  const t = v.replace(/_/g, " ").replace(/\bb2b\b/gi, "B2B").replace(/\bb2c\b/gi, "B2C").replace(/\bsaas\b/gi, "SaaS");
  return t.charAt(0).toUpperCase() + t.slice(1);
};
const input = "w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-[15px] text-slate-900 placeholder:text-slate-400 focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/20";
const primary = "inline-flex items-center justify-center gap-2 rounded-xl bg-teal-600 px-5 py-2.5 text-[15px] font-semibold text-white transition hover:bg-teal-500 disabled:opacity-60";

async function post(url: string, body: unknown) {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; signIn?: boolean };
  return { ok: res.ok && json.ok !== false, error: json.error ?? "Something went wrong. Please try again.", signIn: !!json.signIn };
}

export default function PartnerNetwork({ roles, state, applied, briefs }: { roles: PublicRole[]; state: State; applied: string[]; briefs: Record<string, RoleBrief> }) {
  const router = useRouter();
  const member = state.stage === "member";
  const [joinOpen, setJoinOpen] = useState(false);
  const [wantRole, setWantRole] = useState<string | null>(null); // the role they clicked before registering
  const [justApplied, setJustApplied] = useState<string[]>([]);
  const [scrolled, setScrolled] = useState(false);
  const rolesRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const open = (roleId?: string) => {
    setWantRole(roleId ?? null);
    setJoinOpen(true);
  };
  const signOut = async () => {
    await fetch("/api/partner-public/logout", { method: "POST" });
    router.refresh();
  };
  const goRoles = () => rolesRef.current?.scrollIntoView({ behavior: "smooth" });

  const categories = useMemo(() => Array.from(new Set(roles.map((r) => r.category).filter(Boolean) as string[])), [roles]);
  const cities = useMemo(() => Array.from(new Set(roles.flatMap((r) => r.cities ?? []))), [roles]);
  const [cat, setCat] = useState<string | null>(null);
  const shown = cat ? roles.filter((r) => r.category === cat) : roles;
  const preview = roles.slice(0, 3);

  return (
    <div className="min-h-screen bg-[#f6f7f4] text-slate-900 antialiased">
      {/* Top bar: transparent over the hero, solid once the page is scrolled */}
      <header className={`fixed inset-x-0 top-0 z-30 transition-colors ${scrolled ? "border-b border-white/10 bg-slate-950/90 backdrop-blur" : "bg-transparent"}`}>
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-5 py-3">
          <a href="#top" className="flex items-center gap-2.5 text-white">
            <Image src="/Staffanchor_Logo.svg" alt="StaffAnchor" width={36} height={36} className="h-9 w-9 rounded-lg bg-white/95 p-0.5" priority />
            <span className="text-[15px] font-semibold tracking-tight">StaffAnchor <span className="font-normal text-teal-200/80">Partner Network</span></span>
          </a>
          <nav className="hidden items-center gap-6 text-[14px] text-slate-300 md:flex">
            <a href="#roles" className="hover:text-white">Open roles</a>
            <a href="#how" className="hover:text-white">How it works</a>
            <a href="#faq" className="hover:text-white">FAQ</a>
            <a href="https://staffanchor.com" className="hover:text-white">staffanchor.com</a>
          </nav>
          {member ? (
            <div className="flex items-center gap-3 text-[13px] text-slate-300">
              <span className="hidden lg:inline">{state.email}</span>
              <a href="https://clients.staffanchor.com/login" className="rounded-full bg-teal-500 px-4 py-1.5 text-[13px] font-semibold text-white hover:bg-teal-400">My portal</a>
              <button onClick={signOut} className="rounded-full border border-white/15 px-3 py-1.5 hover:bg-white/10">Sign out</button>
            </div>
          ) : (
            <button onClick={() => open()} className="rounded-full bg-teal-500 px-4 py-1.5 text-[14px] font-semibold text-white shadow-sm hover:bg-teal-400">
              {state.stage === "verified" ? "Finish registering" : "Register free"}
            </button>
          )}
        </div>
      </header>

      {/* Hero */}
      <section id="top" className="relative overflow-hidden bg-slate-950 text-white">
        <div className="pointer-events-none absolute -left-32 -top-24 h-[480px] w-[480px] rounded-full bg-teal-500/25 blur-3xl" />
        <div className="pointer-events-none absolute -right-24 bottom-0 h-[380px] w-[380px] rounded-full bg-emerald-400/10 blur-3xl" />
        <div className="pointer-events-none absolute inset-0 opacity-[0.07] [background-image:radial-gradient(#fff_1px,transparent_1px)] [background-size:22px_22px]" />
        <div className="relative mx-auto grid max-w-6xl gap-10 px-5 pb-20 pt-28 lg:grid-cols-[1.15fr_0.85fr] lg:items-center lg:pt-32">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-teal-400/30 bg-teal-400/10 px-3 py-1 text-[12px] font-medium uppercase tracking-wider text-teal-200">
              <Sparkles className="h-3.5 w-3.5" /> For recruiters and talent partners
            </span>
            <h1 className="mt-5 text-4xl font-semibold leading-[1.06] tracking-tight text-balance sm:text-6xl">
              Bring the people. <span className="text-teal-300">We bring the mandates.</span>
            </h1>
            <p className="mt-5 max-w-xl text-lg text-slate-300 text-balance">
              Choose the live sales and leadership roles you can deliver, submit your candidates, and earn a share of the placement fee on every hire that completes the guarantee period.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <button onClick={goRoles} className={primary}>See open roles <ArrowRight className="h-4 w-4" /></button>
              {!member && (
                <button onClick={() => open()} className="inline-flex items-center gap-2 rounded-xl border border-white/20 px-5 py-2.5 text-[15px] font-semibold text-white hover:bg-white/10">
                  Join the network. It is free
                </button>
              )}
            </div>
            <ul className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-[14px] text-slate-300">
              {["Free to join", "Work on your own hours", "Client names stay confidential"].map((t) => (
                <li key={t} className="flex items-center gap-1.5"><Check className="h-4 w-4 text-teal-300" /> {t}</li>
              ))}
            </ul>
          </div>

          {/* A look at what is open right now. Basic role facts only: no client name, and the payout stays behind registration. */}
          <aside aria-label="Roles open now" className="rounded-3xl border border-white/10 bg-white/[0.06] p-4 backdrop-blur">
            <div className="flex items-center justify-between px-1 pb-3">
              <p className="flex items-center gap-2 text-[13px] font-medium text-slate-200"><span className="relative flex h-2 w-2"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400/70" /><span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" /></span> Open now</p>
              <p className="text-[12px] text-slate-400">{roles.length} {roles.length === 1 ? "role" : "roles"}{cities.length > 0 ? ` · ${cities.length} ${cities.length === 1 ? "city" : "cities"}` : ""}</p>
            </div>
            {preview.length === 0 ? (
              <p className="rounded-2xl bg-white/5 px-4 py-6 text-center text-[14px] text-slate-300">New mandates open often. Register and you will hear first.</p>
            ) : (
              <ul className="space-y-2.5">
                {preview.map((r) => {
                  const pay = payRange(r.budget_min, r.budget_max);
                  return (
                    <li key={r.mandate_id}>
                      <button onClick={goRoles} className="flex w-full items-center gap-3 rounded-2xl bg-white/[0.07] px-4 py-3 text-left transition hover:bg-white/[0.12]">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-400/15 text-teal-300"><Briefcase className="h-4 w-4" /></span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[15px] font-semibold">{r.title}</span>
                          <span className="block truncate text-[12.5px] text-slate-400">{[r.cities?.length ? r.cities.join(", ") : null, r.work_mode ? nice(r.work_mode) : null].filter(Boolean).join(" · ") || "Sales role"}</span>
                        </span>
                        {pay && <span className="shrink-0 rounded-full bg-white/10 px-2.5 py-1 text-[12px] font-medium text-slate-200">{pay}</span>}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            <p className="mt-3 flex items-center gap-1.5 px-1 text-[12px] text-slate-400"><Lock className="h-3.5 w-3.5" /> Commission and payout terms unlock when you register</p>
          </aside>
        </div>
      </section>

      {/* Why */}
      <section className="mx-auto max-w-6xl px-5 py-16">
        <p className="text-[12px] font-semibold uppercase tracking-wider text-teal-700">Why partner with StaffAnchor</p>
        <h2 className="mt-1 max-w-2xl text-3xl font-semibold tracking-tight text-balance">Real mandates, clear terms, and no fees to start</h2>
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {([
            [Briefcase, "Live mandates", "Sales and leadership roles that hiring teams are actively filling, with the practical brief and the full JD."],
            [Wallet, "Clear, fixed terms", "Each role shows its commission and guarantee period, fixed when the role is published. Nothing changes later."],
            [EyeOff, "Confidential clients", "Client names are private. Where a client allows it, we share more under an NDA once you are approved for the role."],
            [Laptop, "Stay independent", "Work from anywhere on your own hours. Pick only the roles you can deliver."],
          ] as [typeof Briefcase, string, string][]).map(([Icon, title, text]) => (
            <div key={title} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 text-teal-700"><Icon className="h-5 w-5" /></span>
              <h3 className="mt-4 text-[16px] font-semibold tracking-tight">{title}</h3>
              <p className="mt-1 text-[14px] leading-relaxed text-slate-600">{text}</p>
            </div>
          ))}
        </div>
      </section>

      {/* How it works */}
      <section id="how" className="scroll-mt-16 bg-white">
        <div className="mx-auto max-w-6xl px-5 py-16">
          <p className="text-[12px] font-semibold uppercase tracking-wider text-teal-700">How it works</p>
          <h2 className="mt-1 text-3xl font-semibold tracking-tight">From sign-up to payout in four steps</h2>
          <ol className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              [ShieldCheck, "Register", "Verify your email and upload your CV. You then see each role's commission."],
              [Briefcase, "Ask to partner on a role", "Tell us why you are the right partner for it. We review every request."],
              [Users, "Submit candidates", "Once approved and the short agreement is signed, submit candidates in your partner portal."],
              [Wallet, "Get paid", "Commission is released after the hire completes the guarantee period and the client has paid. TDS is deducted at source."],
            ].map(([Icon, title, text], i) => {
              const I = Icon as typeof ShieldCheck;
              return (
                <li key={title as string} className="relative rounded-2xl border border-slate-200 bg-[#f6f7f4] p-5">
                  <div className="flex items-center gap-3">
                    <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-600 text-white"><I className="h-[18px] w-[18px]" /></span>
                    <span className="text-[13px] font-semibold text-slate-400">Step {i + 1}</span>
                  </div>
                  <h3 className="mt-3 text-[16px] font-semibold tracking-tight">{title as string}</h3>
                  <p className="mt-1 text-[14px] leading-relaxed text-slate-600">{text as string}</p>
                </li>
              );
            })}
          </ol>
        </div>
      </section>

      {/* Roles */}
      <section id="roles" ref={rolesRef} className="mx-auto max-w-6xl scroll-mt-16 px-5 py-16">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[12px] font-semibold uppercase tracking-wider text-teal-700">Open mandates</p>
            <h2 className="mt-1 text-3xl font-semibold tracking-tight">Roles open for partners</h2>
            <p className="mt-1 text-[14px] text-slate-500">
              {member ? "You are registered, so commission and payout details are shown." : "Commission and payout details unlock when you register."}
            </p>
          </div>
          {categories.length > 1 && (
            <div className="flex flex-wrap gap-2">
              {[null, ...categories].map((c) => (
                <button key={c ?? "all"} onClick={() => setCat(c)} className={`rounded-full px-3.5 py-1.5 text-[13px] font-medium transition ${cat === c ? "bg-slate-900 text-white" : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}`}>
                  {c ? nice(c) : "All roles"}
                </button>
              ))}
            </div>
          )}
        </div>

        {shown.length === 0 ? (
          <div className="mt-6 rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
            <Briefcase className="mx-auto h-8 w-8 text-slate-300" />
            <p className="mt-3 text-[16px] font-medium">No roles are open for partners right now</p>
            <p className="mx-auto mt-1 max-w-md text-[14px] text-slate-500">New mandates open often. Register now and you will be first in line when one does.</p>
            {!member && <button onClick={() => open()} className={`${primary} mt-5`}>Register</button>}
          </div>
        ) : (
          <div className="mt-6 grid gap-5 md:grid-cols-2">
            {shown.map((r) => (
              <RoleCard key={r.mandate_id} role={r} brief={briefs[r.mandate_id] ?? null} member={member} applied={applied.includes(r.mandate_id) || justApplied.includes(r.mandate_id)} autoOpen={member && wantRole === r.mandate_id} onNeedJoin={() => open(r.mandate_id)} onApplied={() => setJustApplied((a) => [...a, r.mandate_id])} />
            ))}
          </div>
        )}
      </section>

      {/* Is this for you */}
      <section className="mx-auto max-w-6xl px-5 pb-16">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-2xl border border-teal-100 bg-teal-50/60 p-6">
            <h3 className="flex items-center gap-2 text-[17px] font-semibold tracking-tight text-teal-900"><CheckCircle2 className="h-5 w-5 text-teal-600" /> A good fit if you</h3>
            <ul className="mt-3 space-y-2 text-[14.5px] text-teal-950/90">
              {["Hire for sales, business development or leadership roles", "Have your own network of candidates, or a way to find them", "Can submit candidates who are interested and have agreed to be considered", "Want to pick roles you can close rather than take everything"].map((t) => <li key={t} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-teal-600" />{t}</li>)}
            </ul>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-6">
            <h3 className="flex items-center gap-2 text-[17px] font-semibold tracking-tight text-slate-900"><Eye className="h-5 w-5 text-slate-500" /> Good to know before you join</h3>
            <ul className="mt-3 space-y-2 text-[14.5px] text-slate-700">
              {["You source candidates yourself. StaffAnchor does not give partners a candidate database or job portal access", "Candidates you submit become part of StaffAnchor's records, and you keep your commission right for the ones you submitted first", "Duplicate submissions are checked, and the first valid submission counts"].map((t) => <li key={t} className="flex gap-2"><span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-slate-400" />{t}</li>)}
            </ul>
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="mx-auto max-w-3xl scroll-mt-16 px-5 pb-16">
        <h2 className="text-3xl font-semibold tracking-tight">Good to know</h2>
        <div className="mt-5 divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white">
          {[
            ["Does it cost anything to join?", "No. Joining and asking to partner on a role are free."],
            ["When do I get paid?", "Each role shows its commission and its guarantee period, and both are fixed when the role is published. You are paid once the hire completes that guarantee period, we confirm the placement and the client has paid. Payment is made within 15 days after that, and TDS is deducted at source as the law requires."],
            ["Why can't I see the client's name?", "Our clients stay confidential. You work from the role details and not the company name, and the same goes for everyone on the network. For some roles we share more after you are approved and have signed an NDA."],
            ["Do you give me candidates or a database to search?", "No. Partners find candidates through their own network and tools. We give you the roles, the brief and the process."],
            ["What happens to the CVs I submit?", "They become part of StaffAnchor's records, so we can put them in front of the client and consider the candidate for other suitable roles. You keep your commission right for candidates you submitted first, and you confirm that each candidate has agreed to be considered."],
            ["What happens after I send a request?", "We review your profile and your note. If approved, you get a short partner agreement to accept and access to submit candidates for that role."],
            ["Who can join?", "Recruiters and talent partners with experience hiring in sales and leadership. We review every registration."],
          ].map(([q, a]) => (
            <details key={q} className="group px-5 py-4">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-[15px] font-medium">
                {q}
                <ChevronDown className="h-4 w-4 shrink-0 text-slate-400 transition group-open:rotate-180" />
              </summary>
              <p className="mt-2 text-[14px] leading-relaxed text-slate-600">{a}</p>
            </details>
          ))}
        </div>
      </section>

      {/* Closing call */}
      <section className="px-5 pb-16">
        <div className="relative mx-auto max-w-6xl overflow-hidden rounded-3xl bg-slate-950 px-6 py-12 text-center text-white sm:px-12">
          <div className="pointer-events-none absolute -left-20 -top-20 h-72 w-72 rounded-full bg-teal-500/25 blur-3xl" />
          <div className="relative">
            <h2 className="mx-auto max-w-2xl text-3xl font-semibold tracking-tight text-balance sm:text-4xl">{member ? "Pick your next role" : "Ready to fill your first role?"}</h2>
            <p className="mx-auto mt-3 max-w-xl text-slate-300">{member ? "Ask to partner on a role that fits your network." : "Register in two minutes with your email and CV. It is free, and you only take the roles you want."}</p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              {member ? <button onClick={goRoles} className={primary}>See open roles <ArrowRight className="h-4 w-4" /></button> : <button onClick={() => open()} className={primary}>Join the network <ArrowRight className="h-4 w-4" /></button>}
            </div>
          </div>
        </div>
      </section>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-6 text-[13px] text-slate-500">
          <p>© {new Date().getFullYear()} StaffAnchor Talent Solutions. Already a partner? <a className="text-teal-700 hover:underline" href="https://clients.staffanchor.com/login">Sign in to your portal</a></p>
          <p className="flex flex-wrap gap-x-5 gap-y-1">
            <a className="hover:text-slate-800" href="https://staffanchor.com">staffanchor.com</a>
            <a className="hover:text-slate-800" href="https://staffanchor.com/privacy">Privacy</a>
            <a className="hover:text-slate-800" href="https://staffanchor.com/terms">Terms</a>
            <a className="hover:text-slate-800" href="mailto:info@staffanchor.com">info@staffanchor.com</a>
          </p>
        </div>
      </footer>

      {joinOpen && !member && <JoinPanel state={state} onClose={() => setJoinOpen(false)} onDone={() => router.refresh()} />}
    </div>
  );
}

function RoleCard({ role, brief, member, applied, autoOpen, onNeedJoin, onApplied }: { role: PublicRole; brief: RoleBrief | null; member: boolean; applied: boolean; autoOpen: boolean; onNeedJoin: () => void; onApplied: () => void }) {
  const [form, setForm] = useState(false);
  const [briefOpen, setBriefOpen] = useState(false);
  const [cancelled, setCancelled] = useState(false);
  const [pitch, setPitch] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const showForm = (form || autoOpen) && !cancelled;

  const pay = payRange(role.budget_min, role.budget_max);
  const exp = experienceText(role.experience_min, role.experience_max);
  const place = role.cities?.length ? role.cities.join(", ") : null;
  const lpa = role.budget_max ?? role.budget_min;
  const full = role.spots_left === 0;

  async function apply() {
    setBusy(true);
    setError(null);
    const r = await post("/api/partner-public/apply", { mandateId: role.mandate_id, pitch });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setForm(false);
    onApplied();
  }

  return (
    <article className="flex flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:shadow-md">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-[18px] font-semibold leading-snug tracking-tight">{role.title}</h3>
          <p className="mt-0.5 flex items-center gap-1.5 text-[13px] text-slate-500"><EyeOff className="h-3.5 w-3.5" /> {role.company}</p>
        </div>
        {pay && <span className="shrink-0 rounded-full bg-slate-100 px-3 py-1 text-[13px] font-semibold text-slate-700">{pay}</span>}
      </div>
      <div className="mt-3 flex flex-wrap gap-2 text-[13px] text-slate-600">
        {place && <span className="inline-flex items-center gap-1 rounded-full bg-slate-50 px-2.5 py-1 ring-1 ring-slate-200"><MapPin className="h-3.5 w-3.5" />{place}</span>}
        {role.work_mode && <span className="rounded-full bg-slate-50 px-2.5 py-1 ring-1 ring-slate-200">{nice(role.work_mode)}</span>}
        {exp && <span className="rounded-full bg-slate-50 px-2.5 py-1 ring-1 ring-slate-200">{exp}</span>}
        {role.category && <span className="rounded-full bg-slate-50 px-2.5 py-1 ring-1 ring-slate-200">{nice(role.category)}</span>}
      </div>
      {role.overview && <p className="mt-3 line-clamp-3 text-[14px] leading-relaxed text-slate-600">{role.overview}</p>}
      {brief && (
        <button onClick={() => setBriefOpen(true)} className="mt-3 inline-flex items-center gap-1.5 self-start text-[14px] font-medium text-teal-700 hover:text-teal-600">
          <FileText className="h-4 w-4" /> See who to look for and the full JD
        </button>
      )}

      {/* Payout: shown only to a registered visitor. For everyone else the server sent nothing, so this is a picture of a lock. */}
      {member && role.commission_pct !== null && role.guarantee_days !== null ? (
        <div className="mt-4 rounded-xl bg-teal-50 p-4 ring-1 ring-teal-100">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-[12px] font-medium uppercase tracking-wide text-teal-700">Your commission</p>
              <p className="text-2xl font-semibold tracking-tight text-teal-900">{percentText(role.commission_pct)} <span className="text-[14px] font-normal text-teal-800/80">of annual CTC</span></p>
            </div>
            <div className="text-right text-[13px] text-teal-900/80">
              <p className="flex items-center justify-end gap-1"><Clock className="h-3.5 w-3.5" /> Paid after {role.guarantee_days}-day guarantee</p>
              {lpa ? <p className="mt-0.5 font-semibold text-teal-900">Up to {formatRupees(commissionFor(lpa, role.commission_pct))} per hire</p> : null}
            </div>
          </div>
          {lpa ? <p className="mt-2 text-[12px] text-teal-800/70">Example: a hire at ₹{lpa} LPA earns {formatRupees(commissionFor(lpa, role.commission_pct))}.</p> : null}
        </div>
      ) : (
        <button onClick={onNeedJoin} className="mt-4 flex w-full items-center gap-3 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 text-left transition hover:border-teal-400 hover:bg-teal-50/40">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white text-slate-500 ring-1 ring-slate-200"><Lock className="h-4 w-4" /></span>
          <span>
            <span className="block text-[14px] font-medium text-slate-800">Commission and payout terms</span>
            <span className="block text-[13px] text-slate-500">Register free to see what you earn on this role</span>
          </span>
        </button>
      )}

      <div className="mt-auto pt-4">
        <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-slate-500">
          {role.apply_deadline && <span className="inline-flex items-center gap-1"><CalendarClock className="h-3.5 w-3.5" /> Open until {new Date(role.apply_deadline).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</span>}
          {role.spots_left !== null && <span>{full ? "No spots left" : `${role.spots_left} candidate spots left`}</span>}
        </div>
        {applied ? (
          <p className="flex items-center gap-2 rounded-xl bg-emerald-50 px-4 py-2.5 text-[14px] font-medium text-emerald-800"><CheckCircle2 className="h-4 w-4" /> Request sent. We will email you after we review it.</p>
        ) : showForm ? (
          <div className="space-y-2">
            <label className="block text-[13px] font-medium text-slate-700">Why are you the right partner for this role?</label>
            <textarea value={pitch} onChange={(e) => setPitch(e.target.value)} rows={4} maxLength={2000} placeholder="The kind of candidates you can reach, roles you have closed like this one, your network in this space." className={input} />
            <p className="text-[12px] text-slate-400">{pitch.trim().length < 40 ? `${40 - pitch.trim().length} more characters` : "Looks good"}</p>
            {error && <p className="text-[13px] text-red-600">{error}</p>}
            <div className="flex gap-2">
              <button onClick={apply} disabled={busy || pitch.trim().length < 40} className={primary}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Send my request</button>
              <button onClick={() => { setForm(false); setCancelled(true); }} className="rounded-xl px-4 py-2.5 text-[14px] text-slate-500 hover:bg-slate-100">Cancel</button>
            </div>
          </div>
        ) : (
          <button onClick={() => { if (member) { setCancelled(false); setForm(true); } else onNeedJoin(); }} disabled={full} className={`${primary} w-full`}>
            {member ? "Become a partner for this role" : "Register to become a partner"} <ArrowRight className="h-4 w-4" />
          </button>
        )}
      </div>
      {briefOpen && brief && (
        <BriefWindow
          role={role} brief={brief} member={member} applied={applied}
          onClose={() => setBriefOpen(false)}
          onApply={() => { setBriefOpen(false); if (member) { setCancelled(false); setForm(true); } else onNeedJoin(); }}
        />
      )}
    </article>
  );
}

const list = (a?: string[]) => (a ?? []).filter(Boolean);

// The showcase window: the requirement in a form a recruiter can start sourcing from in a minute, then the complete JD.
function BriefWindow({ role, brief, member, applied, onClose, onApply }: { role: PublicRole; brief: RoleBrief; member: boolean; applied: boolean; onClose: () => void; onApply: () => void }) {
  const pay = payRange(role.budget_min, role.budget_max);
  const exp = experienceText(role.experience_min, role.experience_max);
  const place = role.cities?.length ? role.cities.join(", ") : null;
  const deal = brief.deal_size ? `${brief.deal_currency ? `${brief.deal_currency} ` : ""}${brief.deal_size}` : null;
  const team = [brief.team_handling && nice(brief.team_handling), brief.team_size].filter(Boolean).join(", ");
  const hours = [brief.working_days, brief.shift].filter(Boolean).join(", ");
  const facts: [string, string | null | undefined][] = [
    ["Level", brief.level ? nice(brief.level) : null],
    ["Experience", exp],
    ["Where", [place, brief.work_mode ? nice(brief.work_mode) : null].filter(Boolean).join(", ") || null],
    ["Candidate pay (fixed)", pay],
    ["Average deal size", deal],
    ["Sales cycle", brief.sales_cycle ? nice(brief.sales_cycle) : null],
    ["Sells to", list(brief.sells_to).map(nice).join(", ") || null],
    ["Company size", brief.company_size],
    ["Team", team || null],
    ["Reports to", brief.reports_to],
    ["Hours", hours || null],
    ["Languages", list(brief.languages).join(", ") || null],
    ["Openings", brief.headcount && brief.headcount > 1 ? String(brief.headcount) : null],
  ];
  const must = list(brief.must_haves);
  const nice2 = list(brief.good_to_haves);
  const prefer = list(brief.preferred_industries).map(nice);
  const first: [string, string | undefined][] = [["First 3 months", brief.first_3_months], ["First 6 months", brief.first_6_months], ["First year", brief.first_year]];
  const para = (t: string) => t.split(/\n+/).map((x) => x.trim()).filter(Boolean);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-0 sm:items-center sm:p-6" onClick={onClose}>
      <div className="flex max-h-[94vh] w-full max-w-3xl flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start gap-3 border-b border-slate-100 px-6 py-4">
          <div className="min-w-0">
            <p className="text-[12px] font-medium uppercase tracking-wide text-teal-700">Role brief{brief.urgent ? " · Hiring urgently" : ""}</p>
            <h3 className="text-[20px] font-semibold leading-snug tracking-tight">{role.title}</h3>
            <p className="mt-0.5 flex items-center gap-1.5 text-[13px] text-slate-500"><EyeOff className="h-3.5 w-3.5" /> {role.company}</p>
          </div>
          <button onClick={onClose} aria-label="Close" className="ml-auto rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"><X className="h-5 w-5" /></button>
        </div>

        <div className="min-h-0 space-y-6 overflow-y-auto px-6 py-5">
          <section>
            <h4 className="text-[13px] font-semibold uppercase tracking-wide text-slate-500">At a glance</h4>
            <dl className="mt-3 grid gap-x-6 gap-y-3 sm:grid-cols-2">
              {facts.filter(([, v]) => v).map(([k, v]) => (
                <div key={k} className="flex items-baseline justify-between gap-3 border-b border-slate-100 pb-2">
                  <dt className="text-[13px] text-slate-500">{k}</dt>
                  <dd className="text-right text-[14px] font-medium text-slate-900">{v}</dd>
                </div>
              ))}
            </dl>
          </section>

          {(must.length > 0 || nice2.length > 0 || prefer.length > 0 || brief.customer_profile || brief.selling_style) && (
            <section>
              <h4 className="text-[13px] font-semibold uppercase tracking-wide text-slate-500">Who to look for</h4>
              <div className="mt-3 grid gap-4 sm:grid-cols-2">
                {must.length > 0 && (
                  <div className="rounded-2xl bg-teal-50 p-4 ring-1 ring-teal-100">
                    <p className="text-[13px] font-semibold text-teal-900">Must have</p>
                    <ul className="mt-2 space-y-1.5 text-[14px] text-teal-950">{must.map((m, i) => <li key={i} className="flex gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-teal-600" />{m}</li>)}</ul>
                  </div>
                )}
                {nice2.length > 0 && (
                  <div className="rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-200">
                    <p className="text-[13px] font-semibold text-slate-800">Nice to have</p>
                    <ul className="mt-2 space-y-1.5 text-[14px] text-slate-700">{nice2.map((m, i) => <li key={i} className="flex gap-2"><span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-slate-400" />{m}</li>)}</ul>
                  </div>
                )}
              </div>
              {prefer.length > 0 && <p className="mt-3 text-[14px] text-slate-700"><span className="font-medium text-slate-900">Best sourced from: </span>{prefer.join(", ")}</p>}
              {brief.customer_profile && <p className="mt-2 text-[14px] text-slate-700"><span className="font-medium text-slate-900">Who they sell to: </span>{brief.customer_profile}</p>}
              {brief.selling_style && <p className="mt-2 text-[14px] text-slate-700"><span className="font-medium text-slate-900">Selling style: </span>{brief.selling_style}</p>}
            </section>
          )}

          {first.some(([, v]) => v) && (
            <section>
              <h4 className="text-[13px] font-semibold uppercase tracking-wide text-slate-500">What success looks like</h4>
              <div className="mt-3 grid gap-3 sm:grid-cols-3">
                {first.filter(([, v]) => v).map(([k, v]) => (
                  <div key={k} className="rounded-2xl border border-slate-200 p-3.5"><p className="text-[12px] font-semibold text-teal-700">{k}</p><p className="mt-1 text-[14px] leading-relaxed text-slate-700">{v}</p></div>
                ))}
              </div>
            </section>
          )}

          <section>
            <h4 className="text-[13px] font-semibold uppercase tracking-wide text-slate-500">Full job description</h4>
            <div className="mt-3 space-y-5 text-[14px] leading-relaxed text-slate-700">
              {([["About the role", brief.jd_overview], ["Responsibilities", brief.jd_responsibilities], ["Who we are looking for", brief.jd_profile], ["Pay and benefits", brief.jd_pay]] as [string, string | undefined][]).filter(([, v]) => v).map(([k, v]) => (
                <div key={k}>
                  <p className="text-[15px] font-semibold text-slate-900">{k}</p>
                  <div className="mt-1 space-y-2">{para(v as string).map((t, i) => <p key={i}>{t}</p>)}</div>
                </div>
              ))}
              {!brief.jd_overview && !brief.jd_responsibilities && !brief.jd_profile && <p className="text-slate-500">The complete JD for this role is being finalised.</p>}
            </div>
          </section>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-slate-50 px-6 py-4">
          <p className="max-w-sm text-[13px] text-slate-500">{member ? "Your commission and guarantee for this role are on the role card." : "Register free to see the commission and payout for this role."}</p>
          {applied ? <span className="text-[14px] font-medium text-emerald-700">Request sent</span> : <button onClick={onApply} className={primary}>{member ? "Become a partner for this role" : "Register to become a partner"} <ArrowRight className="h-4 w-4" /></button>}
        </div>
      </div>
    </div>
  );
}

// The registration window: details, then the emailed code, then the CV. Three small steps, nothing else.
function JoinPanel({ state, onClose, onDone }: { state: State; onClose: () => void; onDone: () => void }) {
  const [step, setStep] = useState<"details" | "code" | "cv">(state.stage === "verified" ? "cv" : "details");
  const [returning, setReturning] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState(state.stage === "verified" ? state.email : "");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [linkedin, setLinkedin] = useState("");
  const [city, setCity] = useState("");
  const [years, setYears] = useState("");
  const [focus, setFocus] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [signIn, setSignIn] = useState(false);

  async function sendCode(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const r = await post("/api/partner-public/start", { name, email, phone });
    setBusy(false);
    if (!r.ok) {
      setSignIn(r.signIn);
      return setError(r.error);
    }
    setStep("code");
  }
  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const r = await post("/api/partner-public/verify", { email, code });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setStep("cv");
    onDone(); // refreshes the page; if they had already finished registering, the window closes by itself
  }
  async function finish(e: React.FormEvent) {
    e.preventDefault();
    if (!file) return setError("Please attach your CV (PDF).");
    setBusy(true);
    setError(null);
    const fd = new FormData();
    fd.set("resume", file);
    fd.set("linkedinUrl", linkedin);
    fd.set("city", city);
    fd.set("years", years);
    fd.set("focus", focus);
    fd.set("consent", consent ? "true" : "false");
    const res = await fetch("/api/partner-public/complete", { method: "POST", body: fd });
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    setBusy(false);
    if (!res.ok || json.ok === false) return setError(json.error ?? "Something went wrong. Please try again.");
    onDone();
  }

  const stepNo = step === "details" ? 1 : step === "code" ? 2 : 3;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-0 backdrop-blur-sm sm:items-center sm:p-4" role="dialog" aria-modal="true">
      <div className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white p-6 shadow-2xl sm:rounded-3xl">
        <div className="flex items-start justify-between">
          <div>
            <p className="text-[12px] font-semibold uppercase tracking-wider text-teal-700">Step {stepNo} of 3</p>
            <h2 className="mt-0.5 text-xl font-semibold tracking-tight">{step === "details" ? (returning ? "Sign in" : "Join the network") : step === "code" ? "Check your email" : "Upload your CV"}</h2>
          </div>
          <button onClick={onClose} aria-label="Close" className="rounded-full p-1.5 text-slate-400 hover:bg-slate-100"><X className="h-5 w-5" /></button>
        </div>
        <div className="mt-3 flex gap-1.5">{[1, 2, 3].map((n) => <span key={n} className={`h-1 flex-1 rounded-full ${n <= stepNo ? "bg-teal-500" : "bg-slate-200"}`} />)}</div>

        {step === "details" && (
          <form onSubmit={sendCode} className="mt-5 space-y-3">
            <p className="text-[14px] text-slate-600">{returning ? "We will email you a code." : "Tell us who you are. We will email you a code to confirm your address."}</p>
            {!returning && <input value={name} onChange={(e) => setName(e.target.value)} required placeholder="Full name" autoComplete="name" className={input} />}
            <input value={email} onChange={(e) => setEmail(e.target.value)} required type="email" placeholder="Work or personal email" autoComplete="email" className={input} />
            {!returning && <input value={phone} onChange={(e) => setPhone(e.target.value)} required type="tel" placeholder="Phone / WhatsApp number" autoComplete="tel" className={input} />}
            {error && <p className="text-[13px] text-red-600">{error} {signIn && <a className="underline" href="https://clients.staffanchor.com/login">Sign in</a>}</p>}
            <button disabled={busy} className={`${primary} w-full`}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Email me a code</button>
            <button type="button" onClick={() => { setReturning(!returning); setError(null); }} className="block w-full text-center text-[13px] text-teal-700 hover:underline">
              {returning ? "New here? Join the network" : "Already registered? Sign in with an email code"}
            </button>
          </form>
        )}

        {step === "code" && (
          <form onSubmit={verify} className="mt-5 space-y-3">
            <p className="text-[14px] text-slate-600">We sent a 6-digit code to <strong>{email}</strong>. It works for 10 minutes.</p>
            <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" required placeholder="000000" className={`${input} text-center text-2xl tracking-[0.5em]`} />
            {error && <p className="text-[13px] text-red-600">{error}</p>}
            <button disabled={busy || code.length !== 6} className={`${primary} w-full`}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Confirm</button>
            <button type="button" onClick={() => { setStep("details"); setCode(""); setError(null); }} className="block w-full text-center text-[13px] text-slate-500 hover:underline">Use a different email or send again</button>
          </form>
        )}

        {step === "cv" && (
          <form onSubmit={finish} className="mt-5 space-y-3">
            <p className="flex items-center gap-1.5 text-[14px] text-emerald-700"><BadgeCheck className="h-4 w-4" /> Email confirmed. Last step: your CV and a few details.</p>
            <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-3 hover:border-teal-400">
              <FileUp className="h-5 w-5 text-slate-400" />
              <span className="min-w-0 text-[14px]"><span className="block truncate font-medium text-slate-800">{file ? file.name : "Choose your CV (PDF, up to 8 MB)"}</span><span className="text-[12px] text-slate-500">Required</span></span>
              <input type="file" accept="application/pdf,.pdf" className="sr-only" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </label>
            <input value={linkedin} onChange={(e) => setLinkedin(e.target.value)} required placeholder="LinkedIn profile link" className={input} />
            <div className="grid grid-cols-2 gap-3">
              <input value={city} onChange={(e) => setCity(e.target.value)} placeholder="City" className={input} />
              <input value={years} onChange={(e) => setYears(e.target.value.replace(/[^\d.]/g, ""))} inputMode="decimal" placeholder="Years recruiting" className={input} />
            </div>
            <input value={focus} onChange={(e) => setFocus(e.target.value)} placeholder="Roles you hire for, e.g. SaaS sales, CXO" className={input} />
            <label className="flex items-start gap-2 text-[13px] text-slate-600">
              <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-600" />
              <span>I agree that StaffAnchor may contact me about roles and keep these details to review my registration.</span>
            </label>
            {error && <p className="text-[13px] text-red-600">{error}</p>}
            <button disabled={busy} className={`${primary} w-full`}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Finish and unlock payouts</button>
          </form>
        )}
      </div>
    </div>
  );
}
