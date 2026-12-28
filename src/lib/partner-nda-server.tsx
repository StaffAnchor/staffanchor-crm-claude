import crypto from "crypto";
import { NextResponse } from "next/server";
import { createClient as createServiceClient, type SupabaseClient } from "@supabase/supabase-js";
import { Document, Page, Text, View, Image, StyleSheet, renderToBuffer } from "@react-pdf/renderer";
import { renderNdaPreview } from "@/lib/partner-nda-pdf";

// Shared by the admin and partner NDA routes. The NDA files sit in a private bucket that only the server can read.
export function serviceClient(): SupabaseClient | null {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) return null;
  return createServiceClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, key);
}

export const sha256 = (bytes: Uint8Array) => crypto.createHash("sha256").update(bytes).digest("hex");

/** Streams an NDA PDF. The caller must already have checked that this person may read it. */
export async function ndaFileResponse(ndaId: string): Promise<NextResponse> {
  const admin = serviceClient();
  if (!admin) return NextResponse.json({ error: "Not available." }, { status: 500 });
  const { data: nda } = await admin.from("partner_ndas").select("file_path, title, generated").eq("id", ndaId).maybeSingle();
  if (!nda) return NextResponse.json({ error: "Not found." }, { status: 404 });
  if (nda.generated) {
    // The standard NDA is written by the system, so it is drawn on the spot rather than read from storage.
    return pdfResponse(await renderNdaPreview(), String(nda.title));
  }
  const { data: file, error } = await admin.storage.from("partner-ndas").download(nda.file_path);
  if (error || !file) return NextResponse.json({ error: "The file could not be opened." }, { status: 404 });
  return pdfResponse(Buffer.from(await file.arrayBuffer()), String(nda.title));
}

export function pdfResponse(bytes: Buffer, title: string, download = false): NextResponse {
  const safe = title.replace(/[^\w\- ]+/g, "").trim().slice(0, 60) || "NDA";
  return new NextResponse(new Uint8Array(bytes), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${safe}.pdf"`, "Cache-Control": "private, no-store" },
  });
}

/** The finished, signed NDA kept in storage. Falls back to the one-page signing record when there is no stored copy. */
export async function signedCopyResponse(sig: (Sig & { signed_file_path?: string | null }) | null, download: boolean): Promise<NextResponse> {
  if (!sig) return NextResponse.json({ error: "Not found." }, { status: 404 });
  if (sig.signed_file_path) {
    const admin = serviceClient();
    const { data: file } = admin ? await admin.storage.from("partner-ndas").download(sig.signed_file_path) : { data: null };
    if (file) return pdfResponse(Buffer.from(await file.arrayBuffer()), `${sig.title} signed`, download);
  }
  return certificateResponse(sig);
}

export type Sig = { title: string; kind: string; signer_name: string; signature: string; signed_at: string; ip: string | null; sha256: string; agency: string | null; place?: string | null; signed_on?: string | null; company?: string | null };
const s = StyleSheet.create({
  page: { padding: 48, fontSize: 11, fontFamily: "Helvetica", color: "#0f172a" },
  h1: { fontSize: 20, marginBottom: 4 },
  sub: { color: "#64748b", marginBottom: 24 },
  row: { flexDirection: "row", marginBottom: 8 },
  label: { width: 130, color: "#64748b" },
  value: { flex: 1 },
  sig: { marginTop: 18, height: 90, objectFit: "contain", alignSelf: "flex-start", borderBottom: "1 solid #94a3b8" },
  foot: { marginTop: 30, color: "#64748b", fontSize: 9, lineHeight: 1.5 },
});

/** A one-page record of who signed which NDA, when, and a fingerprint of the exact file they signed. */
export async function certificateResponse(sig: Sig): Promise<NextResponse> {
  const when = new Date(sig.signed_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "long", timeStyle: "short" });
  const pdf = await renderToBuffer(
    <Document title={`Signing record: ${sig.title}`}>
      <Page size="A4" style={s.page}>
        <Text style={s.h1}>Signing record</Text>
        <Text style={s.sub}>Issued by StaffAnchor Talent Solutions Private Limited</Text>
        <View style={s.row}><Text style={s.label}>Document</Text><Text style={s.value}>{sig.title}</Text></View>
        <View style={s.row}><Text style={s.label}>Signed by</Text><Text style={s.value}>{sig.signer_name}{sig.agency ? `, ${sig.agency}` : ""}</Text></View>
        <View style={s.row}><Text style={s.label}>Signed on</Text><Text style={s.value}>{when} (IST)</Text></View>
        {sig.place ? <View style={s.row}><Text style={s.label}>Place</Text><Text style={s.value}>{sig.place}</Text></View> : null}
        {sig.ip ? <View style={s.row}><Text style={s.label}>Network address</Text><Text style={s.value}>{sig.ip}</Text></View> : null}
        <View style={s.row}><Text style={s.label}>File fingerprint</Text><Text style={s.value}>{sig.sha256}</Text></View>
        {/* eslint-disable-next-line jsx-a11y/alt-text -- a react-pdf image, not an HTML img */}
        <Image src={sig.signature} style={s.sig} />
        <Text style={s.foot}>
          This record shows that the person named above typed their name, drew their signature and agreed to the document identified by the fingerprint above, on the date shown. The fingerprint (SHA-256) is calculated from the exact file that was shown to them. It is an electronic signature recorded by StaffAnchor. It is not a certified Aadhaar eSign.
        </Text>
      </Page>
    </Document>
  );
  return new NextResponse(new Uint8Array(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": 'inline; filename="signing-record.pdf"', "Cache-Control": "private, no-store" } });
}
