import { getSetting } from "@/lib/db";
import { aiEnabled } from "@/lib/ai";
import { PageHead } from "@/components/ui";
import { saveSettings, wipeData, logout, saveNotifications, saveStudyConfig, disableLogin, enableLogin, resumeNow } from "../../actions";
import { authDisabled } from "@/lib/auth";
import { getPause } from "@/lib/pause";
import { PushButton } from "@/components/PushButton";
import { pushPublicKey, pushDevices } from "@/lib/push";
import { studyCfg } from "@/lib/studyplan";
import { NOTIFY_KINDS, notifyEnabled } from "@/lib/ingest";

export default async function Settings() {
  const noAuth = await authDisabled();
  return (
    <>
      <PageHead title="⚙️ Configuración" />
      <div className="grid g2">
        <div className="card"><h2>Estudio</h2>
          <form action={saveSettings} className="form"><label className="l">Horas de estudio disponibles por semana<input type="number" name="hours" min={1} max={80} defaultValue={getSetting("weekly_hours") ?? 12} /></label><div><button className="btn">Guardar</button></div></form></div>
        <div className="card"><h2>🗓️ Plan de estudio</h2>
          {(() => { const c = studyCfg(); return (
          <form action={saveStudyConfig} className="form">
            <label className="row" style={{ gap: 6 }}><input type="checkbox" name="gym_on" defaultChecked={c.gym.on} style={{ width: "auto" }} />Voy al gimnasio</label>
            <div className="row small" style={{ gap: 10 }}>{[[1, "L"], [2, "M"], [3, "X"], [4, "J"], [5, "V"], [6, "S"], [0, "D"]].map(([d, l]) => <label key={d} className="row" style={{ gap: 3 }}><input type="checkbox" name={"gym_d" + d} defaultChecked={c.gym.days.includes(d as number)} style={{ width: "auto" }} />{l}</label>)}</div>
            <div className="form inline"><label className="l">Gimnasio desde<input type="time" name="gym_start" defaultValue={c.gym.start} /></label><label className="l">hasta<input type="time" name="gym_end" defaultValue={c.gym.end} /></label></div>
            <div className="form inline"><label className="l">Días con clase de tarde: dejo de estudiar a las<input type="time" name="travel_start" defaultValue={c.travelStart} /></label></div>
            <label className="row" style={{ gap: 6 }}><input type="checkbox" name="library" defaultChecked={c.library} style={{ width: "auto" }} />Me quedo a estudiar en la biblioteca después de clase</label>
            <div className="form inline"><label className="l">Biblioteca hasta<input type="time" name="library_until" defaultValue={c.libraryUntil} /></label><label className="l">Vuelta a casa (min)<input type="number" name="home_min" min={0} max={120} defaultValue={c.homeMin} /></label></div>
            <div className="form inline"><label className="l">Comida (días sin clase) desde<input type="time" name="lunch_start" defaultValue={c.lunch.start} /></label><label className="l">hasta<input type="time" name="lunch_end" defaultValue={c.lunch.end} /></label></div>
            <div className="form inline"><label className="l">Cena desde<input type="time" name="dinner_start" defaultValue={c.dinner.start} /></label><label className="l">hasta<input type="time" name="dinner_end" defaultValue={c.dinner.end} /></label></div>
            <div className="form inline"><label className="l">Día empieza<input type="time" name="win_start" defaultValue={c.windowStart} /></label><label className="l">Día termina<input type="time" name="win_end" defaultValue={c.windowEnd} /></label></div>
            <div className="form inline"><label className="l">Sáb/dom: empiezo a las<input type="time" name="weekend_start" defaultValue={c.weekendStart} /></label><label className="l">Sáb/dom: termino a las<input type="time" name="weekend_end" defaultValue={c.weekendEnd} /></label></div>
            <div className="form inline"><label className="l">Sáb/dom: comida y descanso desde<input type="time" name="wb_start" defaultValue={c.weekendBreak.start} /></label><label className="l">hasta<input type="time" name="wb_end" defaultValue={c.weekendBreak.end} /></label></div>
            <div className="form inline"><label className="l">Máx. horas de estudio/día<input type="number" name="daily_h" min={1} max={12} defaultValue={c.dailyMaxMin / 60} /></label><label className="l">Duración de bloque (min)<input type="number" name="block_min" min={45} max={180} step={15} defaultValue={c.blockMin} /></label></div>
            <div><button className="btn">Guardar</button></div></form>); })()}</div>
        {getPause() && <div className="card"><h2>⏸️ {getPause()!.term}.º cuatrimestre en pausa</h2>
          <p className="small muted">Oculto salvo el horario. Se reactiva solo el <b>{getPause()!.until}</b> y te avisaré para que lo actualices desde UACloud.</p>
          <form action={resumeNow}><button className="btn ghost sm">Reactivar ahora</button></form></div>}
        <div className="card"><h2>🔐 Acceso a la web</h2>
          {noAuth ? (
            <form action={enableLogin} className="form"><p className="small muted">Ahora <b>no hay contraseña</b>: cualquiera con acceso a este Mac puede abrir la app. Puedes volver a protegerla:</p>
              <input type="password" name="password" placeholder="Nueva contraseña (mín. 10 caracteres)" autoComplete="new-password" /><div><button className="btn">Activar contraseña</button></div></form>
          ) : (
            <form action={disableLogin} className="form"><p className="small muted">Quitar la contraseña. Solo si el servidor escucha únicamente en este Mac.</p>
              <input type="password" name="password" placeholder="Tu contraseña actual" autoComplete="current-password" /><div><button className="btn danger">Quitar contraseña</button></div></form>
          )}</div>
        <div className="card" id="push"><h2>📱 Notificaciones en el móvil</h2>
          <p className="small muted">Los avisos de examen (3, 2 y 1 día antes) llegan también al móvil como notificación push. Hay que activarlas en cada dispositivo, desde la app instalada.</p>
          <PushButton publicKey={pushPublicKey()} devices={pushDevices()} /></div>
        <div className="card"><h2>🔔 Notificaciones</h2>
          <form action={saveNotifications} className="form">
            {Object.entries(NOTIFY_KINDS).map(([k, l]) => <label key={k} className="row" style={{ gap: 6 }}><input type="checkbox" name={k} defaultChecked={notifyEnabled(k)} style={{ width: "auto" }} />{l}</label>)}
            <label className="row" style={{ gap: 6 }}><input type="checkbox" name="mac" defaultChecked={getSetting("mac_notifications") !== "0"} style={{ width: "auto" }} />Notificación del sistema en el Mac (con el servidor encendido)</label>
            <div><button className="btn">Guardar</button></div></form></div>
        <div className="card"><h2>Privacidad y seguridad</h2>
          <ul className="small muted" style={{ paddingLeft: 18 }}>
            <li>Tu contraseña de UACloud <b>nunca</b> se pide ni se guarda.</li>
            <li>Tokens de Notion/Moodle cifrados con AES-256-GCM (clave en <code>.env.local</code>).</li>
            <li>Sesión en cookie httpOnly firmada; acceso protegido con tu contraseña de la app.</li>
            <li>IA: {aiEnabled() ? "activa. Solo se envía el texto del anuncio/documento a analizar (o un resumen de tus datos al preguntar)." : "desactivada (no se envía nada a terceros)."}</li>
          </ul>
          <form action={logout}><button className="btn ghost sm">Cerrar sesión</button></form></div>
        <div className="card" style={{ borderColor: "var(--red)" }}><h2>🗑️ Eliminar todos mis datos</h2>
          <p className="muted small">Borra asignaturas, tareas, exámenes, anuncios, documentos, enlaces y tokens guardados. No borra lo ya creado en Notion.</p>
          <form action={wipeData} className="form"><input name="confirm" placeholder="Escribe BORRAR" autoComplete="off" /><div><button className="btn danger">Eliminar todo</button></div></form></div>
      </div>
    </>
  );
}
