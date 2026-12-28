// The partner agreement as sent. The exact wording is stored with each agreement when it is sent, so changing this
// text later never changes what a partner already accepted. Bump AGREEMENT_VERSION whenever the wording changes.
// Drafted from StaffAnchor's own client agreement and NDA. A lawyer should read it before the first real partner signs.
export const AGREEMENT_VERSION = "2026-12-v2";
export const AGREEMENT_TITLE = "Recruitment Partner Agreement";

export function buildAgreementBody(commission: number, guaranteeDays: number): string {
  return `StaffAnchor is a recruitment and talent acquisition firm that serves employers (its "Clients"). The Partner is an independent recruiter who wishes to help StaffAnchor fill specific roles by finding and submitting suitable candidates. This agreement sets out how the Partner works with StaffAnchor and earns commission.

1. Scope of Work
StaffAnchor may open specific hiring roles to the Partner through the StaffAnchor partner portal. For a role the Partner has been approved to work on, the Partner will source and screen candidates, confirm that each candidate has agreed to be considered, and submit them through the portal. StaffAnchor and its Client make all decisions on shortlisting, interviews, offers and employment terms.

StaffAnchor is not obliged to give the Partner any minimum number of roles. Access to a role may be given, paused or withdrawn by StaffAnchor at any time.

StaffAnchor does not give the Partner access to its candidate database, CVs, job portal accounts or any other source of candidates. The Partner finds candidates through its own network and tools, at its own cost. The Partner sees only the roles opened to it and the candidates it has submitted itself.

2. Role Terms
For each role, the portal shows the commission percentage, the guarantee period and any other terms that apply. These are fixed when the role is opened to the Partner and stay the same for that role. Unless a role says otherwise, the standard terms are: Partner commission of ${commission}% of the candidate's Annual CTC, and a guarantee period of ${guaranteeDays} days from the candidate's date of joining.

"Annual CTC" means the total annual cost to company offered to the candidate, including fixed salary and guaranteed cash components, as recorded by StaffAnchor. Non-guaranteed incentives, commissions, variable pay, ESOPs and stock options are excluded unless agreed in writing.

3. Commission
The Partner earns commission for a candidate only if all of the following are true: the candidate was first submitted by the Partner through the portal for that role; the candidate joins the Client; the candidate completes the guarantee period for that role; and StaffAnchor has confirmed the placement for payment.

Commission is not due on the joining date. If the candidate leaves, or is terminated, or the Client ends the arrangement, during the guarantee period, no commission is due for that candidate, and any amount already paid for that candidate may be adjusted against later commission.

Commission is paid only after the Client has paid StaffAnchor for that placement. If the Client has not paid by the time the guarantee period ends, the commission is paid within 15 days after StaffAnchor receives the Client's payment.

If a candidate placed through the Partner leaves within the Client's replacement period, the Partner will be given the first opportunity to propose a replacement for the same role. Commission on a replacement is earned on the same terms.

4. Invoicing, Payment and Tax
The Partner will raise an invoice for the commission, with PAN and GSTIN where applicable, when StaffAnchor confirms the placement for payment. StaffAnchor will pay each undisputed invoice within 15 days after the guarantee period is complete or, if later, within 15 days after StaffAnchor has received the Client's payment for that placement, to the bank account the Partner has given and StaffAnchor has verified. The 15 days start only once StaffAnchor has the Partner's valid invoice.

GST is payable in addition only if the Partner is registered for GST and charges it on a valid tax invoice. StaffAnchor will deduct tax at source (TDS) as required by law at the rate applicable to the Partner, and will give the Partner the details for each deduction so it can be claimed. The Partner is responsible for its own taxes and filings.

5. Candidate Ownership and Duplicates
If the same candidate is submitted for the same role by more than one person, the first valid submission recorded in the portal is the one that counts. If a candidate is already in StaffAnchor's database, or has been submitted for another role, StaffAnchor decides how the submission is treated and tells the Partner. StaffAnchor does not transfer ownership of a candidate from one partner to another automatically.

A candidate submitted by the Partner is treated as the Partner's submission for six (6) months from the date of the first submission, for that Client. If the candidate is hired by that Client during this period, whether directly or through anyone else, the commission under clause 3 applies, subject to clause 3's other conditions.

If the candidate was already known to StaffAnchor or its Client before the Partner's submission, StaffAnchor may decline the submission and no commission will be due for it.

6. Partner Responsibilities
The Partner will: submit only candidates who have agreed to be considered and to have their details stored by StaffAnchor and shared with it and its Clients, including for other suitable roles; give accurate information and not exaggerate or invent a candidate's experience; follow StaffAnchor's instructions for each role; not misrepresent itself as StaffAnchor, an employee of StaffAnchor, or an agent of any Client; and comply with all laws that apply to recruitment, including those on personal data, and not charge any candidate a fee.

7. Clients Are Confidential
StaffAnchor does not share a Client's name with the Partner until StaffAnchor chooses to, and only after the Partner has signed the confidentiality terms in clause 15 for that Client, where StaffAnchor asks for them. The Partner will not try to find out who a Client is, will not contact a Client or anyone at a Client about a role, and will not describe a role in a way that identifies the Client. All dealings with Clients go through StaffAnchor.

For twelve (12) months after a candidate is submitted, the Partner will not place that candidate with the same Client by any route that avoids StaffAnchor. Nothing stops the Partner from placing candidates with other employers in its own business.

8. Confidentiality and Candidate Data
The Partner will keep confidential everything it learns through the portal or from StaffAnchor that is not public, including role details, commission terms, other partners' activity, and StaffAnchor's candidate and Client information, and will apply the confidentiality terms in clause 15.

Candidate information is personal data. The Partner will use it only to carry out its work for StaffAnchor, will keep it secure, will not forward it to anyone else without authority, and will delete it when StaffAnchor asks.

Data the Partner uploads. Candidate CVs, profiles and details that the Partner uploads or submits through the portal become part of StaffAnchor's database. StaffAnchor may store them, use them for the role they were submitted for and for other suitable roles, and share them with Clients, for as long as the law and the candidate's consent allow. Being in StaffAnchor's database does not take away the Partner's right to commission for a candidate it submitted first (clauses 3 and 5), and it does not give anyone else that right. The Partner confirms it has the candidate's consent for all of this and will not upload data it has no right to give. Nothing here stops the Partner from keeping its own record of candidates it sourced itself.

9. Limitation of Liability
To the extent permitted by law, neither party is liable to the other for indirect, incidental, special or consequential loss. StaffAnchor's total liability to the Partner for any role is limited to the commission payable for that placement. Nothing here limits liability that cannot lawfully be limited, or the Partner's liability for breach of clauses 7, 8 and 15.

10. Independent Contractor
The Partner acts as an independent business. Nothing in this agreement creates an employment, partnership, joint venture or agency relationship between the parties. The Partner is responsible for its own staff, costs and tools.

11. Term and Termination
This agreement starts when the Partner signs it and continues until either party ends it by giving 30 days' written notice. StaffAnchor may also pause or end the Partner's access immediately for breach, misconduct or any risk to a Client or candidate. Ending this agreement does not cancel commission already earned under clauses 3 and 4 for candidates submitted before it ended, and clauses 5, 7, 8, 9, 12 and 15 continue to apply.

12. Governing Law and Jurisdiction
This agreement is governed by the laws of India. The courts at Noida, Uttar Pradesh have exclusive jurisdiction over disputes arising out of or in connection with it.

13. Notices
Notices may be sent by email or registered post to the addresses given when signing, or to any address a party later notifies in writing.

14. Entire Agreement and Changes
This agreement is the whole understanding between the parties on this subject and replaces earlier discussions. StaffAnchor may update these terms by sending a new version, which applies once the Partner accepts it. Any other change must be in writing and signed by both parties.

15. Confidentiality Terms
These terms apply whenever StaffAnchor shares information about a Client, a role or a candidate with the Partner. Where a Client requires its own non-disclosure agreement, the Partner will also sign it, and the stricter terms apply.

(a) Confidential Information means all information that is valuable to StaffAnchor or a Client and not generally known, including the identity of a Client, role details and hiring plans, compensation, commission terms, business plans, candidate and employee information, agreements, trade secrets and anything else that would reasonably be treated as private.

(b) The Partner receives Confidential Information only to carry out its work under this agreement (the "Purpose").

(c) The Partner will not disclose Confidential Information to anyone without StaffAnchor's written consent, except to its own directors, employees and recruiters who need to know it for the Purpose and who are bound by confidentiality duties at least as strict. The Partner is responsible for any breach by them.

(d) The Partner will use Confidential Information only for the Purpose, and not for its own benefit or anyone else's. It will not use it to approach a Client or its employees, or to offer its own services to a Client.

(e) Confidential Information does not include information that is or becomes public other than through a breach of these terms; that the Partner lawfully held before StaffAnchor disclosed it; that the Partner lawfully received from a third party without a duty of confidence; or that the Partner developed independently without using Confidential Information. The Partner may disclose information it is required to disclose by law, after telling StaffAnchor first where the law allows.

(f) When this agreement ends, or when StaffAnchor asks, the Partner will return or delete all Confidential Information and confirm in writing that it has. These duties continue after this agreement ends.

(g) Breach of these terms may cause harm that money cannot fix, so StaffAnchor may seek an injunction as well as other remedies.`;
}
