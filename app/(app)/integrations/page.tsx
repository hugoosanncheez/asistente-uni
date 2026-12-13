import { all, get, getSetting } from "@/lib/db";
import { notionConnected, notionTokenSet, syncPrefs, SYNC_KINDS } from "@/lib/notion";
import { moodleConnected } from "@/lib/moodle";
import { spotifyConnected, spotifyConfigured } from "@/lib/spotify";
import { googleCalendarConnected, googleCalendarConfigured, getUpcomingEvents } from "@/lib/google-calendar";
import { PageHead } from "@/components/ui";
import { importIcsAction, importContent, syncNow, connectMoodle, dropMoodle, connectNotion, dropNotion, saveKinds, connectSpotify, dropSpotify, connectGoogleCalendar, dropGoogleCalendar } from "../../actions";

const Status = ({ ok, on, off }: { ok: boolean; on: string; off: string }) => <span className={`pill ${ok ? "green" : ""}`}>{ok ? "🟢" : "⚪"} {ok ? on : off}</span>;

export default async function Integrations() {
  const subjects = all<any>("SELECT id,name FROM subjects WHERE hidden=0 ORDER BY name");
  const prefs = syncPrefs();
  const icsCount = get<any>("SELECT COUNT(*) c FROM events WHERE source LIKE 'ics%'")!.c;
  const log = all<any>("SELECT * FROM sync_log ORDER BY id DESC LIMIT 8");
  const last = getSetting("last_sync");
  const uaLast = get<any>("SELECT * FROM sync_log WHERE target='uacloud' ORDER BY id DESC LIMIT 1");
  const notion = notionConnected();
  const gcalEvents = googleCalendarConnected() ? await getUpcomingEvents(8).catch(() => []) : [];
  return (
    <>
      <PageHead title="🔗 Integraciones" sub={last ? `Última sincronización: ${new Date(last).toLocaleString("es-ES")}` : "Aún no se ha sincronizado"}>
        <form action={syncNow}><button className="btn">🔄 Sincronizar ahora</button></form>
      </PageHead>

      <div className="grid g3" style={{ marginBottom: 14 }}>
        <div className="card"><h3>UACloud</h3><Status ok={icsCount > 0} on="Datos importados (iCal)" off="Sin datos" /><p className="muted small">Sin API pública: importación del horario iCal oficial + pegado/subida de anuncios y documentos.</p>
          <p className="small" style={{ marginTop: 6 }}>🤖 Revisión automática (07:00 · 15:00 · 20:00): {uaLast ? <>{uaLast.ok ? "✅" : "⚠️"} {new Date(uaLast.at).toLocaleString("es-ES", { timeZone: "Europe/Madrid", dateStyle: "short", timeStyle: "short" })} · <span className="muted">{uaLast.message}</span></> : <span className="muted">todavía no se ha ejecutado</span>}</p></div>
        <div className="card"><h3>Notion</h3><Status ok={notion} on="Conectado" off={notionTokenSet() ? "Falta base de datos" : "No conectado"} /></div>
        <div className="card"><h3>Notion Calendar</h3><Status ok={notion && !!last} on="Sincronizado" off="Pendiente" /><p className="muted small">Se muestra al añadir la base «Asistente UNI» en Notion Calendar (Ajustes → Añadir base de datos de Notion).</p></div>
        <div className="card"><h3>🎧 Spotify</h3><Status ok={spotifyConnected()} on="Conectado" off="No conectado" /><p className="muted small">Barra "ahora suena" con controles en el Reloj.</p></div>
        <div className="card"><h3>📅 Google Calendar</h3><Status ok={googleCalendarConnected()} on="Conectado" off="No conectado" /><p className="muted small">Exporta tus clases, exámenes y tareas.</p></div>
      </div>

      <div className="grid g2">
        <div className="card">
          <h2>📅 UACloud · calendario / horario (iCal)</h2>
          <p className="muted small">UACloud → Horarios → Exportar iCal. Puedes reimportar cuando quieras: se detectan cambios y no se duplica nada (se identifica cada evento por su UID). Si tienes una URL .ics (p. ej. calendario de Moodle) se guarda y se sincroniza sola.</p>
          <form action={importIcsAction} className="form">
            <select name="mode"><option value="schedule">Es mi horario de clases</option><option value="calendar">Es un calendario (exámenes, entregas…)</option></select>
            <input type="file" name="file" accept=".ics,text/calendar" />
            <input name="url" placeholder="…o URL https del .ics (se sincroniza periódicamente)" />
            <div><button className="btn">Importar</button></div>
          </form>
        </div>

        <div className="card">
          <h2>📢 Anuncios, documentos y apuntes</h2>
          <p className="muted small">Pega el texto del profesor o sube un PDF/TXT. La IA extrae exámenes, fechas, tareas y temario, y guarda la cita literal como fuente.</p>
          <form action={importContent} className="form">
            <div className="row"><select name="kind" style={{ width: "auto" }}><option value="announcement">Anuncio / mensaje</option><option value="document">Documento / apuntes</option></select>
              <select name="subject_id" style={{ width: "auto" }}><option value="">Asignatura…</option>{subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
              <input type="date" name="date" style={{ width: "auto" }} title="Fecha de publicación" /></div>
            <input name="title" placeholder="Título (opcional)" /><textarea name="text" placeholder="Pega el texto aquí…" /><input type="file" name="file" accept=".pdf,.txt,.md" />
            <div><button className="btn">Analizar e importar</button></div>
          </form>
        </div>

        <div className="card">
          <h2>🎓 Moodle UA (servicios web oficiales)</h2>
          <Status ok={moodleConnected()} on="Conectado" off="No conectado" />
          <p className="muted small">Lectura de cursos, entregas, anuncios (foro de novedades) y archivos con tu token personal (Moodle → Preferencias → Seguridad → Claves de servicio). Depende de que la UA habilite el servicio web móvil; <b>no verificado contra el Moodle de la UA</b>.</p>
          {moodleConnected() ? <form action={dropMoodle}><button className="btn danger sm">Desconectar y borrar token</button></form> : (
            <form action={connectMoodle} className="form"><input name="url" placeholder="https://… (URL base de Moodle)" /><input type="password" name="token" placeholder="Token" autoComplete="off" /><div><button className="btn">Conectar</button></div></form>)}
        </div>

        <div className="card">
          <h2>🟣 Notion / Notion Calendar</h2>
          <Status ok={notion} on="Conectado" off="No conectado" />
          {notion ? (
            <>
              <p className="muted small">Sincronización bidireccional con la base de datos «Asistente UNI» (fecha, título y estado). Cada elemento lleva un UID único: no se duplica; lo eliminado se archiva.</p>
              <form action={saveKinds} className="form"><div className="row">
                {SYNC_KINDS.map((k) => <label key={k.key} className="row" style={{ gap: 4 }}><input type="checkbox" name={k.key} defaultChecked={prefs[k.key]} style={{ width: "auto" }} />{k.label}</label>)}</div>
                <div><button className="btn ghost sm">Guardar selección</button></div></form>
              <form action={dropNotion} style={{ marginTop: 8 }}><button className="btn danger sm">Desconectar Notion</button></form>
            </>
          ) : (
            <form action={connectNotion} className="form">
              <p className="muted small">notion.so/profile/integrations → integración interna → copia el token y comparte una página con ella. Indica esa página (se crea la base) o una base existente con propiedades Nombre (título), Fecha (fecha) y UID (texto).</p>
              <input type="password" name="token" placeholder="Token de integración" autoComplete="off" />
              <input name="page" placeholder="URL de la página donde crear la base de datos" />
              <input name="database" placeholder="…o URL de base de datos existente" />
              <div><button className="btn">Conectar</button></div>
            </form>)}
        </div>

        <div className="card">
          <h2>🎧 Spotify</h2>
          <Status ok={spotifyConnected()} on="Conectado" off="No conectado" />
          {!spotifyConfigured() ? (
            <p className="muted small">Falta configurar <code>SPOTIFY_CLIENT_ID</code> / <code>SPOTIFY_CLIENT_SECRET</code> en el servidor.</p>
          ) : spotifyConnected() ? (
            <>
              <p className="muted small">Se muestra una barra "ahora suena" con portada y controles (⏮ ⏯ ⏭) debajo del bloque "Ahora toca" en el Reloj. Si Spotify rechaza un control por no tener Premium, se avisa ahí mismo.</p>
              <form action={dropSpotify}><button className="btn danger sm">Desconectar Spotify</button></form>
            </>
          ) : (
            <>
              <p className="muted small">Conecta tu cuenta de Spotify para ver y controlar la reproducción desde el Reloj.</p>
              <form action={connectSpotify}><button className="btn">Conectar con Spotify</button></form>
            </>
          )}
        </div>

        <div className="card">
          <h2>📅 Google Calendar</h2>
          <Status ok={googleCalendarConnected()} on="Conectado" off="No conectado" />
          {!googleCalendarConfigured() ? (
            <p className="muted small">Falta configurar <code>GOOGLE_CALENDAR_CLIENT_ID</code> / <code>GOOGLE_CALENDAR_CLIENT_SECRET</code> en el servidor.</p>
          ) : googleCalendarConnected() ? (
            <>
              <p className="muted small">Tus clases, exámenes y tareas pendientes se exportan a tu calendario principal de Google (se crean, actualizan y borran solas al sincronizar, cada {`30`} min o con "Sincronizar ahora"). Las tareas y exámenes completados o eliminados desaparecen también de Google.</p>
              {gcalEvents.length ? (
                <div className="small" style={{ marginTop: 6 }}>
                  <p className="muted small" style={{ marginBottom: 4 }}>Próximos en tu Google Calendar:</p>
                  {gcalEvents.map((e) => (
                    <div key={e.id} style={{ marginBottom: 4 }}>
                      {e.allDay ? new Date(e.start).toLocaleDateString("es-ES") : new Date(e.start).toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short" })}
                      {" · "}<b>{e.title}</b>{e.location ? <span className="muted"> · {e.location}</span> : null}
                    </div>
                  ))}
                </div>
              ) : <p className="muted small">Sin próximos eventos todavía (sincroniza para exportar).</p>}
              <form action={dropGoogleCalendar} style={{ marginTop: 8 }}><button className="btn danger sm">Desconectar Google Calendar</button></form>
            </>
          ) : (
            <>
              <p className="muted small">Conecta tu cuenta de Google para exportar tus clases, exámenes y tareas a Google Calendar.</p>
              <form action={connectGoogleCalendar}><button className="btn">Conectar con Google</button></form>
            </>
          )}
        </div>
      </div>

      <div className="card" style={{ marginTop: 14 }}>
        <h3>Registro de sincronización</h3>
        {log.map((l) => <div className="small" key={l.id}>{l.ok ? "✅" : "⚠️"} {new Date(l.at).toLocaleString("es-ES")} · <b>{l.target}</b> · <span className="muted">{String(l.message).slice(0, 160)}</span></div>)}
        {!log.length && <div className="muted small">Sin actividad.</div>}
      </div>
    </>
  );
}
