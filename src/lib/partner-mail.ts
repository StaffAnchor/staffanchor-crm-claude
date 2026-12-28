import { sendEmail, renderEmailShell } from "@/lib/mail";

const PORTAL = "https://clients.staffanchor.com";
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const button = (href: string, label: string) =>
  `<p style="margin:20px 0"><a href="${href}" style="background:#0d9488;color:#ffffff;padding:11px 20px;border-radius:8px;text-decoration:none;font-weight:600;display:inline-block">${esc(label)}</a></p>`;

// Role titles reaching these emails are already free of the client's name (public_text in the database).
export async function emailPartnerRoleOpen(to: { email: string; name: string | null }, roleTitle: string, commission: number, guaranteeDays: number) {
  const hi = to.name?.split(/\s+/)[0] || "there";
  const body = `<p>Hi ${esc(hi)},</p>
<p>A new role is open for recruitment partners: <strong>${esc(roleTitle)}</strong>.</p>
<p>Commission: <strong>${commission}% of annual CTC</strong>, paid after the ${guaranteeDays}-day guarantee period.</p>
<p>Open it, read the details and apply with a short note on why you are the right partner.</p>
${button(`${PORTAL}/vendor/opportunities`, "See the role")}`;
  await sendEmail({ to: to.email, subject: `New role for partners: ${roleTitle}`, html: renderEmailShell({ preheader: `${commission}% commission`, bodyHtml: body }), text: `A new role is open for partners: ${roleTitle}. Commission ${commission}% of annual CTC, paid after the ${guaranteeDays}-day guarantee. ${PORTAL}/vendor/opportunities` });
}

export async function emailPartnerDecision(to: { email: string; name: string | null }, roleTitle: string, approved: boolean, note: string | null) {
  const hi = to.name?.split(/\s+/)[0] || "there";
  const body = approved
    ? `<p>Hi ${esc(hi)},</p><p>You are approved to work on <strong>${esc(roleTitle)}</strong>. You can now submit candidates for it.</p>${note ? `<p>${esc(note)}</p>` : ""}${button(`${PORTAL}/vendor/mandates`, "Open my mandates")}`
    : `<p>Hi ${esc(hi)},</p><p>Thank you for applying for <strong>${esc(roleTitle)}</strong>. We have chosen not to take it forward with you this time.</p>${note ? `<p>${esc(note)}</p>` : ""}<p>Other roles open for partners are listed in the portal.</p>${button(`${PORTAL}/vendor/opportunities`, "See open roles")}`;
  await sendEmail({
    to: to.email,
    subject: approved ? `You are approved: ${roleTitle}` : `Your application: ${roleTitle}`,
    html: renderEmailShell({ preheader: approved ? "You can now submit candidates" : "Update on your application", bodyHtml: body }),
    text: approved ? `You are approved to work on ${roleTitle}. ${PORTAL}/vendor/mandates` : `Thank you for applying for ${roleTitle}. We have chosen not to take it forward this time.`,
  });
}
