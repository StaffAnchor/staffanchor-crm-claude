"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Plus, ChevronDown, Home, Briefcase, Building2, Users, BadgeCheck, MessageCircle, ListChecks, Handshake } from "lucide-react";
import SignOutButton from "./sign-out-button";
import ThemeToggle from "@/components/theme-toggle";
import NotificationBell from "./notification-bell";
import CallsFlaggedBell from "./calls-flagged-bell";
import CallerLookup from "./caller-lookup";
import WhatsAppNavBadge from "./whatsapp-nav-badge";
import AnchorLauncher from "@/components/anchor/anchor-launcher";

type NavLink = { href: string; label: string; enabled: boolean };

// `also` lists pages that belong to a group but have no tab of their own, so the right heading still lights up.
const NAV_GROUPS: { id: string; label: string; items: string[]; also?: string[] }[] = [
  // Each heading is its own place. Pages that belong to one but have no tab of their own (`also`) keep the right heading lit.
  { id: "home", label: "Home", items: ["/home"], also: ["/today", "/tasks"] },
  { id: "todo", label: "To do", items: ["/waiting-ok"], also: ["/agents"] },
  { id: "roles", label: "Roles", items: ["/mandates"], also: ["/interviews", "/hiring", "/sales", "/retention"] },
  { id: "clients", label: "Clients", items: ["/clients"], also: ["/client-acquisition", "/employer-inquiries"] },
  { id: "people", label: "People", items: ["/candidates"], also: ["/saas-practice", "/referrals", "/recommended"] },
  { id: "partners", label: "Partners", items: ["/partners"] },
  { id: "placements", label: "Placements", items: ["/placements"] },
  { id: "inbox", label: "Inbox", items: ["/whatsapp"] },
];

const GROUP_ICON: Record<string, React.ComponentType<{ className?: string; strokeWidth?: number }>> = {
  home: Home,
  todo: ListChecks,
  roles: Briefcase,
  clients: Building2,
  people: Users,
  partners: Handshake,
  placements: BadgeCheck,
  inbox: MessageCircle,
};

// Amber count: things waiting for the owner's decision (partner sign-ups and role requests).
function WaitingBadge({ n }: { n: number }) {
  return <span className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-amber-500 px-1 text-xs font-semibold tabular-nums text-white">{n}</span>;
}

// The left rail: the same six places, one per line with an icon, a big New button and the account at the bottom.
// Below the xl width it shrinks to icons only. Phones keep the top bar.
function SideRail({
  groups,
  activeId,
  fullName,
  email,
  role,
  initials,
  adminLinks,
  partnersWaiting,
}: {
  groups: { id: string; label: string; href: string }[];
  activeId: string | null;
  fullName: string | null;
  email: string;
  role: string;
  initials: string;
  adminLinks: { href: string; label: string }[];
  partnersWaiting: number;
}) {
  const [createOpen, setCreateOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const createRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    function down(e: MouseEvent) {
      if (createRef.current && !createRef.current.contains(e.target as Node)) setCreateOpen(false);
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    }
    document.addEventListener("mousedown", down);
    return () => document.removeEventListener("mousedown", down);
  }, []);
  const item = "flex w-fit items-center gap-4 rounded-full px-3.5 py-3 xl:pr-6 text-[19px] tracking-tight transition-colors";
  return (
    <aside className="fixed inset-y-0 left-0 z-40 hidden w-20 flex-col border-r border-slate-200/70 bg-[#f6f7f4] px-2 py-3 dark:border-slate-800 dark:bg-slate-950 md:flex xl:w-64 xl:px-4">
      <Link href="/home" aria-label="StaffAnchor home" className="mb-2 flex items-center rounded-full px-2.5 py-2">
        <Image src="/staffanchor-mark.png" alt="" width={36} height={36} priority className="h-9 w-9 rounded-lg object-contain xl:hidden" />
        <Image src="/Staffanchor_Logo.svg" alt="StaffAnchor" width={150} height={52} priority className="hidden h-9 w-auto object-contain xl:block" />
      </Link>
      <nav className="flex flex-1 flex-col gap-1 overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {groups.map((g) => {
          const on = g.id === activeId;
          const Icon = GROUP_ICON[g.id] ?? Home;
          return (
            <Link
              key={g.id}
              href={g.href}
              title={g.label}
              aria-current={on ? "page" : undefined}
              className={`${item} ${on ? "font-bold text-slate-900 dark:text-white" : "font-medium text-slate-700 hover:bg-slate-200/60 dark:text-slate-300 dark:hover:bg-slate-800/70"}`}
            >
              <span className="relative">
                <Icon className={`h-[26px] w-[26px] ${on ? "text-teal-700 dark:text-teal-300" : ""}`} strokeWidth={on ? 2.4 : 1.8} />
                {g.id === "inbox" && !on ? <span className="absolute -right-2 -top-2 xl:hidden"><WhatsAppNavBadge /></span> : null}
                {g.id === "partners" && partnersWaiting > 0 ? <span className="absolute -right-2 -top-2 xl:hidden"><WaitingBadge n={partnersWaiting} /></span> : null}
              </span>
              <span className="hidden xl:inline">
                {g.label}
                {g.id === "inbox" && !on ? <WhatsAppNavBadge /> : null}
                {g.id === "partners" && partnersWaiting > 0 ? <span className="ml-1.5"><WaitingBadge n={partnersWaiting} /></span> : null}
              </span>
            </Link>
          );
        })}
        <div className="relative mt-4" ref={createRef}>
          <button
            onClick={() => setCreateOpen((v) => !v)}
            aria-label="Create new"
            aria-haspopup="menu"
            aria-expanded={createOpen}
            className="ros-focusable flex h-12 w-12 items-center justify-center rounded-full bg-teal-600 text-[17px] font-bold text-white transition-colors hover:bg-teal-500 xl:w-full"
          >
            <Plus className="h-6 w-6 xl:hidden" strokeWidth={2.6} />
            <span className="hidden xl:inline">New</span>
          </button>
          {createOpen && (
            <div role="menu" className="ros-glass absolute left-0 top-full z-50 mt-2 w-48 animate-fade-in rounded-ros-lg border py-1 shadow-ros-xl">
              <Link href="/candidates/new" onClick={() => setCreateOpen(false)} className="block px-3 py-2 text-[15px] text-slate-700 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800/50">New candidate</Link>
              <Link href="/mandates#new-mandate" onClick={() => setCreateOpen(false)} className="block px-3 py-2 text-[15px] text-slate-700 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800/50">New mandate</Link>
            </div>
          )}
        </div>
      </nav>
      <div className="relative mt-2" ref={menuRef}>
        <button
          onClick={() => setMenuOpen((v) => !v)}
          aria-label="Account menu"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          className="ros-focusable flex w-full items-center gap-3 rounded-full p-2 text-left transition-colors hover:bg-slate-200/60 dark:hover:bg-slate-800/70"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-teal-400 to-teal-600 text-[14px] font-semibold text-white">{initials}</span>
          <span className="hidden min-w-0 xl:block">
            <span className="block truncate text-[15px] font-semibold text-slate-900 dark:text-slate-100">{fullName ?? email}</span>
            <span className="block text-[13px] capitalize text-slate-500 dark:text-slate-400">{role}</span>
          </span>
        </button>
        {menuOpen && (
          <div role="menu" className="ros-glass absolute bottom-full left-0 z-50 mb-2 w-60 animate-fade-in rounded-ros-lg border py-1.5 shadow-ros-xl">
            {adminLinks.length > 0 && (
              <div className="border-b border-slate-100 py-1 dark:border-slate-800">
                <p className="px-3 pb-1 pt-1.5 text-[13px] font-medium uppercase tracking-wide text-slate-400">Admin</p>
                {adminLinks.map((a) => (
                  <Link key={a.href} href={a.href} onClick={() => setMenuOpen(false)} className="block px-3 py-1.5 text-[15px] text-slate-700 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800/50">{a.label}</Link>
                ))}
              </div>
            )}
            <Link href="/settings" onClick={() => setMenuOpen(false)} className="block border-b border-slate-100 px-3 py-2 text-[15px] text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800/50">Outreach persona settings</Link>
            <div className="px-3 py-2"><SignOutButton /></div>
          </div>
        )}
      </div>
    </aside>
  );
}

// Redesigned per direct feedback (Aug 2026): the old header was dark navy
// with a search box, a live clock, and a date -- all of which ate up
// horizontal room that should've gone to nav tabs, and none of which
// earned their keep (the search box only ever did one thing -- jump to
// /candidates?q= on Enter -- which the Candidates page's own search does
// just as well; the clock/date were pure decoration). Both are gone.
// Light, white-background chrome with teal as the single accent color
// (active tab, create button) replaces the previous all-dark treatment,
// still with a full dark-mode variant since ThemeToggle stays.
export default function TopNav({
  navLinks,
  adminLinks = [],
  partnersWaiting = 0,
  fullName,
  email,
  role,
  initials,
  banner,
}: {
  navLinks: NavLink[];
  /** Admin-only tools, kept out of the main bar and shown in the account menu. */
  adminLinks?: { href: string; label: string }[];
  /** Admin only: partner sign-ups and role requests waiting for a decision. */
  partnersWaiting?: number;
  fullName: string | null;
  email: string;
  role: string;
  initials: string;
  banner?: React.ReactNode;
}) {
  const pathname = usePathname();
  // Five places, not ten: related pages live together under one heading, and the pages inside show as a quiet row below.
  const present = new Map(navLinks.filter((l) => l.enabled).map((l) => [l.href, l]));
  const groups = NAV_GROUPS.map((g) => {
    const items = g.items.map((h) => present.get(h)).filter((x): x is NavLink => !!x);
    return { id: g.id, label: g.label, items, href: items[0]?.href ?? "/home", also: g.also ?? [] };
  }).filter((g) => g.items.length > 0);
  const activeGroup = groups.find((g) => [...g.items.map((i) => i.href), ...g.also].some((h) => pathname.startsWith(h))) ?? null;
  const [menuOpen, setMenuOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const createRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  // Click-outside-to-close instead of onBlur+setTimeout: the old blur-based
  // close raced against the Link's own click/navigation (a mousedown that
  // shifts focus fires blur *before* the click event completes), so a
  // dropdown item could silently fail to navigate on some devices/browsers
  // -- this is what was blocking "New candidate"/"New mandate" for at least
  // one recruiter even though nothing in the app is actually role-gated.
  useEffect(() => {
    function handlePointerDown(e: MouseEvent) {
      if (createRef.current && !createRef.current.contains(e.target as Node)) setCreateOpen(false);
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    }
    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, []);

  const subTabs =
    activeGroup && activeGroup.items.length > 1
      ? activeGroup.items.map((i) => {
          const on = pathname.startsWith(i.href);
          return (
            <Link
              key={i.href}
              href={i.href}
              className={`px-3 py-1 rounded-full whitespace-nowrap shrink-0 transition-colors ${on ? "bg-teal-50 text-teal-800 ring-1 ring-teal-200 dark:bg-teal-950/40 dark:text-teal-200 dark:ring-teal-800" : "text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"}`}
            >
              {i.label}
            </Link>
          );
        })
      : null;

  return (
    <>
    <SideRail groups={groups} activeId={activeGroup?.id ?? null} fullName={fullName} email={email} role={role} initials={initials} adminLinks={adminLinks} partnersWaiting={partnersWaiting} />
    <header className="ros-glass border-b sticky top-0 z-30 md:pl-20 xl:pl-64">
      <div className="max-w-[1500px] mx-auto px-3 sm:px-5 py-2 md:py-0 md:h-14 flex flex-wrap md:flex-nowrap items-center gap-x-3 gap-y-1.5 md:gap-4">
        <Link href="/home" className="flex items-center shrink-0 md:hidden">
          <Image
            src="/Staffanchor_Logo.svg"
            alt="StaffAnchor"
            width={150}
            height={52}
            priority
            className="h-8 md:h-9 w-auto object-contain"
          />
        </Link>

        <nav className="order-3 basis-full md:hidden flex items-center gap-1 text-[14px] min-w-0 shrink overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden -mx-1 px-1">
          {groups.map((g) => {
            const active = g.id === activeGroup?.id;
            return (
              <Link
                key={g.id}
                href={g.href}
                className={`px-3.5 md:px-4 py-1.5 md:py-2 rounded-full whitespace-nowrap shrink-0 font-medium tracking-tight transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                  active
                    ? "bg-teal-600 text-white shadow-ros-sm"
                    : "text-slate-600 dark:text-slate-400 hover:bg-teal-50/80 dark:hover:bg-slate-800/80 hover:text-teal-700 dark:hover:text-white"
                }`}
              >
                {g.label}
                {g.id === "inbox" && !active ? <WhatsAppNavBadge /> : null}
              </Link>
            );
          })}
        </nav>

        {subTabs && <div className="hidden md:flex min-w-0 items-center gap-1 overflow-x-auto text-[15px] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">{subTabs}</div>}
        <div className="flex-1 min-w-2 order-1 md:order-none" />

        <div className="order-2 md:order-none flex items-center gap-1.5 md:gap-2 shrink-0">
          {["admin", "recruiter", "partner"].includes(role) && <AnchorLauncher firstName={(fullName ?? email).split(" ")[0] || "You"} isAdmin={role === "admin"} />}
          {["admin", "recruiter", "partner", "freelancer"].includes(role) && <CallerLookup />}
          <div className="relative md:hidden" ref={createRef}>
            <button
              onClick={() => setCreateOpen((v) => !v)}
              className="ros-focusable flex items-center gap-1 bg-teal-600 hover:bg-teal-500 transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] text-white text-[14px] font-medium rounded-lg pl-2.5 pr-2 py-1.5"
              aria-label="Create new"
              aria-haspopup="menu"
              aria-expanded={createOpen}
            >
              <Plus className="w-3.5 h-3.5" strokeWidth={2.5} />
              <ChevronDown className="w-3 h-3 opacity-70" />
            </button>
            {createOpen && (
              <div
                role="menu"
                className="ros-glass absolute right-0 mt-1.5 w-44 rounded-ros-lg shadow-ros-xl border py-1 animate-fade-in"
              >
                <Link
                  href="/candidates/new"
                  onClick={() => setCreateOpen(false)}
                  className="block px-3 py-2 text-[14px] text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50"
                >
                  New candidate
                </Link>
                <Link
                  href="/mandates#new-mandate"
                  onClick={() => setCreateOpen(false)}
                  className="block px-3 py-2 text-[14px] text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50"
                >
                  New mandate
                </Link>
              </div>
            )}
          </div>

          <div className="hidden sm:block"><ThemeToggle /></div>

          <CallsFlaggedBell />

          <NotificationBell />

          <div className="relative md:hidden" ref={menuRef}>
            <button
              onClick={() => setMenuOpen((v) => !v)}
              className="ros-focusable flex items-center gap-2"
              aria-label="Account menu"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
            >
              <div className="w-7 h-7 rounded-full bg-gradient-to-br from-teal-400 to-teal-600 flex items-center justify-center text-xs font-semibold text-white">
                {initials}
              </div>
            </button>
            {menuOpen && (
              <div
                role="menu"
                className="ros-glass absolute right-0 mt-2 w-56 rounded-ros-lg shadow-ros-xl border py-1.5 animate-fade-in z-40"
              >
                <div className="px-3 py-2 border-b border-slate-100 dark:border-slate-800">
                  <p className="text-[14px] font-medium text-slate-900 dark:text-slate-100">{fullName ?? email}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 capitalize">{role}</p>
                </div>
                {/* Lets a rep set their own outreach voice/bio (task: "per-user
                    AI outreach persona") instead of every Sales AI draft
                    claiming to be the founder regardless of who sends it. */}
                {adminLinks.length > 0 && (
                  <div className="border-b border-slate-100 py-1 dark:border-slate-800">
                    <p className="px-3 pb-1 pt-1.5 text-xs font-medium uppercase tracking-wide text-slate-400">Admin</p>
                    {adminLinks.map((a) => (
                      <Link
                        key={a.href}
                        href={a.href}
                        onClick={() => setMenuOpen(false)}
                        className="block px-3 py-1.5 text-[14px] text-slate-700 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800/50"
                      >
                        {a.label}
                      </Link>
                    ))}
                  </div>
                )}
                <Link
                  href="/settings"
                  className="block px-3 py-2 text-[14px] text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50 border-b border-slate-100 dark:border-slate-800"
                  onClick={() => setMenuOpen(false)}
                >
                  Outreach persona settings
                </Link>
                <div className="flex items-center justify-between border-b border-slate-100 px-3 py-2 text-[14px] text-slate-700 dark:border-slate-800 dark:text-slate-300 sm:hidden">
                  Dark mode <ThemeToggle />
                </div>
                <div className="px-3 py-2">
                  <SignOutButton />
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
      {subTabs && (
        <div className="md:hidden max-w-[1500px] mx-auto px-3 sm:px-5 pb-2 flex items-center gap-1 text-[14px] overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {subTabs}
        </div>
      )}
      {banner}
    </header>
    </>
  );
}
