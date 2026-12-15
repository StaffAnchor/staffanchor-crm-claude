import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import BulkUploadView from "../../../candidates/bulk-upload/bulk-upload-view";

// Bulk CV upload from inside one role: same reader and review step as the
// Candidates page, but every CV goes straight into this role.
export default async function MandateUploadPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: mandate } = await supabase
    .from("mandates")
    .select("id, role_title, client_name, category")
    .eq("id", id)
    .single();
  if (!mandate) notFound();

  return (
    <div className="max-w-4xl">
      <Link href={`/mandates/${id}`} className="text-xs text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100">
        ← Back to {mandate.role_title}
      </Link>
      <div className="mb-4 mt-2">
        <h1 className="text-[20px] font-semibold tracking-tight text-slate-900 dark:text-slate-100">Upload CVs to this role</h1>
        <p className="mt-0.5 text-[13px] text-slate-500 dark:text-slate-400">
          Drop in resumes from a job portal or LinkedIn. We read the basics for you to check, then everyone goes into the pipeline of {mandate.role_title}. People already in the CRM are added to the role without a second profile.
        </p>
      </div>
      <BulkUploadView
        mandates={[]}
        fixedMandate={{ id: mandate.id, role_title: mandate.role_title, client_name: mandate.client_name }}
        defaultProfileType={mandate.category ?? undefined}
      />
    </div>
  );
}
