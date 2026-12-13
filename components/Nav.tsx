"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const ITEMS = [["/", "🏠", "Inicio"], ["/calendar", "📅", "Calendario"], ["/subjects", "📚", "Asignaturas"], ["/exams", "🧠", "Exámenes"], ["/announcements", "📢", "Anuncios"],
  ["/syllabus", "📖", "Temario"], ["/grades", "📊", "Notas"], ["/study", "🗓️", "Plan de estudio"], ["/clock", "🕐", "Reloj"], ["/integrations", "🔗", "Integraciones"], ["/settings", "⚙️", "Configuración"]];

export function Nav({ unread }: { unread: number }) {
  const p = usePathname();
  return (
    <nav className="nav">
      {ITEMS.map(([href, ic, label]) => (
        <Link key={href} href={href} className={href === "/" ? (p === "/" ? "on" : "") : p.startsWith(href) ? "on" : ""}>
          <span>{ic}</span>{label}{href === "/announcements" && unread > 0 && <span className="badge">{unread}</span>}
        </Link>
      ))}
    </nav>
  );
}
