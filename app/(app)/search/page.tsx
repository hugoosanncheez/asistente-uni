import Link from "next/link";
import { search } from "@/lib/search";
import { PageHead, SearchBar, Empty } from "@/components/ui";

export default async function Search({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q = "" } = await searchParams;
  const hits = q ? search(q) : [];
  return (
    <>
      <PageHead title="🔎 Buscar"><SearchBar q={q} /></PageHead>
      <div className="card">
        {hits.length ? hits.map((h, i) => (
          <Link href={h.href} className="item" key={i}><span className="pill" style={{ background: (h.color ?? "#888") + "22", color: h.color }}>{h.type}</span>
            <div><b>{h.title}</b><div className="muted small">{h.sub}</div>{h.snippet && <div className="small">{h.snippet}</div>}</div></Link>
        )) : <Empty>{q ? "Sin resultados." : "Escribe algo para buscar en asignaturas, tareas, exámenes, anuncios, documentos, temario y eventos."}</Empty>}
      </div>
    </>
  );
}
