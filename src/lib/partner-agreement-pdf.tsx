import path from "path";
import { Document, Page, Text, View, Image, StyleSheet, renderToBuffer } from "@react-pdf/renderer";
import { STAFFANCHOR } from "@/lib/invoice-pdf";
import { COMPANY_SIGNATORY } from "@/lib/partner-nda-text";
import type { NdaPartner } from "@/lib/partner-nda-pdf";

const STAMP = path.join(process.cwd(), "public", "invoice-stamp-signature.png");
const LOGO = path.join(process.cwd(), "public", "staffanchor-logo-pdf.png");

const s = StyleSheet.create({
  page: { paddingTop: 48, paddingBottom: 56, paddingHorizontal: 54, fontSize: 10.5, fontFamily: "Helvetica", color: "#0f172a", lineHeight: 1.5 },
  logo: { height: 26, objectFit: "contain", alignSelf: "flex-start", marginBottom: 14 },
  title: { fontSize: 15, fontFamily: "Helvetica-Bold", textAlign: "center", marginBottom: 10 },
  p: { marginBottom: 7, textAlign: "justify" },
  bold: { fontFamily: "Helvetica-Bold" },
  h: { fontFamily: "Helvetica-Bold", marginTop: 8, marginBottom: 3 },
  sigRow: { flexDirection: "row", gap: 24, marginTop: 18 },
  sigCol: { flex: 1, borderTop: "1 solid #94a3b8", paddingTop: 8 },
  sigImg: { height: 70, objectFit: "contain", alignSelf: "flex-start", marginVertical: 4 },
  foot: { position: "absolute", bottom: 26, left: 54, right: 54, fontSize: 8, color: "#94a3b8", textAlign: "center" },
});

const longDate = (iso: string) => new Date(iso + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

// The agreement is stored as plain text: a short opening paragraph, then numbered headings each followed by paragraphs.
function AgreementDocument({ title, body, version, partner }: { title: string; body: string; version: string; partner: NdaPartner }) {
  const blocks = body.split(/\n{2,}/).map((b) => b.trim()).filter(Boolean);
  return (
    <Document title={title} author={STAFFANCHOR.name}>
      <Page size="A4" style={s.page}>
        {/* eslint-disable-next-line jsx-a11y/alt-text -- react-pdf image */}
        <Image src={LOGO} style={s.logo} />
        <Text style={s.title}>{title.toUpperCase()}</Text>
        <Text style={s.p}>
          Made on <Text style={s.bold}>{longDate(partner.signedOn)}</Text> at <Text style={s.bold}>{partner.place}</Text> between <Text style={s.bold}>{STAFFANCHOR.name}</Text>, {STAFFANCHOR.address} (“StaffAnchor”), and{" "}
          <Text style={s.bold}>{partner.company}{partner.name && partner.name !== partner.company ? ` (represented by ${partner.name})` : ""}</Text>{partner.address ? `, of ${partner.address}` : ""} (the “Partner”).
        </Text>
        {blocks.map((b, i) => (/^\d+\.\s/.test(b) && !b.includes("\n") && b.length < 90
          ? <Text key={i} style={s.h}>{b}</Text>
          : <Text key={i} style={s.p}>{b}</Text>))}
        <View style={s.sigRow} wrap={false}>
          <View style={s.sigCol}>
            <Text style={s.bold}>For {STAFFANCHOR.name}</Text>
            {/* eslint-disable-next-line jsx-a11y/alt-text -- react-pdf image */}
            <Image src={STAMP} style={s.sigImg} />
            <Text>Name: {COMPANY_SIGNATORY.name}</Text>
            <Text>Designation: {COMPANY_SIGNATORY.designation}</Text>
            <Text>Place: {COMPANY_SIGNATORY.place}</Text>
            <Text>Date: {longDate(partner.signedOn)}</Text>
          </View>
          <View style={s.sigCol}>
            <Text style={s.bold}>For the Partner: {partner.company}</Text>
            {/* eslint-disable-next-line jsx-a11y/alt-text -- react-pdf image */}
            <Image src={partner.signature} style={s.sigImg} />
            <Text>Name: {partner.name}</Text>
            <Text>Designation: {partner.designation || "—"}</Text>
            <Text>Place: {partner.place}</Text>
            <Text>Date: {longDate(partner.signedOn)}</Text>
          </View>
        </View>
        <Text style={s.foot} fixed render={({ pageNumber, totalPages }) => `${title} · version ${version} · Signed copy · Page ${pageNumber} of ${totalPages}`} />
      </Page>
    </Document>
  );
}

/** The finished agreement, with both signatures, from the exact wording that was sent. */
export async function renderAgreementSigned(a: { title: string; body: string; version: string }, partner: NdaPartner): Promise<Buffer> {
  return renderToBuffer(<AgreementDocument title={a.title} body={a.body} version={a.version} partner={partner} />);
}
