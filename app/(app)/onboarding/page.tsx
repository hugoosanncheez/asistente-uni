import { counts } from "@/lib/planner";
import { all } from "@/lib/db";
import { notionConnected } from "@/lib/notion";
import { PageHead } from "@/components/ui";
import { importIcsAction, importContent, finishOnboarding, connectNotion } from "../../actions";

export default function Onboarding() {
  const c = counts();
  const subjects = all<any>("SELECT id,name FROM subjects WHERE hidden=0");
  const has = c.subjects + c.tasks + c.exams + c.events > 0;
  return (
    <>
      <PageHead title="👋 Bienvenido" sub="Configura tu asistente en 3 pasos" />
      <div className="card" style={{ marginBottom: 14 }}>
        <h2>Paso 1 · Trae tu información de UACloud</h2>
        <p className="muted small">UACloud no tiene API pública ni acepta que otra app inicie sesión por ti (credenciales personales e intransferibles, con 2FA). Por eso usamos las vías oficiales: exporta tu horario en <b>UACloud → Horarios → Exportar (iCal)</b> y súbelo aquí. Los anuncios y PDFs los puedes pegar/subir en el Paso 2. Moodle UA se conecta en <i>Integraciones</i>.</p>
        <form action={importIcsAction} className="form inline">
          <input type="hidden" name="back" value="/onboarding" /><input type="hidden" name="mode" value="schedule" />
          <label className="l">Archivo .ics<input type="file" name="file" accept=".ics,text/calendar" /></label>
          <button className="btn">Importar horario</button>
        </form>
      </div>
      <div className="card" style={{ marginBottom: 14 }}>
        <h2>Paso 2 · Añade anuncios y documentos para que la IA los analice</h2>
        <form action={importContent} className="form">
          <input type="hidden" name="back" value="/onboarding" />
          <div className="row"><select name="kind" style={{ width: "auto" }}><option value="announcement">Anuncio / mensaje</option><option value="document">Documento / apuntes</option></select>
            <select name="subject_id" style={{ width: "auto" }}><option value="">Asignatura…</option>{subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
          <input name="title" placeholder="Título (opcional)" />
          <textarea name="text" placeholder="Pega aquí el texto del profesor…" />
          <input type="file" name="file" accept=".pdf,.txt,.md" />
          <button className="btn">Analizar</button>
        </form>
      </div>
      <div className="card" style={{ marginBottom: 14 }}>
        <h2>{has ? "✅ Todo listo" : "Paso 3 · Resultado"}</h2>
        <div className="grid g3">
          <div>📚 <b>{c.subjects}</b> asignaturas</div><div>📝 <b>{c.tasks}</b> tareas pendientes</div><div>🧠 <b>{c.exams}</b> exámenes</div>
          <div>📢 <b>{c.announcements}</b> avisos importantes</div><div>📖 <b>{c.topics}</b> temas</div><div>📅 <b>{c.events}</b> eventos</div>
        </div>
      </div>
      <div className="card" style={{ marginBottom: 14 }}>
        <h2>Paso 4 · ¿Quieres ver todo en Notion Calendar? (opcional)</h2>
        {notionConnected() ? <p>🟢 Notion conectado.</p> : (
          <form action={connectNotion} className="form">
            <input type="hidden" name="back" value="/onboarding" />
            <p className="muted small">1) notion.so/profile/integrations → crea una integración interna y copia el token. 2) Comparte con ella una página de Notion (••• → Conexiones). 3) Pega abajo el token y la URL de esa página: se creará la base de datos «Asistente UNI», que Notion Calendar podrá mostrar.</p>
            <input type="password" name="token" placeholder="Token de la integración (ntn_… / secret_…)" autoComplete="off" />
            <input name="page" placeholder="URL de la página de Notion donde crear la base de datos" />
            <button className="btn">Conectar y sincronizar</button>
          </form>
        )}
      </div>
      <form action={finishOnboarding}><button className="btn">Ir al panel →</button></form>
    </>
  );
}
