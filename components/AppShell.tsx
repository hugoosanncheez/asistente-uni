"use client";
import { usePathname } from "next/navigation";

/** En /clock se oculta el menú lateral para que ocupe toda la ventana, sin usar la Fullscreen API. */
export function AppShell({ sidebar, children }: { sidebar: React.ReactNode; children: React.ReactNode }) {
  const focus = usePathname().startsWith("/clock");
  return (
    <div className={`shell${focus ? " shell-focus" : ""}`}>
      {!focus && <aside className="side">{sidebar}</aside>}
      <main className={`main${focus ? " main-full" : ""}`}>{children}</main>
    </div>
  );
}
