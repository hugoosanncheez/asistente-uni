import Link from "next/link";
import { redirect } from "next/navigation";
import { requireAuth, authDisabled } from "@/lib/auth";
import { counts } from "@/lib/planner";
import { logout } from "../actions";
import { Nav } from "@/components/Nav";
import { ThemeToggle } from "@/components/ThemeToggle";
import { ReloadButton } from "@/components/ReloadButton";
import { AppShell } from "@/components/AppShell";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  await requireAuth();
  const c = counts();
  return (
    <AppShell sidebar={
      <>
        <div className="brand">🎓 Asistente UNI</div>
        <Nav unread={c.unreadAnn} />
        <div className="row" style={{ marginTop: "auto", padding: 8 }}>
          <ReloadButton />
          <ThemeToggle />
          {!(await authDisabled()) && <form action={logout}><button className="btn ghost sm">Salir</button></form>}
        </div>
      </>
    }>{children}</AppShell>
  );
}
void Link; void redirect;
