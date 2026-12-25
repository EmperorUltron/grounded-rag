"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/core/cn";

export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  className,
}: {
  label: string;
  value: T;
  options: { value: T; label: ReactNode; title?: string }[];
  onChange: (v: T) => void;
  className?: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className={cn("inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5", className)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          title={o.title}
          aria-label={o.title}
          onClick={() => onChange(o.value)}
          className={cn(
            "h-10 min-w-0 flex-auto truncate rounded-md px-1.5 text-sm font-medium sm:h-8 sm:flex-none sm:px-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600",
            value === o.value ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
