"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setStatusInline } from "@/app/actions";

/** Botones de estado de un tema/práctica: guardan sin recargar la página, así no se pierde el punto de lectura */
export function TopicStatusButtons({ id, status, practice, btns }: { id: number; status: string; practice?: boolean; btns: readonly (readonly [string, string, string, string])[] }) {
  const [cur, setCur] = useState(status);
  const [, start] = useTransition();
  const router = useRouter();
  const pick = (k: string) => {
    const prev = cur;
    setCur(k);
    start(async () => {
      try { await setStatusInline(practice ? "practice" : "topic", id, k); router.refresh(); } catch { setCur(prev); }
    });
  };
  return (
    <div className="tstat">
      {btns.map(([k, ic, label, cls]) => (
        <button key={k} type="button" onClick={() => pick(k)} title={label} aria-label={label} aria-pressed={cur === k} className={`${cls}${cur === k ? " on" : ""}`}>{ic}</button>
      ))}
    </div>
  );
}
