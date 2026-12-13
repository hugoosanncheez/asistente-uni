import type { DatabaseSync, SQLInputValue } from "node:sqlite";
import path from "node:path";
import fs from "node:fs";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS subjects (
  id INTEGER PRIMARY KEY, uacloud_id TEXT UNIQUE, name TEXT NOT NULL, code TEXT, teacher TEXT, color TEXT,
  info TEXT, source TEXT DEFAULT 'manual', created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY, subject_id INTEGER REFERENCES subjects(id) ON DELETE SET NULL, title TEXT NOT NULL,
  description TEXT, due TEXT, priority INTEGER DEFAULT 2, status TEXT DEFAULT 'pending', est_minutes INTEGER,
  kind TEXT DEFAULT 'tarea', doc_url TEXT, uacloud_url TEXT, confidence TEXT DEFAULT 'confirmed',
  source TEXT DEFAULT 'manual', source_id TEXT, deleted INTEGER DEFAULT 0, created_at TEXT, updated_at TEXT,
  UNIQUE(source, source_id));
CREATE TABLE IF NOT EXISTS exams (
  id INTEGER PRIMARY KEY, subject_id INTEGER REFERENCES subjects(id) ON DELETE CASCADE, title TEXT,
  date TEXT, time TEXT, place TEXT, kind TEXT, confidence TEXT DEFAULT 'ai', conflict INTEGER DEFAULT 0,
  source TEXT DEFAULT 'manual', source_id TEXT, deleted INTEGER DEFAULT 0, created_at TEXT, updated_at TEXT,
  UNIQUE(source, source_id));
CREATE TABLE IF NOT EXISTS topics (
  id INTEGER PRIMARY KEY, subject_id INTEGER REFERENCES subjects(id) ON DELETE CASCADE, number INTEGER,
  title TEXT NOT NULL, status TEXT DEFAULT 'not_started', source TEXT DEFAULT 'manual', created_at TEXT, updated_at TEXT,
  UNIQUE(subject_id, number));
CREATE TABLE IF NOT EXISTS practices (
  id INTEGER PRIMARY KEY, subject_id INTEGER REFERENCES subjects(id) ON DELETE CASCADE, number INTEGER,
  title TEXT NOT NULL, status TEXT DEFAULT 'pending', created_at TEXT, updated_at TEXT,
  UNIQUE(subject_id, number));
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY, subject_id INTEGER REFERENCES subjects(id) ON DELETE SET NULL, kind TEXT DEFAULT 'class',
  title TEXT NOT NULL, start TEXT NOT NULL, end TEXT, place TEXT, description TEXT,
  source TEXT DEFAULT 'manual', source_id TEXT, deleted INTEGER DEFAULT 0, created_at TEXT, updated_at TEXT,
  UNIQUE(source, source_id));
CREATE TABLE IF NOT EXISTS announcements (
  id INTEGER PRIMARY KEY, subject_id INTEGER REFERENCES subjects(id) ON DELETE SET NULL, title TEXT NOT NULL,
  body TEXT, summary TEXT, category TEXT DEFAULT 'general', read INTEGER DEFAULT 0, published_at TEXT, url TEXT,
  source TEXT DEFAULT 'manual', source_id TEXT, created_at TEXT, updated_at TEXT, UNIQUE(source, source_id));
CREATE TABLE IF NOT EXISTS documents (
  id INTEGER PRIMARY KEY, subject_id INTEGER REFERENCES subjects(id) ON DELETE SET NULL, title TEXT NOT NULL,
  kind TEXT DEFAULT 'documento', text TEXT, url TEXT, source TEXT DEFAULT 'manual', source_id TEXT,
  created_at TEXT, updated_at TEXT, UNIQUE(source, source_id));
CREATE TABLE IF NOT EXISTS claims (
  id INTEGER PRIMARY KEY, subject_id INTEGER, exam_id INTEGER REFERENCES exams(id) ON DELETE CASCADE,
  kind TEXT NOT NULL, value TEXT NOT NULL, quote TEXT, src_type TEXT, src_id INTEGER, src_title TEXT,
  confidence TEXT DEFAULT 'ai', created_at TEXT);
CREATE TABLE IF NOT EXISTS changes (
  id INTEGER PRIMARY KEY, entity TEXT, entity_id INTEGER, subject_id INTEGER, label TEXT, field TEXT,
  old TEXT, new TEXT, at TEXT, seen INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY, kind TEXT, title TEXT, body TEXT, link TEXT, read INTEGER DEFAULT 0, created_at TEXT);
CREATE TABLE IF NOT EXISTS notion_links (
  uid TEXT PRIMARY KEY, page_id TEXT, hash TEXT, notion_edited TEXT, archived INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS grades (
  id INTEGER PRIMARY KEY, subject_id INTEGER REFERENCES subjects(id) ON DELETE CASCADE, exam_id INTEGER, label TEXT NOT NULL,
  weight REAL, grade REAL, max REAL DEFAULT 10, date TEXT, comment TEXT, kind TEXT DEFAULT 'manual', created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS push_subs (endpoint TEXT PRIMARY KEY, p256dh TEXT, auth TEXT, ua TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS parked (id INTEGER PRIMARY KEY, tbl TEXT, row TEXT);
CREATE TABLE IF NOT EXISTS reminders_sent (key TEXT PRIMARY KEY, at TEXT);
CREATE TABLE IF NOT EXISTS sync_log (id INTEGER PRIMARY KEY, target TEXT, at TEXT, ok INTEGER, message TEXT);
CREATE TABLE IF NOT EXISTS gcal_sync (entity TEXT NOT NULL, entity_id INTEGER NOT NULL, google_event_id TEXT NOT NULL, hash TEXT, updated_at TEXT, PRIMARY KEY(entity, entity_id));
`;

const g = globalThis as unknown as { __db?: DatabaseSync };

export function db(): DatabaseSync {
  if (g.__db) return g.__db;
  const { DatabaseSync } = process.getBuiltinModule("node:sqlite") as typeof import("node:sqlite");
  const file = process.env.DB_PATH ?? path.join(process.cwd(), "data", "app.db");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const d = new DatabaseSync(file);
  d.exec("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;");
  d.exec(SCHEMA);
  if (!(d.prepare("PRAGMA table_info(events)").all() as { name: string }[]).some((c) => c.name === "variant")) d.exec("ALTER TABLE events ADD COLUMN variant TEXT");
  if (!(d.prepare("PRAGMA table_info(tasks)").all() as { name: string }[]).some((c) => c.name === "daily_reminder")) d.exec("ALTER TABLE tasks ADD COLUMN daily_reminder TEXT");
  if (!(d.prepare("PRAGMA table_info(tasks)").all() as { name: string }[]).some((c) => c.name === "area")) d.exec("ALTER TABLE tasks ADD COLUMN area TEXT");
  if (!(d.prepare("PRAGMA table_info(tasks)").all() as { name: string }[]).some((c) => c.name === "auto_postpone")) d.exec("ALTER TABLE tasks ADD COLUMN auto_postpone INTEGER DEFAULT 0");
  for (const col of ["credits REAL", "final_grade REAL", "hidden INTEGER DEFAULT 0"]) if (!(d.prepare("PRAGMA table_info(subjects)").all() as { name: string }[]).some((c) => c.name === col.split(" ")[0])) d.exec(`ALTER TABLE subjects ADD COLUMN ${col}`);
  if (!(d.prepare("PRAGMA table_info(subjects)").all() as { name: string }[]).some((c) => c.name === "grp")) d.exec("ALTER TABLE subjects ADD COLUMN grp TEXT");
  if (!(d.prepare("PRAGMA table_info(subjects)").all() as { name: string }[]).some((c) => c.name === "term")) d.exec("ALTER TABLE subjects ADD COLUMN term INTEGER");
  if (!(d.prepare("PRAGMA table_info(subjects)").all() as { name: string }[]).some((c) => c.name === "has_practices")) d.exec("ALTER TABLE subjects ADD COLUMN has_practices INTEGER DEFAULT 0");
  g.__db = d;
  return d;
}

type Row = Record<string, any>;
export const all = <T = Row>(sql: string, ...p: SQLInputValue[]) => db().prepare(sql).all(...p) as unknown as T[];
export const get = <T = Row>(sql: string, ...p: SQLInputValue[]) => db().prepare(sql).get(...p) as unknown as T | undefined;
export const run = (sql: string, ...p: SQLInputValue[]) => {
  const r = db().prepare(sql).run(...p);
  return { id: Number(r.lastInsertRowid), changes: Number(r.changes) };
};

export const now = () => new Date().toISOString();
export const getSetting = (k: string) => get<{ value: string }>("SELECT value FROM settings WHERE key=?", k)?.value ?? null;
export const setSetting = (k: string, v: string | null) =>
  v === null ? run("DELETE FROM settings WHERE key=?", k) : run("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", k, v);

export function wipeAllData() {
  const d = db();
  d.exec("PRAGMA foreign_keys=OFF");
  for (const t of ["subjects","tasks","exams","topics","events","announcements","documents","claims","changes","notifications","notion_links","sync_log","grades"]) d.exec(`DELETE FROM ${t}`);
  for (const k of ["notion_token","notion_db","notion_last_pull","moodle_url","moodle_token","ics_url","last_sync","onboarded"]) setSetting(k, null);
  d.exec("PRAGMA foreign_keys=ON; VACUUM");
}
