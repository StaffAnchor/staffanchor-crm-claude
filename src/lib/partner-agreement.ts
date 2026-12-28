// The partner agreement as sent. The exact wording is stored with each agreement when it is sent, so changing this
// text later never changes what a partner already accepted. Bump AGREEMENT_VERSION whenever the wording changes.
// This is a plain-language draft: have a lawyer read it before the first real partner signs.
export const AGREEMENT_VERSION = "2026-12-v1";
export const AGREEMENT_TITLE = "StaffAnchor Recruitment Partner Agreement";

export function buildAgreementBody(commission: number, guaranteeDays: number): string {
  return `This agreement is between StaffAnchor ("StaffAnchor") and the recruitment partner who accepts it ("Partner").

1. What the Partner does
StaffAnchor opens specific hiring roles to the Partner. For a role the Partner has been approved to work on, the Partner finds suitable candidates and submits them through the StaffAnchor partner portal. The Partner works as an independent business. Nothing here makes the Partner an employee, agent or representative of StaffAnchor or of any client, and the Partner may not make promises or sign anything on behalf of either.

2. Clients are confidential
StaffAnchor does not share the name of its clients with the Partner. The Partner will not try to find out who a client is, will not contact a client or anyone at a client about a role, and will not describe a role to anyone in a way that identifies the client. All dealings with clients go through StaffAnchor.

3. Candidates
The Partner confirms that every candidate it submits has agreed to be considered for the role and to have their details shared with StaffAnchor and its clients. The Partner will not submit anyone who has not agreed, and will give StaffAnchor accurate information. Candidates submitted through the portal become part of StaffAnchor's candidate database and may be considered for other roles. This does not take away the Partner's right to be paid for a placement made on the role the candidate was submitted for.

4. Who gets credit for a candidate
If the same candidate for the same role is submitted by more than one person, the first valid submission recorded in the portal is the one that counts. If a candidate is already in StaffAnchor's database or has been submitted for another role, StaffAnchor decides how the submission is treated and tells the Partner. StaffAnchor's records in the portal are the record of who submitted whom and when.

5. Commission
For each role, the portal shows the commission and guarantee period that apply. Unless a role says otherwise, the Partner earns ${commission}% of the candidate's annual CTC when a candidate it submitted for that role joins the client and completes a guarantee period of ${guaranteeDays} days. The terms shown on a role when the Partner applied for it are the terms that apply to that role, even if StaffAnchor offers different terms on later roles.

6. When commission is paid
Commission is not due when the candidate joins. It becomes payable only after the candidate has completed the guarantee period and StaffAnchor has confirmed the placement for payment. If the candidate leaves, or the client ends the arrangement, during the guarantee period, no commission is due for that placement unless StaffAnchor decides otherwise in writing. Commission is paid by bank transfer to the account the Partner gives StaffAnchor. The Partner is responsible for its own taxes and will give StaffAnchor any tax details it needs.

7. Working directly with candidates and clients
For twelve months after a candidate is submitted for a role, the Partner will not place that candidate with the same client by any route that avoids StaffAnchor. Nothing stops the Partner from placing candidates with other employers on its own business.

8. Keeping information private
The Partner will keep confidential everything it learns through the portal that is not public, including role details, commission terms, other partners' activity and StaffAnchor's candidate and client information. It will use personal data only to carry out its work for StaffAnchor and will protect it as the law on personal data requires.

9. Ending this agreement
Either side may end this agreement by telling the other in writing. StaffAnchor may also stop a Partner's access at any time. Ending the agreement does not cancel commission already earned under section 5 and 6 for placements where the candidate was submitted before it ended, and sections 2, 3, 7 and 8 continue after it ends.

10. General
This agreement is governed by the laws of India. It is the whole agreement between the sides on this subject. StaffAnchor may update these terms by sending a new version, which applies once the Partner accepts it.`;
}
