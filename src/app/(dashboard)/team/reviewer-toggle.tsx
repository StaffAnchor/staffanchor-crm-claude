"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

// Reviewers can be asked for an OK before a person is shared with a client, and share without one themselves.
export default function ReviewerToggle({ userId, role, initialChecked }: { userId: string; role: string; initialChecked: boolean }) {
  const router = useRouter();
  const [checked, setChecked] = useState(initialChecked);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (role === "admin") return <p className="mb-1 text-xs text-slate-600 dark:text-slate-400">Reviewer (admin)</p>;
  if (role !== "recruiter" && role !== "partner") return null;

  async function toggle() {
    const next = !checked;
    setSaving(true);
    setError(null);
    const { error: err } = await createClient().rpc("admin_set_reviewer", { p_user: userId, p_on: next });
    setSaving(false);
    if (err) return setError(err.message);
    setChecked(next);
    router.refresh();
  }

  return (
    <label className="mb-1 flex cursor-pointer items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400">
      <input type="checkbox" checked={checked} disabled={saving} onChange={toggle} className="rounded" />
      Reviewer
      {error && <span className="text-rose-600">{error}</span>}
    </label>
  );
}
