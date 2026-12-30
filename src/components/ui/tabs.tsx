"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/cn";

// Minimal, dependency-free tab primitive for the ROS design system --
// built for the mandate detail "cockpit" rebuild (10 independently-saving
// panels that used to render in one long scroll, now grouped behind tabs),
// but generic enough for any future page that needs the same pattern.
// Each tab's content stays mounted (display:none rather than unmount) so
// panel-local state (unsaved edits, expanded sections) survives switching
// tabs -- important here since several panels are forms.
// Optional colour per tab, so each room on a long page has its own hue: a tinted pill when open, a coloured icon when not.
export type TabTone = "teal" | "violet" | "sky" | "emerald" | "amber" | "orange" | "rose" | "indigo";
const TONE: Record<TabTone, { on: string; icon: string }> = {
  teal: { on: "bg-teal-50 text-teal-800 ring-teal-300 dark:bg-teal-950/40 dark:text-teal-200 dark:ring-teal-800", icon: "text-teal-600" },
  violet: { on: "bg-violet-50 text-violet-800 ring-violet-300 dark:bg-violet-950/40 dark:text-violet-200 dark:ring-violet-800", icon: "text-violet-500" },
  sky: { on: "bg-sky-50 text-sky-800 ring-sky-300 dark:bg-sky-950/40 dark:text-sky-200 dark:ring-sky-800", icon: "text-sky-500" },
  emerald: { on: "bg-emerald-50 text-emerald-800 ring-emerald-300 dark:bg-emerald-950/40 dark:text-emerald-200 dark:ring-emerald-800", icon: "text-emerald-500" },
  amber: { on: "bg-amber-50 text-amber-800 ring-amber-300 dark:bg-amber-950/40 dark:text-amber-200 dark:ring-amber-800", icon: "text-amber-500" },
  orange: { on: "bg-orange-50 text-orange-800 ring-orange-300 dark:bg-orange-950/40 dark:text-orange-200 dark:ring-orange-800", icon: "text-orange-500" },
  rose: { on: "bg-rose-50 text-rose-800 ring-rose-300 dark:bg-rose-950/40 dark:text-rose-200 dark:ring-rose-800", icon: "text-rose-500" },
  indigo: { on: "bg-indigo-50 text-indigo-800 ring-indigo-300 dark:bg-indigo-950/40 dark:text-indigo-200 dark:ring-indigo-800", icon: "text-indigo-500" },
};

export type TabItem = {
  key: string;
  label: string;
  tone?: TabTone;
  icon?: ReactNode;
  badge?: ReactNode;
  // One plain sentence about what is inside, shown under the bar while this tab is open.
  blurb?: string;
  // 'more' tabs sit to the right, smaller, behind a Role setup label. Everything else is a main tab.
  group?: "main" | "more";
  content: ReactNode;
};

export function Tabs({ items, defaultKey, className }: { items: TabItem[]; defaultKey?: string; className?: string }) {
  const [active, setActive] = useState(defaultKey ?? items[0]?.key);
  // The setup tabs ("more") sit behind one quiet "Role setup" menu, so the bar shows only the work.
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => { if (!menuRef.current?.contains(e.target as Node)) setMenu(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setMenu(false); };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, [menu]);
  // A link like #sharing or #best-matches opens the tab with that key, then scrolls to it.
  useEffect(() => {
    const go = () => {
      const key = window.location.hash.replace(/^#/, "");
      if (key && items.some((i) => i.key === key)) {
        setActive(key);
        setTimeout(() => document.getElementById(key)?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
      }
    };
    go();
    window.addEventListener("hashchange", go);
    return () => window.removeEventListener("hashchange", go);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className={className}>
      {items.some((i) => i.group) ? (
        <div>
          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-1 border-b border-slate-200 dark:border-slate-800">
            <div className="flex flex-wrap gap-6">
              {items.filter((i) => i.group !== "more").map((item) => {
                const on = active === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setActive(item.key)}
                    aria-current={on}
                    title={item.blurb}
                    className={cn(
                      "-mb-px flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 pb-2.5 pt-1 text-[15px] font-medium transition-colors",
                      on ? "border-teal-600 text-slate-900 dark:text-slate-100" : "border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                    )}
                  >
                    {item.label}
                    {item.badge}
                  </button>
                );
              })}
            </div>
            {items.some((i) => i.group === "more") && (
              <div ref={menuRef} className="relative -mb-px pb-1.5">
                <button
                  type="button"
                  aria-haspopup="menu"
                  aria-expanded={menu}
                  onClick={() => setMenu((v) => !v)}
                  className={cn("inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium ring-1 transition-colors", items.some((i) => i.group === "more" && i.key === active) ? "bg-teal-50 text-teal-800 ring-teal-300 dark:bg-teal-950/40 dark:text-teal-200 dark:ring-teal-800" : "bg-white text-slate-600 ring-slate-200 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-700")}
                >
                  {items.find((i) => i.group === "more" && i.key === active)?.label ?? "Role setup"}
                  <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", menu && "rotate-180")} aria-hidden />
                </button>
                {menu && (
                  <div role="menu" className="absolute right-0 top-full z-30 mt-1.5 w-72 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-lg dark:border-slate-700 dark:bg-slate-900">
                    <p className="px-3 pb-1 pt-1.5 text-[12px] font-semibold uppercase tracking-wide text-slate-400">Role setup</p>
                    {items.filter((i) => i.group === "more").map((item) => (
                      <button
                        key={item.key}
                        type="button"
                        role="menuitem"
                        onClick={() => { setActive(item.key); setMenu(false); }}
                        className={cn("flex w-full flex-col items-start rounded-xl px-3 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800", active === item.key && "bg-teal-50/60 dark:bg-teal-950/30")}
                      >
                        <span className="flex items-center gap-1.5 text-[14px] font-medium text-slate-900 dark:text-slate-100">{item.label}{item.badge}</span>
                        {item.blurb && <span className="mt-0.5 text-[13px] leading-snug text-slate-500">{item.blurb}</span>}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      ) : (
      <div className="flex gap-1 overflow-x-auto md:flex-wrap [scrollbar-width:none] [&::-webkit-scrollbar]:hidden rounded-ros-lg border border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/60 p-1 backdrop-blur-sm">
        {items.map((item) => {
          const tone = item.tone ? TONE[item.tone] : null;
          const on = active === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setActive(item.key)}
              className={cn(
                "flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-ros-md px-3 py-1.5 text-[13px] font-semibold transition-all duration-200 ease-ros",
                tone
                  ? on
                    ? `${tone.on} ring-1 shadow-ros-sm`
                    : "text-slate-600 dark:text-slate-400 hover:bg-white dark:hover:bg-slate-800"
                  : on
                    ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-ros-sm"
                    : "text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
              )}
            >
              {item.icon ? <span className={tone && !on ? tone.icon : ""}>{item.icon}</span> : null}
              {item.label}
              {item.badge}
            </button>
          );
        })}
      </div>
      )}

      <div className="mt-4">
        {items.map((item) => (
          <div key={item.key} className={cn("space-y-6", active === item.key ? "block" : "hidden")}>
            {item.content}
          </div>
        ))}
      </div>
    </div>
  );
}
