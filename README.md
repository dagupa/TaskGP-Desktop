# TaskGP WebApp Portable (Sin instalación)

Archivo único autocontenido: **`TaskGP.html`**. No requiere instalación ni servidor; ábrelo con doble clic en Chrome, Edge o Firefox en cualquier ordenador.

## Funcionalidades incluidas (paridad con Android)

- **Vistas inteligentes, Etiquetas y Vistas guardadas:** _Mi día_ (incluye vencimiento hoy), _Importante_, _Planeado_ (agrupado por fechas), _Todas_, etiquetas con color y vistas guardadas filtrables por lista/etiqueta/prioridad/fecha y búsqueda global.
- **Listas:** 17 colores + selector personalizado, 18 iconos, edición/borrado y reordenación arrastrando.
- **Tareas, pasos y adjuntos:** prioridad (`Ninguna/Baja/Media/Alta`), arrastrar para reordenar, sección colapsable de _Completadas_, sonido al completar, _Deshacer_, pasos, notas, adjuntos en IndexedDB con hash SHA-256 (archivos, imágenes y captura con cámara web) y botón **Añadir a Google Calendar**.
- **Recordatorios, repetición y Resumen diario:** notificaciones del navegador y reglas avanzadas (`EVERY:N:UNIT`, `LAST_DAY_OF_MONTH`, `DAYS:...`, `|UNTIL:`, `|MAX:`, repetir desde completado y enlace `repeatSourceId`). **Importante:** las notificaciones del navegador solo funcionan mientras la app esté abierta o instalada y con el permiso concedido (no se disparan con el navegador cerrado).
- **Configuración, Ayuda y Acerca de:** tema (Sistema / Claro / Oscuro), sonido, resumen diario, estado de almacenamiento persistente (`navigator.storage.persist()`), sincronización automática (`Off / 15 min / 1 h / 6 h`) y estado de la última sincronización.
- **Syncthing e Importar:** protocolo v2 completo compatible con Android (HLC, snapshots completos e incrementales desde `last_full_export_at`, purga de tombstones a 30 días, poda `stale` con `pending_ghost_prune`, y sincronización de binarios en `attachments/` por SHA-256) en Chrome/Edge (`📁 Carpeta` + `🔄 Sync`) e importación de JSON/CSV de Microsoft To Do o snapshots v1/v2.

## Persistencia en IndexedDB (`taskgp_db`)

- Los datos se almacenan en **IndexedDB** (`taskgp_db`, esquema versionado en `DB_MIGRATIONS`), con stores `lists`, `tasks`, `steps`, `attachments_meta` y `meta`. Los blobs de adjuntos permanecen en `taskgp_attachments_db`.
- `saveState()` aplica seguimiento por entidad (debounce de 300 ms y volcado inmediato en `visibilitychange`, `pagehide` y `beforeunload`) escribiendo solo los registros modificados en una única transacción.
- **Migración automática desde `localStorage`**: si existe `taskgp_web_v1` y `taskgp_db` no tiene marca `migration_v1`, migra todo, verifica recuentos y conserva una copia en `taskgp_web_v1_backup_<timestamp>`. Si IndexedDB no está disponible, cae automáticamente a `localStorage`.
- **Varias pestañas**: `BroadcastChannel("taskgp")` y `onversionchange` muestran un aviso para recargar en vez de sobrescribir cambios.

## Desarrollo, PWA y build (sin dependencias de runtime)

`TaskGP.html` y `desktop/pwa/` son artefactos **generados** a partir de `src/`. No los edites a mano.

```
desktop/
├── TaskGP.html          # Salida única portable (abrir con doble clic en file://)
├── pwa/                 # Salida PWA lista para servir por HTTPS o localhost
│   ├── index.html
│   ├── manifest.webmanifest
│   ├── sw.js            # Cache-first del shell con versión derivada por hash
│   └── icons/
├── package.json         # Scripts npm (sin dependencias de runtime; Node >= 18)
├── scripts/
│   ├── build-web.mjs    # Genera TaskGP.html y desktop/pwa/
│   └── generate-icons.ps1 # Genera los PNG 192/512 (normales y maskable) desde icono/icono.jpg
├── src/
│   ├── template.html
│   ├── styles.css
│   ├── manifest.webmanifest
│   ├── sw.js
│   ├── icons/
│   └── js/              # Módulos clásicos en orden fijo (util, hlc, storage, state, repeat, tasks, reminders, render, sync-core, sync-fs, sync, importers, ui, main)
└── tests/
    ├── fixtures/functions.txt
    ├── web-regression.test.mjs
    ├── storage.test.mjs
    ├── hlc.test.mjs
    ├── repeat.test.mjs
    └── sync.test.mjs
```

### Flujo de trabajo

1. Edita los archivos en `desktop/src/` (si cambias `icono/icono.jpg`, regenera los iconos con `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/generate-icons.ps1`).
2. Regenera y verifica desde `desktop/`:
   - `npm run build` — genera `desktop/TaskGP.html` y `desktop/pwa/`
   - `npm run build:check` — comprueba que ambos artefactos coinciden con `src/`
   - `npm test` — ejecuta `node --test tests/*.test.mjs`

### Verificación manual recomendada

1. **Modo portable (`file://`)**: abrir `desktop/TaskGP.html` con doble clic; comprobar consola sin errores de SW/manifest, crear lista/tarea, completar y cambiar tema.
2. **Modo PWA (`localhost`)**: ejecutar `npx serve desktop/pwa`, abrir en Chrome/Edge, instalar como app, recargar sin conexión y comprobar que los datos siguen en IndexedDB.
3. **Actualización de SW**: modificar algo en `src/`, ejecutar `npm run build`, recargar la PWA y aceptar el banner *"Hay una versión nueva — recargar"*.
