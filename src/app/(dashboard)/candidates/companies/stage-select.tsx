"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

const OPTIONS: [string, string][] = [
  ["", "Not sure"],
  ["seed", "Seed"],
  ["series_a", "Series A"],
  ["series_b_plus", "Series B+"],
  ["bootstrapped", "Bootstrapped"],
  ["established", "Established or listed"],
];

export default function StageSelect({ employerKey, name, stage }: { employerKey: string; name: string; stage: string | null }) {
  const router = useRouter();
  const [value, setValue] = useState(stage ?? "");
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");

  async function save(next: string) {
    const before = value;
    setValue(next);
    setState("saving");
    const { error } = await createClient().rpc("set_company_stage", { p_key: employerKey, p_name: name, p_stage: next });
    if (error) {
      setValue(before);
      setState("error");
      return;
    }
    setState("saved");
    router.refresh();
  }

  return (
    <span className="flex w-52 shrink-0 items-center gap-2">
      <select
        value={value}
        onChange={(e) => save(e.target.value)}
        disabled={state === "saving"}
        aria-label={`Funding stage of ${name}`}
        className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[13px] text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
      >
        {OPTIONS.map(([v, l]) => (
          <option key={v} value={v}>{l}</option>
        ))}
      </select>
      {state === "error" && <span className="text-xs text-red-600">Not saved</span>}
    </span>
  );
}
