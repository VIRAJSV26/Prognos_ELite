"use client";

import { useState } from "react";
import { GLOSSARY } from "@/lib/api";

export function Term({ k, children }: { k: keyof typeof GLOSSARY | string; children?: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const entry = GLOSSARY[k];
  if (!entry) return <>{children ?? k}</>;
  return (
    <span
      className="relative inline-block"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        className="underline decoration-dotted decoration-cool/70 underline-offset-4 hover:text-cool focus-visible:text-cool text-left"
        aria-label={`Explain ${entry.title}`}
        aria-expanded={open}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onClick={() => setOpen(v => !v)}
      >
        {children ?? k}
      </button>
      {open && (
        <span
          role="tooltip"
          className="absolute bottom-full left-0 z-50 mb-1.5 w-60 border border-hairline bg-surface px-3 py-2 text-left text-xs leading-relaxed text-ink rounded-[2px]"
        >
          <span className="block font-mono text-[11px] font-semibold text-cool">{entry.title}</span>
          <span className="mt-0.5 block text-muted">{entry.body}</span>
        </span>
      )}
    </span>
  );
}
