"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setStudyMark } from "@/app/actions";

/** ✗ no lo he hecho (se replanifica) · ✓ hecho. Guarda sin recargar la página; pulsar la marca activa la quita. */
export function StudyMarkButtons({ k, mark, what }: { k: string; mark?: "done" | "missed"; what?: string }) {
  const [cur, setCur] = useState(mark);
  const [pending, start] = useTransition();
  const router = useRouter();
  const pick = (v: "done" | "missed") => {
    const prev = cur, next = cur === v ? undefined : v;
    setCur(next);
    start(async () => { try { await setStudyMark(k, next ?? null, what); router.refresh(); } catch { setCur(prev); } });
  };
  return (
    <div className="tstat" style={{ opacity: pending ? 0.6 : 1 }}>
      <button type="button" onClick={() => pick("missed")} title="No lo he hecho: replanificar" aria-label="No hecho" aria-pressed={cur === "missed"} className={`no${cur === "missed" ? " on" : ""}`}>✗</button>
      <button type="button" onClick={() => pick("done")} title="Hecho" aria-label="Hecho" aria-pressed={cur === "done"} className={`ok${cur === "done" ? " on" : ""}`}>✓</button>
    </div>
  );
}
