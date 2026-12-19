import { cookies } from "next/headers";
import type { SupabaseClient } from "@supabase/supabase-js";
import { VIEW_COOKIE } from "./view-as";

export type Viewer = { id: string; full_name: string | null; email: string; role: string; can_review: boolean | null; viewing: boolean };

// Who the screen should be drawn for. Normally the signed-in person; an admin may look as a recruiter or partner
// (read only, see view-as-bar). This only changes what is drawn: data is still read with the signed-in person's access.
export async function getViewer(supabase: SupabaseClient): Promise<Viewer | null> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const columns = "id, full_name, email, role, can_review";
  const { data: me } = await supabase.from("profiles").select(columns).eq("id", user.id).single();
  if (!me) return null;
  const as = (await cookies()).get(VIEW_COOKIE)?.value;
  if (as && me.role === "admin") {
    const { data: other } = await supabase.from("profiles").select(columns).eq("id", as).single();
    if (other && (other.role === "recruiter" || other.role === "partner")) return { ...(other as Omit<Viewer, "viewing">), viewing: true };
  }
  return { ...(me as Omit<Viewer, "viewing">), viewing: false };
}
