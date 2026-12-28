import path from "path";
import { Document, Page, Text, View, Image, StyleSheet, renderToBuffer } from "@react-pdf/renderer";
import { STAFFANCHOR } from "@/lib/invoice-pdf";
import { CLAUSES, COMPANY_SIGNATORY, NDA_TITLE, RECITALS } from "@/lib/partner-nda-text";

const STAMP = path.join(process.cwd(), "public", "invoice-stamp-signature.png");
const LOGO = path.join(process.cwd(), "public", "staffanchor-logo-pdf.png");

export type NdaPartner = { name: string; company: string; address: string; designation?: string; place: string; signedOn: string; signature: string };

const s = StyleSheet.create({
  page: { paddingTop: 48, paddingBottom: 56, paddingHorizontal: 54, fontSize: 10.5, fontFamily: "Helvetica", color: "#0f172a", lineHeight: 1.5 },
  logo: { height: 26, objectFit: "contain", alignSelf: "flex-start", marginBottom: 14 },
  title: { fontSize: 15, fontFamily: "Helvetica-Bold", textAlign: "center", marginBottom: 10 },
  p: { marginBottom: 7, textAlign: "justify" },
  bold: { fontFamily: "Helvetica-Bold" },
  h: { fontFamily: "Helvetica-Bold", marginTop: 6, marginBottom: 3 },
  clause: { flexDirection: "row", marginBottom: 6 },
  num: { width: 22, fontFamily: "Helvetica-Bold" },
  body: { flex: 1, textAlign: "justify" },
  sigRow: { flexDirection: "row", gap: 24, marginTop: 18 },
  sigCol: { flex: 1, borderTop: "1 solid #94a3b8", paddingTop: 8 },
  sigImg: { height: 70, objectFit: "contain", alignSelf: "flex-start", marginVertical: 4 },
  blank: { height: 70, marginVertical: 4, borderBottom: "1 dotted #94a3b8" },
  small: { fontSize: 9, color: "#475569" },
  foot: { position: "absolute", bottom: 26, left: 54, right: 54, fontSize: 8, color: "#94a3b8", textAlign: "center" },
});

const longDate = (iso: string) => new Date(iso + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

function NdaDocument({ partner }: { partner: NdaPartner | null }) {
  const filled = !!partner;
  const who = partner ? `${partner.company}${partner.name && partner.name !== partner.company ? ` (represented by ${partner.name})` : ""}` : "[Partner name, filled in when signing]";
  return (
    <Document title={NDA_TITLE} author={STAFFANCHOR.name}>
      <Page size="A4" style={s.page}>
        {/* eslint-disable-next-line jsx-a11y/alt-text -- react-pdf image */}
        <Image src={LOGO} style={s.logo} />
        <Text style={s.title}>{NDA_TITLE.toUpperCase()}</Text>
        <Text style={s.p}>
          This Non-Disclosure Agreement (the “Agreement”) is made on <Text style={s.bold}>{partner ? longDate(partner.signedOn) : "[date of signing]"}</Text> at <Text style={s.bold}>{partner ? partner.place : "[place of signing]"}</Text>
        </Text>
        <Text style={s.p}>
          <Text style={s.bold}>BETWEEN</Text> {STAFFANCHOR.name}, a company incorporated in India, having its office at {STAFFANCHOR.address} (the “COMPANY”, which expression includes its successors and assigns),
        </Text>
        <Text style={s.p}>
          <Text style={s.bold}>AND</Text> <Text style={s.bold}>{who}</Text>{partner ? `, of ${partner.address || "the address given when signing"}` : ""} (the “PARTNER”, which expression includes its successors and permitted assigns).
        </Text>
        <Text style={s.p}>Each is a “Party” and together they are the “Parties”.</Text>
        <Text style={s.h}>WHEREAS</Text>
        {RECITALS.map((r, i) => (
          <View key={i} style={s.clause}><Text style={s.num}>{String.fromCharCode(65 + i)}.</Text><Text style={s.body}>{r}</Text></View>
        ))}
        <Text style={s.p}>NOW, THEREFORE, in consideration of the mutual promises below, the Parties agree as follows:</Text>
        {CLAUSES.map((c, i) => (
          <View key={i} style={s.clause} wrap={false}><Text style={s.num}>{i + 1}.</Text><Text style={s.body}><Text style={s.bold}>{c.title}. </Text>{c.text}</Text></View>
        ))}

        <View style={s.sigRow} wrap={false}>
          <View style={s.sigCol}>
            <Text style={s.bold}>For {STAFFANCHOR.name}</Text>
            {/* eslint-disable-next-line jsx-a11y/alt-text -- react-pdf image */}
            <Image src={STAMP} style={s.sigImg} />
            <Text>Name: {COMPANY_SIGNATORY.name}</Text>
            <Text>Designation: {COMPANY_SIGNATORY.designation}</Text>
            <Text>Place: {COMPANY_SIGNATORY.place}</Text>
            <Text>Date: {partner ? longDate(partner.signedOn) : "[date of signing]"}</Text>
          </View>
          <View style={s.sigCol}>
            <Text style={s.bold}>For the Partner{partner ? `: ${partner.company}` : ""}</Text>
            {/* eslint-disable-next-line jsx-a11y/alt-text -- react-pdf image */}
            {filled && partner ? <Image src={partner.signature} style={s.sigImg} /> : <View style={s.blank} />}
            <Text>Name: {partner ? partner.name : "____________________"}</Text>
            <Text>Designation: {partner?.designation || (partner ? "—" : "____________________")}</Text>
            <Text>Place: {partner ? partner.place : "____________________"}</Text>
            <Text>Date: {partner ? longDate(partner.signedOn) : "____________________"}</Text>
          </View>
        </View>
        <Text style={s.foot} fixed render={({ pageNumber, totalPages }) => `${NDA_TITLE} · ${partner ? "Signed copy" : "Unsigned copy for reading"} · Page ${pageNumber} of ${totalPages}`} />
      </Page>
    </Document>
  );
}

/** The NDA as the partner sees it before signing: StaffAnchor's side is complete, the partner's side is blank. */
export async function renderNdaPreview(): Promise<Buffer> {
  return renderToBuffer(<NdaDocument partner={null} />);
}

/** The finished NDA with both signatures. */
export async function renderNdaSigned(partner: NdaPartner): Promise<Buffer> {
  return renderToBuffer(<NdaDocument partner={partner} />);
}
