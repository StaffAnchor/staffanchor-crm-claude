import Link from "next/link";
import { MessageCircle } from "lucide-react";
import type { WaitingItem } from "@/lib/waiting-queue";

// Employers who wrote to us on WhatsApp and have not had a reply from a person yet, shown with the website enquiries so every
// hiring enquiry is in one place. Opening one goes to that chat in the Inbox, where the reply is written.
export default function WhatsAppEmployers({ items }: { items: WaitingItem[] }) {
  if (items.length === 0) return null;
  const since = (h: number) => (h < 1 ? "just now" : h < 48 ? `${h}h` : `${Math.round(h / 24)}d`);
  return (
    <section className="mb-4 rounded-2xl bg-emerald-50/70 p-4 dark:bg-emerald-950/20" aria-label="Employers waiting on WhatsApp">
      <h2 className="flex items-center gap-2 text-[16px] font-bold text-slate-900 dark:text-slate-100">
        <MessageCircle className="h-4 w-4 text-emerald-700 dark:text-emerald-300" /> On WhatsApp, waiting for a reply
        <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[13px] font-semibold text-white tabular-nums">{items.length}</span>
      </h2>
      <ul className="mt-2 divide-y divide-emerald-100 dark:divide-emerald-900/40">
        {items.map((i) => (
          <li key={i.key}>
            <Link href={`/whatsapp?c=${i.key}`} className="flex items-start justify-between gap-4 py-2.5 hover:bg-emerald-50 dark:hover:bg-emerald-950/30">
              <div className="min-w-0">
                <p className="truncate text-[15px] font-semibold text-slate-900 dark:text-slate-100">{i.name}</p>
                <p className="mt-0.5 line-clamp-2 text-[14px] text-slate-600 dark:text-slate-300">{i.preview || i.why}</p>
              </div>
              <span className="shrink-0 whitespace-nowrap text-[13px] font-medium text-amber-700 dark:text-amber-300">Waiting {since(i.hoursWaiting)} · Open chat</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
