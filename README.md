# 🎓 Asistente UNI

Panel personal para organizar la universidad: exámenes, tareas, temario, anuncios, horario y calendario,
con IA que extrae información de textos de profesores y sincronización bidireccional con Notion / Notion Calendar.

Pensado originalmente para la Universidad de Alicante (UACloud), pero funciona sin UACloud: el horario y las
clases se pueden importar desde cualquier calendario en formato iCal (.ics), y el resto de datos (asignaturas,
tareas, anuncios) se añaden a mano o pegando texto.

## Instalación

Requisitos: Node 20+ (o superior) y npm.

```bash
git clone <url-de-este-repo>
cd asistente-uni
npm install
npm run setup        # genera .env.local con claves aleatorias (una vez)
npm run vapid        # opcional: claves para las notificaciones push del navegador
npm run dev           # http://localhost:3000  (primer acceso: crea tu contraseña)
```

`npm run demo` carga datos de ejemplo para probar la interfaz (se pueden borrar después en Configuración →
Eliminar todos mis datos). `npm test` corre una prueba de humo rápida.

## Variables de entorno (`.env.local`)

`npm run setup` genera `APP_SECRET` y `ENCRYPTION_KEY` aleatorios automáticamente. El resto es opcional:

| Variable | Para qué | Cómo conseguirla |
|---|---|---|
| `APP_SECRET` | Firma la cookie de sesión | Generada por `npm run setup` |
| `ENCRYPTION_KEY` | Cifra los tokens de Notion/Moodle guardados | Generada por `npm run setup` |
| `ANTHROPIC_API_KEY` | Activa la IA que lee anuncios/exámenes y el asistente de chat | https://console.anthropic.com |
| `ANTHROPIC_MODEL` | Modelo a usar (por defecto `claude-sonnet-5-5`) | — |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` | Notificaciones push en el navegador | Generadas por `npm run vapid` |
| `NOTION_API_KEY` / credenciales de Notion/Moodle | Sincronización opcional | Se configuran desde la app, en Integraciones (se guardan cifradas, no hace falta ponerlas aquí) |
| `GOOGLE_CALENDAR_CLIENT_ID` / `GOOGLE_CALENDAR_CLIENT_SECRET` | Conectar Google Calendar | https://console.cloud.google.com (crear credenciales OAuth) |
| `SPOTIFY_CLIENT_ID` / `SPOTIFY_CLIENT_SECRET` | Reproductor de Spotify en la app | https://developer.spotify.com/dashboard |

Sin `ANTHROPIC_API_KEY` la app funciona igual, solo sin la parte de IA.

## Qué hay que personalizar

Cada persona tiene su propia carrera y asignaturas, así que antes de usarlo de verdad conviene revisar:

- **Asignaturas**: se crean desde la app (Configuración / onboarding) o importando el horario en iCal. No hace
  falta tocar código para añadir las tuyas.
- **`lib/grades.ts`** (`SCHEMES`): tiene las ponderaciones de evaluación de las asignaturas de 1º de ADE en la
  Universidad de Alicante (curso 2026-27), con sus códigos oficiales de guía docente. Es específico de esa
  carrera/universidad — si estudias otra cosa, estas reglas no te van a servir tal cual: puedes dejarlas vacías
  (el cálculo de nota media simplemente no se mostrará) o sustituirlas por las ponderaciones de tus propias
  asignaturas.
- **`lib/moodle.ts`** / integración con Moodle UA: usa los servicios web oficiales de la Universidad de Alicante;
  con otra universidad no funcionará sin adaptar la URL del Moodle.
- La carpeta `scripts/` incluye además algunas herramientas internas de importación (`import-*.ts`, `cambios-*.ts`,
  `notion-*.ts`, `plan-mates-micro.ts`, `temario-mates-39.ts`) que se usaron para cargar datos de una persona y
  asignaturas concretas; no son necesarias para una instalación nueva y no están pensadas para reutilizarse tal
  cual.

## Qué es posible y qué no (resultado de la investigación)
| Fuente | Estado |
|---|---|
| UACloud | Sin API pública ni OAuth. Credenciales personales e intransferibles + 2FA → **no se guarda la contraseña ni se automatiza el login**. Vías usadas: exportación **iCal oficial** (Horarios), y pegado/subida de anuncios y PDFs. |
| Moodle UA | Servicios web oficiales con token personal (cursos, entregas, novedades, archivos). Implementado pero **no verificado contra el Moodle real de la UA**. |
| Notion API | Estable. Base de datos «Asistente UNI» como intermediaria (UID único por elemento). |
| Notion Calendar | No tiene API: muestra bases de datos de Notion con propiedad Fecha. Editar fechas allí se detecta en la siguiente sincronización. |

## Sincronización y duplicados
- Cada elemento tiene `source + source_id` (UID de iCal, id de Moodle o hash) con índice único: reimportar actualiza, no duplica.
- Notion: tabla `notion_links (uid → page_id, hash, last_edited)`. Push solo si cambia el hash; si se pierde el enlace se busca por la propiedad UID antes de crear. Lo eliminado se **archiva**.
- Pull: si la página cambió en Notion desde el último push, se aplica (fecha/título/estado) y se registra el cambio. Conflicto simultáneo: gana Notion.

## Seguridad
Contraseña de la app con scrypt; sesión en cookie httpOnly firmada (HMAC); tokens de Notion/Moodle cifrados con AES-256-GCM
(`ENCRYPTION_KEY` en `.env.local`); secretos solo en servidor; botones para desconectar y para borrar todos los datos.
A la IA solo se envía el texto a analizar (o un resumen de tus datos al preguntar al asistente).
