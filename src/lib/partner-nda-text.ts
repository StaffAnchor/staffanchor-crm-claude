import crypto from "crypto";

// The standard StaffAnchor partner NDA. The wording is kept here as plain text so it is easy to review and change.
// Changing it changes the fingerprint, so the signed copy always shows which version was signed.
export const NDA_VERSION = "partner-nda-v1";
export const NDA_TITLE = "Partner Non-Disclosure Agreement";

// StaffAnchor's side is signed in advance by the authorised signatory, with the company stamp (the same stamp used on invoices).
export const COMPANY_SIGNATORY = { name: "Gagan Sharma", designation: "Authorised Signatory", place: "Noida" };

export const RECITALS = [
  "The Company provides recruitment and staffing services to its clients and, in doing so, holds confidential information that belongs to its clients and to the candidates it works with.",
  "The Partner has agreed to help the Company find candidates for roles that the Company makes available to the Partner, under a separate partner agreement.",
  "To do this, the Company will share Confidential Information with the Partner, and the Parties wish to record the terms on which it is shared (the “Purpose”).",
];

export const CLAUSES: { title: string; text: string }[] = [
  { title: "Confidential Information", text: "“Confidential Information” means all information, in any form, that the Company or its clients share with the Partner, or that the Partner learns through the Purpose, and that is not generally known. It includes: the name and identity of any client of the Company; the roles, job descriptions, hiring plans, salary and budget details and interview feedback of a client; the fees, commission and other commercial terms between the Company and its clients or the Partner; candidate lists, résumés and other personal information of candidates; and the business plans, processes, pricing, technology and know-how of the Company and its clients." },
  { title: "Receipt", text: "The Partner acknowledges that it will receive Confidential Information while working on the Purpose." },
  { title: "Keeping it confidential", text: "The Partner shall keep the Confidential Information confidential and shall not disclose it to anyone without the Company’s prior written consent, except to those of its own partners, employees and associates who need to know it for the Purpose and who are bound to keep it confidential on terms no less strict than this Agreement. The Partner is responsible for any breach by them." },
  { title: "Use only for the Purpose", text: "The Partner shall use the Confidential Information only for the Purpose, and not for its own benefit or the benefit of anyone other than the Company and its clients." },
  { title: "No direct dealing", text: "Without limiting clause 4, the Partner shall not use the Confidential Information to approach any client of the Company, directly or through anyone else, to offer candidates, recruitment or similar services, or to bypass the Company. All communication with a client about a role shall go through the Company." },
  { title: "Personal information", text: "The Partner shall handle the personal information of candidates and of a client’s staff with care, use it only for the role it was shared for, and comply with the data protection law that applies." },
  { title: "What is not Confidential Information", text: "Confidential Information does not include information that (a) is or becomes publicly available other than through a breach of this Agreement; (b) was lawfully in the Partner’s possession before the Company disclosed it; (c) is lawfully received by the Partner from a third party without breach of any duty of confidence; or (d) is independently developed by the Partner without using the Confidential Information." },
  { title: "Return and survival", text: "When the Company asks at any time, or when the Partner stops working with the Company, the Partner shall promptly return or destroy the Confidential Information it holds, including copies, and confirm this in writing if asked. The duty to keep it confidential continues after that, and after this Agreement ends." },
  { title: "Remedies", text: "The Partner understands that a breach of this Agreement may cause harm to the Company and its clients that money alone may not repair. The Company may ask a court for an injunction, as well as any other remedy the law allows." },
  { title: "No other rights", text: "This Agreement gives the Partner no licence or ownership of any Confidential Information. It does not oblige the Company to share any information or to give the Partner any work, and it does not make the Partner an employee or agent of the Company." },
  { title: "Law and courts", text: "This Agreement is governed by the laws of India. The courts at Noida, Uttar Pradesh have exclusive jurisdiction over any dispute arising out of it." },
  { title: "Signing electronically", text: "Each Party may sign this Agreement electronically. The Company’s authorised signatory has signed for the Company with the Company’s stamp. The Partner signs by adding its signature, the place and the date. The signed copy is kept by the Company and given to the Partner, and has the same effect as an original." },
];

export const NDA_TEXT_FINGERPRINT = crypto.createHash("sha256").update(JSON.stringify({ NDA_VERSION, RECITALS, CLAUSES, COMPANY_SIGNATORY })).digest("hex");
