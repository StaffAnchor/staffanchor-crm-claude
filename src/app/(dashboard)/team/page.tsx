import { redirect } from "next/navigation";
import TeamSection from "./section";

// Staff accounts, roles and specialties. Recruitment partners moved to their own page.
export default async function TeamPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const sp = await searchParams;
  if (sp.view === "vendors") redirect("/partners");
  return <TeamSection />;
}
