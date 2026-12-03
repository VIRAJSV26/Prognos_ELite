"use client";

import { useState } from "react";
import { GLOSSARY } from "../lib/api";

export function Term({ term, children }: { term: keyof typeof GLOSSARY | string; children?: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const entry = GLOSSARY[term];
  if (!entry) return <>{children ?? term}</>;
  return (
    <span
      className="term-wrap"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        className="term-trigger"
        aria-label={`Define ${entry.label}`}
        aria-expanded={open}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onClick={() => setOpen(v => !v)}
      >
        {children ?? term}
      </button>
      {open && (
        <span className="term-tip" role="tooltip">
          <strong>{entry.label}</strong>
          <span>{entry.text}</span>
        </span>
      )}
    </span>
  );
}
