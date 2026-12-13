"use client";
import { useSearchParams, usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";

export function Flash() {
  const sp = useSearchParams(), path = usePathname(), router = useRouter();
  const msg = sp.get("msg"), kind = sp.get("k");
  const [shown, setShown] = useState<string | null>(null);
  useEffect(() => {
    if (!msg) return;
    setShown(msg);
    const t = setTimeout(() => setShown(null), 7000);
    const q = new URLSearchParams(sp.toString()); q.delete("msg"); q.delete("k");
    router.replace(path + (q.size ? "?" + q : ""), { scroll: false });
    return () => clearTimeout(t);
  }, [msg]); // eslint-disable-line
  if (!shown) return null;
  return <div className={`flash ${kind === "err" ? "err" : ""}`} onClick={() => setShown(null)}>{shown}</div>;
}
