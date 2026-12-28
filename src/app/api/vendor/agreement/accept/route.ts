import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { friendlyVendorError } from "@/lib/friendly-error";
import { serviceClient, sha256 } from "@/lib/partner-nda-server";
import { renderAgreementSigned } from "@/lib/partner-agreement-pdf";

type Body = { id?: string; name?: string; company?: string; address?: string; designation?: string; place?: string; signedOn?: string; signature?: string; source?: string };

// A partner signs the agreement: details come filled in, they confirm and sign. The finished PDF with both signatures is made and
// stored here. The network address is added by the server, which the partner cannot type in.
export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const b = (await req.json().catch(() => ({}))) as Body;
  if (typeof b.id !== "string") return NextResponse.json({ error: "Missing agreement" }, { status: 400 });
  const signature = b.signature ?? "";
  if (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(signature) || signature.length > 400000) return NextResponse.json({ error: "Draw or upload your signature." }, { status: 400 });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(b.signedOn ?? "")) return NextResponse.json({ error: "Enter the date." }, { status: 400 });
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || null;

  const { data: me } = await supabase.from("profiles").select("vendor_agency_id").eq("id", user.id).single();
  const { data: ag } = await supabase.from("partner_agreements").select("title, body, version, status").eq("id", b.id).maybeSingle();
  if (!ag || !me?.vendor_agency_id) return NextResponse.json({ error: "Agreement not found." }, { status: 404 });
  if (ag.status !== "sent") return NextResponse.json({ error: "This agreement is no longer waiting for acceptance." }, { status: 409 });

  const admin = serviceClient();
  let path: string | null = null;
  let hash: string | null = null;
  if (admin) {
    const pdf = await renderAgreementSigned(ag, {
      name: (b.name ?? "").trim(), company: (b.company ?? "").trim(), address: (b.address ?? "").trim(), designation: (b.designation ?? "").trim() || undefined,
      place: (b.place ?? "").trim(), signedOn: b.signedOn!, signature,
    });
    path = `agreements/${me.vendor_agency_id}/${b.id}.pdf`;
    hash = sha256(new Uint8Array(pdf));
    const { error: upErr } = await admin.storage.from("partner-ndas").upload(path, new Uint8Array(pdf), { contentType: "application/pdf", upsert: false });
    if (upErr) return NextResponse.json({ error: "The signed copy could not be saved. Please try again." }, { status: 500 });
  }
  const { error } = await supabase.rpc("partner_sign_agreement", {
    p_id: b.id, p_name: b.name ?? "", p_signature: signature, p_ip: ip, p_place: b.place ?? "", p_signed_on: b.signedOn, p_company: b.company ?? "",
    p_address: b.address ?? "", p_designation: b.designation ?? "", p_source: b.source ?? "", p_file_path: path, p_file_sha: hash,
  });
  if (error) {
    if (admin && path) await admin.storage.from("partner-ndas").remove([path]);
    return NextResponse.json({ error: friendlyVendorError(error.message, "agreement-sign") }, { status: 400 });
  }
  return NextResponse.json({ ok: true });
}
