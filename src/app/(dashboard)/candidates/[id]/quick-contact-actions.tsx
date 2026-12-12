"use client";

import { useState } from "react";
import { Phone, Mail } from "lucide-react";
import WhatsAppShareModal from "@/components/whatsapp-share-modal";
import WhatsAppMenu from "@/components/whatsapp-menu";
import { candidateTemplates } from "@/lib/whatsapp-link";
import { useMyFirstName } from "@/lib/use-my-name";
import { createClient } from "@/lib/supabase/client";
import { startCall } from "@/lib/calls";

// Wraps the header's Call / WhatsApp / Email links so each click also
// fire-and-forgets a row into `activities` -- the same table the Activity
// tab reads from. This is the single highest-leverage place to capture
// outreach: it's the button recruiters already click for every real
// contact attempt, so logging happens with zero added friction and zero
// chance of being skipped.
function logActivity(candidateId: string, kind: "call" | "whatsapp" | "email") {
  const supabase = createClient();
  void (async () => {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    await supabase.from("activities").insert({
      actor_id: user?.id ?? null,
      entity_type: "candidate",
      entity_id: candidateId,
      kind,
    });
  })();
}

const linkClass =
  "flex items-center gap-1.5 text-[13px] font-medium text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-ros-md px-3 py-1.5 transition-all duration-200 ease-ros hover:-translate-y-px active:translate-y-0 active:scale-[0.98]";

export default function QuickContactActions({
  candidateId,
  candidateName,
  phone,
  email,
  missing,
}: {
  candidateId: string;
  candidateName?: string | null;
  phone?: string | null;
  email: string;
  missing?: string[];
}) {
  const me = useMyFirstName();
  const [sharing, setSharing] = useState(false);
  const [ids] = useState(() => [candidateId]);
  return (
    <>
      {phone && (
        <button
          type="button"
          className={linkClass}
          onClick={() => {
            logActivity(candidateId, "call");
            void startCall({ candidateId, phone });
          }}
        >
          <Phone className="w-3 h-3" /> Call
        </button>
      )}
      <WhatsAppMenu
        phone={phone}
        candidateId={candidateId}
        context={{ name: candidateName }}
        templates={candidateTemplates(candidateName, { me, candidateId, missing }).filter((t) => t.key !== "intro")}
        onIntroduce={() => setSharing(true)}
        onSend={() => logActivity(candidateId, "whatsapp")}
        className={linkClass}
      />
      <a href={`mailto:${email}`} className={linkClass} onClick={() => logActivity(candidateId, "email")}>
        <Mail className="w-3 h-3" /> Email
      </a>
      {sharing && <WhatsAppShareModal candidateIds={ids} onClose={() => setSharing(false)} />}
    </>
  );
}
