if (!process.env.DB_PATH?.includes("smoke")) { console.error("Ejecuta con: npm test (usa una base de datos temporal)"); process.exit(2); }
import assert from "node:assert/strict";
import { all, get, getSetting, setSetting } from "@/lib/db";
import { encrypt } from "@/lib/crypto";
import { importIcs, ingestText, createSubject } from "@/lib/ingest";
import { buildAgenda, examTopics, studyPlan } from "@/lib/planner";
import { search } from "@/lib/search";
import { addDays, today } from "@/lib/dates";
import { syncNotion } from "@/lib/notion";

const d = (n: number) => addDays(today(), n).replace(/-/g, "");
const ics = (uid: string, sum: string, day: string, h: string) => `BEGIN:VEVENT\nUID:${uid}\nSUMMARY:${sum}\nDTSTART:${day}T${h}00\nDTEND:${day}T${+h.slice(0,2)+2}${h.slice(2)}00\nLOCATION:Aula 3\nEND:VEVENT\n`;
const cal = (...e: string[]) => `BEGIN:VCALENDAR\n${e.join("")}END:VCALENDAR`;

process.env.NO_OS_NOTIFY = "1"; process.env.NO_PUSH = "1";
(async () => {
  // 1) ICS: horario + reimportación sin duplicados + cambio de aula
  let r = importIcs(cal(ics("a1", "34012 - MARKETING (TE)", d(1), "0900"), ics("a2", "34013 - ECONOMIA (PR)", d(2), "1100")), "schedule");
  assert.equal(r.created, 2); assert.equal(all("SELECT * FROM subjects").length, 2);
  r = importIcs(cal(ics("a1", "34012 - MARKETING (TE)", d(1), "0900"), ics("a2", "34013 - ECONOMIA (PR)", d(2), "1100")), "schedule");
  assert.equal(r.created, 0, "reimportar no duplica"); assert.equal(all("SELECT * FROM events").length, 2);
  r = importIcs(cal(ics("a1", "34012 - MARKETING (TE)", d(1), "1000")), "schedule");
  assert.equal(r.changed, 1); assert.equal(r.removed, 1, "evento ausente -> eliminado");
  console.log("✓ ICS: sin duplicados, cambios y eliminaciones");

  // 2) Anuncio -> examen con temario + fuente
  const mk = all<any>("SELECT id FROM subjects WHERE name LIKE 'MARKETING%'")[0].id;
  const target = `${addDays(today(), 30).slice(8)}/${addDays(today(), 30).slice(5, 7)}`;
  let a = await ingestText({ kind: "announcement", subjectId: mk, title: "Examen", text: `El examen será el ${target} y entran los temas 1, 2, 3 y 4.` });
  let ex = all<any>("SELECT * FROM exams")[0];
  assert.ok(ex.date, "fecha detectada"); assert.deepEqual(examTopics(ex.id, mk).topics.map((t) => t.number), [1, 2, 3, 4]);
  assert.equal(ex.confidence, "ai"); assert.equal(all("SELECT * FROM claims WHERE exam_id=?", ex.id).filter((c: any) => c.src_type === "announcement").length > 0, true);
  console.log("✓ Examen detectado:", ex.date, "conf:", ex.confidence);

  // 3) Idempotencia
  await ingestText({ kind: "announcement", subjectId: mk, title: "Examen", text: `El examen será el ${target} y entran los temas 1, 2, 3 y 4.` });
  assert.equal(all("SELECT * FROM exams").length, 1); assert.equal(all("SELECT * FROM announcements").length, 1);

  // 4) Contradicción de temario + cambio de fecha
  await ingestText({ kind: "announcement", subjectId: mk, title: "Aviso 2", text: "El tema 4 no entra en el examen." });
  ex = all<any>("SELECT * FROM exams")[0];
  assert.equal(ex.conflict, 1); assert.equal(ex.confidence, "needs_review"); assert.deepEqual(examTopics(ex.id, mk).conflicts, [4]);
  const nd = addDays(today(), 33);
  await ingestText({ kind: "announcement", subjectId: mk, title: "Cambio", text: `Se cambia la fecha del examen al ${nd.slice(8)}/${nd.slice(5, 7)}.` });
  ex = all<any>("SELECT * FROM exams")[0];
  assert.equal(all("SELECT * FROM exams").length, 1); assert.equal(ex.date, nd);
  assert.ok(get("SELECT * FROM changes WHERE field='date'"), "cambio registrado");
  console.log("✓ Contradicción y cambio de fecha detectados");

  // 5) Tarea desde anuncio, agenda, búsqueda
  await ingestText({ kind: "announcement", subjectId: mk, title: "Práctica", text: `Hay que entregar la práctica 2 antes del ${addDays(today(), 1).slice(8)}/${addDays(today(), 1).slice(5, 7)}.` });
  assert.ok(all<any>("SELECT * FROM tasks").length >= 1);
  assert.ok(buildAgenda().length > 0); assert.ok(studyPlan(10).length > 0);
  assert.ok(search("examen marketing").some((h) => h.type === "Examen")); assert.ok(search("trabajos pendientes").length >= 0);
  assert.ok(search("tema 3 marketing").some((h) => h.type === "Tema"));
  console.log("✓ Agenda, plan y búsqueda");

  // 5b) Avisos de examen a 3/2/1 días: una sola vez y sin acumular
  {
    const { checkExamReminders } = await import("@/lib/reminders");
    const { createExam, addClaim, recomputeExam } = await import("@/lib/ingest");
    const sid = all<any>("SELECT id FROM subjects WHERE name LIKE 'ECONOMIA%'")[0].id;
    const id = createExam(sid, "Parcial"); addClaim(id, sid, "date", addDays(today(), 3), { type: "manual", id: null, title: "t" }, undefined, "confirmed"); recomputeExam(id);
    const n0 = all("SELECT 1 FROM notifications WHERE kind='reminder'").length;
    assert.equal(checkExamReminders(), 1); assert.equal(checkExamReminders(), 0, "no repite el aviso");
    addClaim(id, sid, "date", addDays(today(), 2), { type: "manual", id: null, title: "t2" }, undefined, "confirmed"); recomputeExam(id); // cambia de fecha: ahora faltan 2
    assert.equal(checkExamReminders(), 1, "aviso de 2 días tras mover la fecha");
    assert.equal(all("SELECT 1 FROM notifications WHERE kind='reminder'").length - n0, 2);
    console.log("✓ Avisos de examen 3/2/1 días");
  }

  // 5c) Notificaciones solo de exámenes + filtro de grupo
  {
    const { run: r2 } = await import("@/lib/db");
    assert.equal(all("SELECT 1 FROM notifications WHERE kind IN ('task','announcement','change')").length, 0, "solo notificaciones de examen por defecto");
    r2("UPDATE subjects SET grp='10' WHERE id=?", mk);
    const before = all("SELECT 1 FROM announcements").length;
    await ingestText({ kind: "announcement", subjectId: mk, title: "Otro grupo", text: "El grupo 11 tiene control el 30/12." });
    assert.equal(all("SELECT 1 FROM announcements").length, before, "se ignora el grupo 11");
    await ingestText({ kind: "announcement", subjectId: mk, title: "Mi grupo", text: "Los grupos 10 y 12 tienen clase en el aula 5." });
    assert.equal(all("SELECT 1 FROM announcements").length, before + 1, "se acepta si incluye el grupo 10");
    console.log("✓ Notificaciones solo de examen y filtro de grupo");
  }

  // 5d) Plan de estudio: respeta gimnasio, comidas y clases
  {
    const { buildStudyPlan, hhmm } = await import("@/lib/studyplan");
    const plan = buildStudyPlan(today());
    const toM = (t: string) => +t.slice(0, 2) * 60 + +t.slice(3, 5);
    let blocks = 0;
    for (const d of plan.days) for (const b of d.blocks) {
      blocks++;
      for (const f of d.fixed) assert.ok(toM(b.end) <= f.s || toM(b.start) >= f.e, `bloque ${b.start}-${b.end} choca con ${f.label} ${hhmm(f.s)}-${hhmm(f.e)}`);
      assert.ok(toM(b.start) >= 10 * 60 || !d.fixed.some((f) => f.kind === "gym") || toM(b.start) >= 10 * 60, "nada durante el gimnasio");
    }
    // día con clase a las 15:00: ningún bloque entre las 13:20 y la clase
    importIcs(`BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:t15\nDTSTART:${addDays(today(), 4).replace(/-/g, "")}T150000\nDTEND:${addDays(today(), 4).replace(/-/g, "")}T170000\nSUMMARY:MARKETING (34012)\\n Clase Teórica\nEND:VEVENT\nEND:VCALENDAR`, "schedule", "ics:t");
    const plan2 = buildStudyPlan(addDays(today(), 4)), dd = plan2.days.find((x) => x.date === addDays(today(), 4))!;
    assert.ok(dd.fixed.some((f) => f.label.startsWith("Comer y transporte")), "hay bloque de comida y transporte");
    for (const b of dd.blocks) assert.ok(toM(b.end) <= 13 * 60 + 20 || toM(b.start) >= 17 * 60, `bloque ${b.start}-${b.end} invade la comida/transporte`);
    assert.ok(dd.fixed.some((f) => f.kind === "trip"), "hay vuelta a casa");
    const trip = dd.fixed.find((f) => f.kind === "trip")!; for (const b of dd.blocks) assert.ok(toM(b.end) <= trip.s, "ningún bloque después de la vuelta a casa");
    // gimnasio solo de lunes a viernes: sábado y domingo sin gimnasio y con estudio desde las 8:00
    const { setSetting } = await import("@/lib/db");
    setSetting("study_cfg", JSON.stringify({ gym: { on: true, start: "08:00", end: "10:00", days: [1, 2, 3, 4, 5] } }));
    const pw = buildStudyPlan(addDays(today(), 7));
    const wk = pw.days.filter((x) => [0, 6].includes(new Date(x.date + "T00:00").getDay()));
    assert.ok(wk.length === 2 && wk.every((x) => !x.fixed.some((f) => f.kind === "gym")), "fin de semana sin gimnasio");
    assert.ok(pw.days.filter((x) => ![0, 6].includes(new Date(x.date + "T00:00").getDay())).every((x) => x.fixed.some((f) => f.kind === "gym")), "entre semana con gimnasio");
    assert.ok(wk.every((x) => x.blocks.every((b) => b.start >= "10:00")), "el fin de semana se empieza a estudiar a las 10:00");
    assert.ok(wk.every((x) => x.blocks.every((b) => b.end <= "13:00" || b.start >= "16:00") && x.blocks.every((b) => b.end <= "21:00")), "fin de semana: nada de 13 a 16 (comida y descanso) ni después de las 21:00");
    // no se estudia para un examen que ya habrá pasado
    const ex2 = all<any>("SELECT e.date, s.id sid FROM exams e JOIN subjects s ON s.id=e.subject_id WHERE e.deleted=0 AND e.date>=? ORDER BY e.date LIMIT 1", today())[0];
    if (ex2) { const plan3 = buildStudyPlan(ex2.date); for (const d of plan3.days) for (const b of d.blocks) if (b.subjectId === ex2.sid && d.date > ex2.date) assert.ok(!/ en \d+ d$/.test(b.why) || !b.why.includes("Examen"), "bloque tras el examen sigue preparando ese examen: " + b.why); }
    // el día antes de un examen se estudia su temario, no una tarea que vence después
    {
      const { run: r5 } = await import("@/lib/db"); const { createExam: ce5, addClaim: ac5, recomputeExam: rc5, upsertTask: ut5, ensureTopic: et5 } = await import("@/lib/ingest");
      const sidX = all<any>("SELECT id FROM subjects WHERE name LIKE 'MARKETING%'")[0].id, dEx = addDays(today(), 1);
      et5(sidX, 91, "Tema de examen mañana"); const exX = ce5(sidX, "Control X"); ac5(exX, sidX, "date", dEx, { type: "manual", id: null, title: "t" }, undefined, "confirmed"); ac5(exX, sidX, "topic_in", "91", { type: "manual", id: null, title: "t" }, undefined, "confirmed"); rc5(exX);
      ut5("manual", "tarea-posterior", { subject_id: sidX, title: "Tarea posterior al examen", due: addDays(today(), 2) });
      const pl = buildStudyPlan(today());
      const hoy = pl.days.find((x) => x.date === today())!.blocks.filter((b) => b.subjectId === sidX);
      for (const b of hoy) assert.ok(!b.what.startsWith("Tarea:"), "la víspera del examen no se estudia la tarea posterior: " + b.what);
      void r5;
    }
    assert.ok(blocks > 0, "hay bloques de estudio"); assert.ok(plan.studyMinutes <= plan.freeMinutes);
    console.log("✓ Plan de estudio:", blocks, "bloques,", plan.studyMinutes, "min");
  }

  // 5e) Calendario oficial de exámenes: entra como exámenes, sin pisar controles y con avisos
  {
    const { officialExamsImported } = await import("@/lib/reminders");
    assert.equal(officialExamsImported(), false);
    const eco = all<any>("SELECT id FROM subjects WHERE name LIKE 'ECONOMIA%'")[0].id, before = all("SELECT 1 FROM exams WHERE deleted=0").length;
    const cal2 = `BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:x1\nDTSTART:${addDays(today(), 40).replace(/-/g, "")}T090000\nDTEND:${addDays(today(), 40).replace(/-/g, "")}T110000\nLOCATION:Aula 9\nCATEGORIES:examenesalu\nSUMMARY:ECONOMIA (34013)\\n Examen final\nEND:VEVENT\nEND:VCALENDAR`;
    importIcs(cal2, "calendar", "ics:calendario_examenesalu.ics");
    const ex = all<any>("SELECT * FROM exams WHERE subject_id=? AND date=?", eco, addDays(today(), 40))[0];
    if (!ex || ex.time !== "09:00") console.log("DEBUG", ex, all("SELECT subject_id,kind,date,time,place,confidence FROM exams"), all("SELECT kind,value,src_type FROM claims WHERE src_type LIKE 'ics:%'"));
    assert.ok(ex && ex.time === "09:00" && ex.place === "Aula 9" && ex.confidence === "confirmed", "examen oficial importado como confirmado");
    assert.equal(all("SELECT 1 FROM exams WHERE deleted=0").length, before + 1);
    importIcs(cal2, "calendar", "ics:calendario_examenesalu.ics"); // idempotente
    assert.equal(all("SELECT 1 FROM exams WHERE deleted=0").length, before + 1, "reimportar no duplica");
    assert.equal(officialExamsImported(), true);
    console.log("✓ Calendario oficial de exámenes");
  }

  // 5f) Notas: fórmula de Matemáticas I y media ponderada
  {
    const { summarize } = await import("@/lib/grades");
    const R = (label: string, grade: number | null, weight: number | null = null) => ({ id: 0, subject_id: 0, exam_id: null, label, weight, grade, max: 10, date: null, comment: null, kind: "manual" });
    const m = summarize("22000", [R("Primer examen (N1)", 6), R("Examen final (N2)", null)]);
    assert.ok(Math.abs((m.current ?? 0) - 3) < 1e-9, "N1=6, N2 sin hacer cuenta 0 -> máx(3, 1,2) = 3"); assert.ok(m.need && m.need.includes("4"), "necesita ~4 en el final: " + m.need);
    const f = summarize("22000", [R("Primer examen (N1)", 4), R("Examen final (N2)", 8)]); assert.ok(Math.abs((f.current ?? 0) - 7.2) < 1e-9, "máx(6 ; 7,2)=7,2"); assert.equal(f.passed, true);
    const mi = summarize("22001", [R("Controles y experimentos", 8, 30), R("Primer parcial", 6, 35), R("Segundo parcial (enero)", null, 35)]);
    assert.ok(Math.abs((mi.current ?? 0) - (8 * 30 + 6 * 35) / 65) < 1e-9, "media ponderada de lo evaluado"); assert.ok(mi.need, "dice qué necesita en el 2.º parcial");
    // Reglas de las guías: Márketing (final < 4 -> máx 4,5), Derecho (final < 4 -> nota = final), Operaciones (continua < 4 -> 4,9)
    const mk = summarize("22002", [R("Entrega de práctica (práctica 8)", 10, 25), R("Participación en clases prácticas", 10, 10), R("Resolución de práctica (práctica 7)", 10, 15), R("Examen final (test)", 3, 50)]);
    assert.ok(Math.abs((mk.current ?? 0) - 4.5) < 1e-9 && mk.applied.length === 1, "Márketing: tope 4,5 con final < 4 (media 6,5): " + mk.current);
    const de = summarize("22004", [R("Pruebas prácticas (supuesto práctico)", 10, 25), R("Control (lecciones 1-5 de la parte general)", 10, 25), R("Examen final (test)", 3, 50)]);
    assert.ok(Math.abs((de.current ?? 0) - 3) < 1e-9, "Derecho: con final < 4 la nota es la del final: " + de.current);
    const op = summarize("22008", [R("Prueba escrita 1 (unidades 1-3)", 2, 30), R("Prueba escrita 2", 3, 30), R("Examen final", 10, 40)]);
    assert.ok((op.current ?? 99) <= 4.9 && op.applied.length === 1, "Operaciones: continua < 4 -> máx 4,9: " + op.current);
    const ok = summarize("22009", [R("Asistencia y participación", 8, 10), R("Examen primera parte (temas 1-3)", 6, 45), R("Examen segunda parte (temas 4-6)", 7, 45)]);
    assert.ok(Math.abs((ok.current ?? 0) - (0.8 + 2.7 + 3.15)) < 1e-9 && ok.passed === true, "Estadística: media simple si todo ≥ 4: " + ok.current);
    console.log("✓ Notas:", m.need, "|", mi.need);
  }

  // 5g) Mi horario 15-21: se ignoran anuncios/exámenes que solo hablan de horas fuera
  {
    const { outsideSchedule } = await import("@/lib/ingest");
    assert.equal(outsideSchedule("El examen será el lunes 9 de noviembre a las 13:00 horas"), true);
    assert.equal(outsideSchedule("Control mañana a las 15 horas"), false);
    assert.equal(outsideSchedule("El examen se realizará el miércoles día 28 de octubre a las 17'00h"), false);
    assert.equal(outsideSchedule("Conferencia a las 12:00 h en el aula magna"), true);
    assert.equal(outsideSchedule("Pago de tasas hasta el 15 de octubre"), false, "sin horas no se filtra");
    // un examen fuera de horario no se crea, pero si ya está guardado se sigue actualizando
    const { createSubject: cs, createExam: ce, applyExtraction: ax } = await import("@/lib/ingest");
    const sidH = cs("ASIGNATURA HORARIO", { code: "99998" });
    const x = (place: string) => ax({ category: "important", summary: "", tasks: [], syllabus: [], by: "local",
      exams: [{ kind: "Primer examen", date: addDays(today(), 20), time: "13:00", place, topics_in: [], topics_out: [], quote: "q" }] },
      { subjectId: sidH, src: { type: "announcement", id: null, title: "t" } });
    assert.equal(x("A1").exams, 0, "examen nuevo a las 13:00: no se crea");
    const exH = ce(sidH, "Primer examen");
    assert.equal(x("A2").exams, 1, "examen ya guardado a las 13:00: se actualiza");
    assert.equal(get<any>("SELECT place FROM exams WHERE id=?", exH)!.place, "A2");
    console.log("✓ Filtro de horario 15-21");
  }

  // 5h) Pausa del 2.º cuatrimestre: se aparca todo salvo el horario y se restaura igual
  {
    const { pauseTerm, resumeTerm, checkResume } = await import("@/lib/pause");
    const { createSubject: cs, createExam: ce, addClaim: ac, recomputeExam: rc, upsertTask: ut, upsertEvent: ue, upsertAnnouncement: ua } = await import("@/lib/ingest");
    const { run: r3 } = await import("@/lib/db");
    const sid2 = cs("ASIGNATURA 2C", { code: "99999" }); r3("UPDATE subjects SET term=2 WHERE id=?", sid2);
    const ex9 = ce(sid2, "Final"); ac(ex9, sid2, "date", addDays(today(), 200), { type: "manual", id: null, title: "t" }, undefined, "confirmed"); rc(ex9);
    ut("manual", "t2c", { subject_id: sid2, title: "Tarea 2C", due: addDays(today(), 100) }); ua("manual", "a2c", { subject_id: sid2, title: "Anuncio 2C", body: "x" });
    ue("ics", "c2c", { subject_id: sid2, kind: "class", title: "Clase 2C", start: addDays(today(), 150) + "T16:00" }); ue("manual", "e2c", { subject_id: sid2, kind: "event", title: "Evento 2C", start: addDays(today(), 150) + "T10:00" });
    const cnt = (t: string) => all(`SELECT 1 FROM ${t} WHERE subject_id=?`, sid2).length;
    pauseTerm(2, addDays(today(), 30));
    assert.deepEqual(["exams", "tasks", "announcements"].map(cnt), [0, 0, 0], "lo del 2.º cuatrimestre queda aparcado");
    assert.equal(all("SELECT 1 FROM events WHERE subject_id=? AND kind='class'", sid2).length, 1, "las clases (horario) se quedan");
    assert.equal(all("SELECT 1 FROM events WHERE subject_id=? AND kind!='class'", sid2).length, 0);
    assert.equal(all("SELECT 1 FROM subjects WHERE hidden=0 AND id=?", sid2).length, 0, "asignatura oculta");
    assert.equal(ut("manual", "t2c-bis", { subject_id: sid2, title: "Otra 2C", due: addDays(today(), 100) }).id, 0, "no se registran cosas nuevas del cuatrimestre en pausa");
    assert.equal(checkResume(), false, "antes de la fecha no se reactiva");
    const rr = resumeTerm();
    assert.ok(rr.restored >= 4 && cnt("exams") === 1 && cnt("tasks") === 1 && cnt("announcements") === 1, "restaura todo con los mismos datos");
    assert.equal(get<any>("SELECT id FROM exams WHERE subject_id=?", sid2)!.id, ex9, "mismo id de examen");
    pauseTerm(2, addDays(today(), -1)); assert.equal(checkResume(), true, "llegada la fecha se reactiva sola");
    assert.ok(all("SELECT 1 FROM notifications WHERE kind='system'").length >= 1, "y avisa al usuario");
    console.log("✓ Pausa y reactivación del 2.º cuatrimestre");
  }

  // 5i) Push al móvil: suscripciones y envío (sin enviar de verdad en pruebas)
  {
    const { saveSubscription, removeSubscription, pushDevices, sendPush } = await import("@/lib/push");
    assert.equal(pushDevices(), 0);
    saveSubscription({ endpoint: "https://push.example/abc", keys: { p256dh: "k", auth: "a" } }, "iPhone");
    saveSubscription({ endpoint: "https://push.example/abc", keys: { p256dh: "k2", auth: "a2" } }, "iPhone"); // mismo dispositivo: no duplica
    assert.equal(pushDevices(), 1, "un dispositivo");
    assert.equal(await sendPush("t", "b"), 0, "en pruebas no se envía");
    removeSubscription("https://push.example/abc"); assert.equal(pushDevices(), 0);
    console.log("✓ Suscripciones push");
  }

  // 5j) Avisos de clase a 60/30/10 min
  {
    const { checkClassReminders } = await import("@/lib/reminders");
    const { upsertEvent: ue2 } = await import("@/lib/ingest");
    const d0 = new Date(2031, 2, 3, 8, 0), ymdT = "2031-03-03"; // fecha ficticia
    const sid3 = all<any>("SELECT id FROM subjects LIMIT 1")[0].id;
    ue2("ics", "c-aviso-1", { subject_id: sid3, kind: "class", title: "Clase de prueba A", start: ymdT + "T15:00", end: ymdT + "T17:00", place: "Aula 1", variant: "theory" });
    ue2("ics", "c-aviso-2", { subject_id: sid3, kind: "class", title: "Clase de prueba B (seguida)", start: ymdT + "T17:00", end: ymdT + "T19:00", place: "Aula 2", variant: "practice" });
    const at = (h: number, m: number) => new Date(2031, 2, 3, h, m);
    assert.equal(checkClassReminders(at(13, 0)), 0, "a 2 h no se avisa");
    assert.equal(checkClassReminders(at(14, 0)), 1, "1 hora antes");
    assert.equal(checkClassReminders(at(14, 5)), 0, "no se repite");
    assert.equal(checkClassReminders(at(14, 30)), 1, "30 min antes");
    assert.equal(checkClassReminders(at(14, 50)), 1, "10 min antes");
    assert.equal(checkClassReminders(at(14, 59)), 0, "ya enviado");
    assert.equal(checkClassReminders(at(16, 0)), 0, "la clase seguida no avisa a 60 min");
    assert.equal(checkClassReminders(at(16, 50)), 1, "la clase seguida avisa solo a 10 min");
    assert.equal(checkClassReminders(at(15, 30)), 0, "no avisa de una clase que ya empezó");
    void d0;
    console.log("✓ Avisos de clase 60/30/10");
  }

  // 5k) Recordatorio diario de tareas
  {
    const { checkTaskReminders } = await import("@/lib/reminders");
    const { run: r6 } = await import("@/lib/db"); const { upsertTask: ut6 } = await import("@/lib/ingest");
    const tid = ut6("manual", "diaria", { subject_id: null, title: "Resúmenes (diaria)", due: "2031-03-08" }).id; r6("UPDATE tasks SET daily_reminder='10:00' WHERE id=?", tid);
    const at = (d: number, h: number, m: number) => new Date(2031, 2, d, h, m);
    assert.equal(checkTaskReminders(at(3, 9, 59)), 0, "antes de la hora no avisa");
    assert.equal(checkTaskReminders(at(3, 10, 0)), 1, "a su hora avisa"); assert.equal(checkTaskReminders(at(3, 10, 5)), 0, "una sola vez al día");
    assert.equal(checkTaskReminders(at(4, 10, 0)), 1, "al día siguiente vuelve a avisar"); assert.equal(checkTaskReminders(at(5, 22, 0)), 0, "pasadas las 21:00 no avisa");
    assert.equal(checkTaskReminders(at(8, 12, 0)), 1, "el día de la fecha límite avisa");
    assert.equal(checkTaskReminders(at(9, 10, 0)), 0, "pasada la fecha límite deja de avisar");
    r6("UPDATE tasks SET status='done' WHERE id=?", tid); assert.equal(checkTaskReminders(at(7, 10, 0)), 0, "completada: no avisa");
    console.log("✓ Recordatorio diario de tareas");
  }

  // 6) Notion simulado: sin duplicados, update, archivado, pull
  const pages = new Map<string, any>(); let seq = 0, calls: string[] = [];
  (globalThis as any).fetch = async (url: string, init: any) => {
    const u = new URL(url), body = init?.body ? JSON.parse(init.body) : {}; const m = init?.method ?? "GET"; calls.push(`${m} ${u.pathname}`);
    const ok = (j: any) => ({ ok: true, status: 200, headers: new Headers(), json: async () => j, text: async () => "" });
    if (m === "POST" && u.pathname === "/v1/pages") { const id = "p" + ++seq; const p = { id, archived: false, properties: body.properties, last_edited_time: new Date().toISOString() }; pages.set(id, p); return ok(p); }
    if (m === "PATCH" && u.pathname.startsWith("/v1/databases/")) return ok({ id: "db1" });
    if (m === "PATCH") { const p = pages.get(u.pathname.split("/").pop()!)!; Object.assign(p, { properties: body.properties ?? p.properties, archived: body.archived ?? p.archived, last_edited_time: new Date(Date.now() + 1000 * ++seq).toISOString() }); return ok(p); }
    if (u.pathname.endsWith("/query")) { const uid = body.filter?.rich_text?.equals; const res = [...pages.values()].filter((p) => (!uid || p.properties.UID.rich_text[0]?.text.content === uid)).map((p) => ({ ...p, properties: { ...p.properties, UID: { rich_text: [{ plain_text: p.properties.UID.rich_text[0]?.text.content }] }, Nombre: { title: [{ plain_text: p.properties.Nombre.title[0].text.content }] }, Fecha: { date: { start: p.properties.Fecha.date.start.replace(":00", "") } } } })); return ok({ results: res, has_more: false }); }
    throw new Error("fetch no simulado " + m + u);
  };
  setSetting("notion_token", encrypt("secret_x")); setSetting("notion_db", "db1");
  const s1 = await syncNotion(); const n1 = pages.size; assert.ok(n1 >= 2);
  const s2 = await syncNotion(); assert.equal(pages.size, n1, "segunda sync no duplica"); assert.equal(s2.pushed.created, 0); assert.equal(s2.pushed.updated, 0);
  // cambio en la app -> update (no create)
  const ex2 = all<any>("SELECT * FROM exams")[0];
  const { addClaim, recomputeExam } = await import("@/lib/ingest");
  addClaim(ex2.id, ex2.subject_id, "date", addDays(today(), 40), { type: "manual", id: null, title: "x" }, undefined, "confirmed"); recomputeExam(ex2.id);
  const s3 = await syncNotion(); assert.equal(s3.pushed.updated, 1); assert.equal(pages.size, n1);
  // cambio en Notion -> app
  const pg = [...pages.values()].find((p) => p.properties.UID.rich_text[0].text.content === `exam:${ex2.id}`)!;
  pg.properties.Fecha = { date: { start: addDays(today(), 50) } }; pg.last_edited_time = new Date(Date.now() + 3_600_000).toISOString();
  const s4 = await syncNotion(); assert.equal(s4.pulled.applied, 1); assert.equal(all<any>("SELECT date FROM exams WHERE id=?", ex2.id)[0].date, addDays(today(), 50));
  // eliminado en la app -> archivado en Notion
  (await import("@/lib/db")).run("UPDATE exams SET deleted=1 WHERE id=?", ex2.id);
  const s5 = await syncNotion(); assert.equal(s5.pushed.archived, 1); assert.equal(pg.archived, true);
  console.log("✓ Notion: sin duplicados, update, pull, archivado", JSON.stringify({ s1: s1.pushed, s3: s3.pushed, s4: s4.pulled, s5: s5.pushed }));
  assert.equal(getSetting("notion_token")!.startsWith("v1."), true);
  console.log("TODO OK");
})().catch((e) => { console.error("FALLO:", e); process.exit(1); });
void createSubject;
