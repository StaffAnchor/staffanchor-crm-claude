import TurnBar from "./turn-bar";
import ViewAsBar from "@/components/view-as-bar";
import { getViewer } from "@/lib/viewer";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import TopNav from "./topnav";
import CopilotPalette from "@/components/copilot-palette";
import CallSheet from "@/components/call-sheet";
import WarmUp from "@/components/warm-up";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  const profile = await getViewer(supabase);
  // An admin's switch to look at the screen as a recruiter or partner does.
  const { data: own } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  const { data: team } = own?.role === "admin" ? await supabase.from("profiles").select("id, full_name, email").in("role", ["recruiter", "partner"]).order("created_at") : { data: null };
  const short = (p: { full_name: string | null; email: string }) => p.full_name?.split(" ")[0] || p.email.split("@")[0];

  const initials = (profile?.full_name ?? profile?.email ?? "?")
    .split(" ")
    .map((p: string) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const navLinks = [
    // Renamed from "Priority Actions" -- that's now just one of the three
    // boxes on this page (Mandate Tasks/Build Pipeline/Profile Completion),
    // so the tab needed a name covering all three, not just the first.
    { href: "/home", label: "Home", enabled: true },
    { href: "/waiting-ok", label: "To do", enabled: true },
    { href: "/candidates", label: "Candidates", enabled: true },
    // Recruitment partners: sign-ups, agreements and what they send. The owner only.
    { href: "/partners", label: "Partners", enabled: profile?.role === "admin" },
    // Candidates colleagues have recommended to you for a role: your own space, see (dashboard)/recommended.
    { href: "/mandates", label: "Mandates", enabled: true },
    { href: "/clients", label: "Clients", enabled: true },
    // Sales + Employer Inquiries consolidated under one section (Sep
    // 2026) -- see (dashboard)/client-acquisition/layout.tsx.
    { href: "/client-acquisition", label: "Prospects", enabled: true },
    // Referrals folded into the Candidates page as a tab (Sep 2026) -- see
    // (dashboard)/candidates/candidates-sub-nav.tsx.
    // Source-of-truth placement tracker (DOJ + join confirmation + billing
    // + the 30/90/180-day retention check-ins those placements drive) --
    // visible to every recruiter, unlike the rest of Analytics, since
    // confirming a joining date is a working task, not a reporting view.
    // Retention used to be its own nav item/page; folded in here (Sep
    // 2026) since check-ins are keyed off the exact same placed link this
    // page already tracks, and a candidate falling out of "placed" (e.g.
    // pulled_back after turning out not to have joined) needs its
    // check-ins to disappear from the same place its DOJ/confirmation
    // live, not a separate page that never got told.
    { href: "/placements", label: "Placements", enabled: true },
    { href: "/whatsapp", label: "Inbox", enabled: true },
    // Practice Pool folded into the Candidates page as a tab (Sep 2026) --
    // see (dashboard)/candidates/candidates-sub-nav.tsx. Still lives at its
    // own /practice-pool URL, just no longer a separate top-nav item.
    // Decluttering pass (Sep 2026): Reports, Billing, and FY Targets were
    // three separate nav items showing firm-wide decision-making data with
    // no working use for a recruiter's daily tasks. Folded into a single
    // admin-only "Analytics" tab (see (dashboard)/analytics/) -- Reports
    // used to be visible to every recruiter (including per-person
    // productivity numbers and company revenue), which is exactly the kind
    // of thing that belongs behind the same admin-only gate as Billing/
    // Targets, not the general nav. Team/Vendors stay separate -- those are
    // admin CRUD tools (managing people/vendor accounts), not metrics.
    // Analytics stays in the bar for the owner; the admin tools (Team, Vendors, Sales Circle, Marketing) moved
    // into the account menu so the bar shows what is used every day.
    // The CRM assistant: ask anything, and approve what it proposes. Admins only.
  ];
  let partnersWaiting = 0;
  if (profile?.role === "admin") {
    const [a, b, c, d, e, f] = await Promise.all([
      supabase.from("vendor_applications").select("id", { count: "exact", head: true }).eq("status", "applied"),
      supabase.from("partner_role_applications").select("id", { count: "exact", head: true }).eq("status", "applied"),
      supabase.from("partner_role_interests").select("id", { count: "exact", head: true }).eq("status", "interested"),
      supabase.from("partner_submissions").select("id", { count: "exact", head: true }).eq("outcome", "needs_review"),
      supabase.rpc("admin_payout_overview"),
      supabase.rpc("admin_commission_attention"),
    ]);
    const payoutWaiting = ((e.data ?? []) as { status: string; change_pending: boolean }[]).filter((p) => p.status === "submitted" || p.change_pending).length;
    partnersWaiting = (a.count ?? 0) + (b.count ?? 0) + (c.count ?? 0) + (d.count ?? 0) + payoutWaiting + (typeof f.data === "number" ? f.data : 0);
  }
  const adminLinks =
    profile?.role === "admin"
      ? [
          { href: "/analytics", label: "Analytics" },
          { href: "/team", label: "Team" },
          { href: "/sales-circle", label: "Sales Circle" },
          { href: "/marketing", label: "Marketing" },
        ]
      : [];

  return (
    <div className="ros-canvas min-h-screen transition-colors duration-200">
      {/* Accessibility: lets keyboard-only users jump past the nav straight
          to the page content instead of tabbing through every nav link
          and toolbar button first. Visually hidden until focused. */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:bg-teal-600 focus:text-white focus:px-3 focus:py-2 focus:rounded-md focus:text-[14px] focus:font-medium"
      >
        Skip to main content
      </a>
      <ViewAsBar people={(team ?? []).map((p) => ({ id: p.id, name: short(p) }))} current={profile?.viewing ? { id: profile.id, name: short(profile) } : null} />
      <TopNav
        navLinks={navLinks}
        adminLinks={adminLinks}
        partnersWaiting={partnersWaiting}
        fullName={profile?.full_name ?? null}
        email={profile?.email ?? user.email ?? ""}
        role={profile?.role ?? "recruiter"}
        initials={initials}
        banner={profile && ["admin", "recruiter", "partner"].includes(profile.role) ? <TurnBar viewerId={profile.id} isAdmin={profile.role === "admin"} isReviewer={profile.role === "admin" || !!profile.can_review} /> : null}
      />
      <CopilotPalette role={profile?.role ?? "recruiter"} />
      <main id="main-content" className="md:pl-20 xl:pl-64">{children}</main>
      <WarmUp />
      <CallSheet />
    </div>
  );
}
