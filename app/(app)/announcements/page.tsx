import { all } from "@/lib/db";
import { PageHead, Empty } from "@/components/ui";
import { AnnGroups } from "@/components/annView";
import { groupAnnouncements } from "@/lib/annGroups";
import { markAllRead } from "../../actions";

// Solo anuncios de los que ha salido información de examen (fecha, aula, temario…): el resto no interesa.
export default async function Announcements({ searchParams }: { searchParams: Promise<{ s?: string }> }) {
  const { s = "" } = await searchParams;
  const subjects = all<any>("SELECT id,name FROM subjects WHERE hidden=0 ORDER BY name");
  const rows = all<any>(`SELECT a.*, s.name sname, s.color FROM announcements a LEFT JOIN subjects s ON s.id=a.subject_id WHERE (?='' OR a.subject_id=?) AND EXISTS (SELECT 1 FROM claims c WHERE c.src_type='announcement' AND c.src_id=a.id AND c.exam_id IS NOT NULL) ORDER BY a.read, a.published_at DESC`, s, s);
  return (
    <>
      <PageHead title="📢 Anuncios de exámenes" sub="Solo avisos de los que ha salido fecha, aula o temario de examen">
        <form action={markAllRead}><button className="btn ghost sm">Marcar todo leído</button></form>
      </PageHead>
      <div className="tabs">
        <form><select name="s" defaultValue={s} style={{ width: "auto" }}><option value="">Todas las asignaturas</option>{subjects.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select> <button className="btn ghost sm">Filtrar</button></form>
      </div>
      {rows.length ? <AnnGroups groups={groupAnnouncements(rows)} back="/announcements" /> : <Empty>No hay anuncios de exámenes todavía.</Empty>}
    </>
  );
}
