"use client";

import { useEffect, useRef, useState } from "react";

export function NumberTween({
  value,
  decimals = 1,
  prefix = "",
  suffix = "",
}: {
  value: number | null | undefined;
  decimals?: number;
  prefix?: string;
  suffix?: string;
}) {
  const [display, setDisplay] = useState<number>(value ?? 0);
  const prevRef = useRef<number>(value ?? 0);

  useEffect(() => {
    if (value === null || value === undefined || !Number.isFinite(value)) return;
    const reduced =
      typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      prevRef.current = value;
      setDisplay(value);
      return;
    }
    const startVal = prevRef.current;
    const endVal = value;
    if (Math.abs(endVal - startVal) < 1e-4) {
      setDisplay(endVal);
      return;
    }
    const startTime = performance.now();
    const duration = 180;
    let raf = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const cur = startVal + (endVal - startVal) * eased;
      setDisplay(cur);
      if (t < 1) {
        raf = requestAnimationFrame(step);
      } else {
        prevRef.current = endVal;
      }
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);

  if (value === null || value === undefined || !Number.isFinite(value)) return <>—</>;
  const formatted =
    decimals === 0
      ? Math.round(display).toLocaleString("en-IN")
      : display.toFixed(decimals);
  return <>{`${prefix}${formatted}${suffix}`}</>;
}
