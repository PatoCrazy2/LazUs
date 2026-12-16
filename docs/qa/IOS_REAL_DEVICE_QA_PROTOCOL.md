# Protocolo Reproducible de QA y Medición en iPhone Real (iOS Safari + PWA Standalone)

> **Documento Operativo de QA — LazUs (Plan D · Fase 2)**  
> Objetivo: Validar en un **iPhone físico** los 7 frentes que Playwright WebKit en Linux no puede simular (**Jetsam / OOM**, `display-mode: standalone`, persistencia/evicción de IndexedDB, **Web Push real vía APNs**, reconexión WebSocket tras background, GPU/thermal WebGL y **lectura física de tag NFC del sistema operativo**), midiendo con el overlay local opt-in `?perf=1` (**100% Zero-PII**, **\$0/mes**).

---

## 1. Preparación del Entorno (Antes de Empezar)

### Requisitos
1. **Entorno HTTPS real:** Despliegue preview/producción en Cloudflare Workers o túnel HTTPS apuntando a la app compilada con la instrumentación de Fase 1.
   - *Nunca* usar HTTP sin TLS (iOS bloquea Service Worker, Web Push y `navigator.storage`).
2. **Cuenta de pareja de prueba (Zero-PII):**
   - Usa una pareja de prueba o cuenta propia dedicada con al menos **24–30 fotos en un mismo mes** (**3+ bloques** en el Mural LazUs) para estresar realmente la cola ONNX, el baking WebP y la virtualización de 3 bloques.
   - *(Opcional para Escenario 6)* Un segundo dispositivo o navegador con la sesión de la pareja para enviar un corazón o responder el reto diario mientras el iPhone está en segundo plano.
   - *(Para Escenario 7)* Un tag NFC físico grabado con `https://<tu-dominio>/tap/<tagId>`.
3. **Estado inicial del iPhone (anotar en la plantilla de la Sección 5):**
   - Modelo de iPhone y versión exacta de iOS (ej. `iPhone 15 · iOS 18.x`).
   - Navegador en **modo normal** (no navegación privada, ya que restringe IndexedDB y Service Worker).
   - Porcentaje de batería inicial y tipo de red (`Wi-Fi` o `5G`).
   - **Modo de bajo consumo:** Desactivado (*Ajustes → Batería*).
   - **Reducir movimiento:** Desactivado inicialmente (*Ajustes → Accesibilidad → Movimiento*); se activará solo al final del Escenario 3.

### Cómo usar el overlay `?perf=1` desde el iPhone (sin Mac obligatorio)
1. Abre la URL de LazUs añadiendo `?perf=1` al final (ej. `https://<tu-dominio>/?perf=1`).
   - La sesión queda activa en `sessionStorage.lazus_perf = '1'` mientras navegas por la SPA (no afecta a usuarios normales ni genera llamadas extra al backend).
   - Para desactivarlo en cualquier momento: toca **Cerrar** dentro del panel o abre `?perf=0`.
2. Aparecerá una pill discreta (`PERF`) en la esquina superior derecha respetando el `safe-area-inset-top`.
3. Al tocar la pill se despliega el panel con:
   - **Medir FPS 5s:** Ejecuta un muestreo real de `requestAnimationFrame` durante 5 s (ideal para iniciar justo antes de hacer scroll/drag en el Mural o interactuar en `TodayPage`).
   - **Copiar JSON:** Genera el reporte `schemaVersion: 1` (incluyendo `navigator.storage.estimate()` y conteo numérico de filas de Dexie) y lo copia al portapapeles. Si iOS Safari restringe `navigator.clipboard.writeText`, se abre automáticamente un `<textarea>` con botón **Seleccionar** para copiarlo manualmente.
   - **Limpiar:** Reinicia las muestras en memoria para separar mediciones (por ejemplo, entre *Cold* y *Warm*).
   - **Cerrar:** Desactiva el modo diagnóstico y desmonta el overlay.

> **Opcional (si tienes Mac conectado por cable):** Abre *Safari en Mac → Desarrollar → [Tu iPhone] → [Pestaña LazUs]* y abre la pestaña **Líneas de tiempo (Memoria / Renderizado)** para observar picos de RAM y GPU en paralelo. **No es obligatorio** para completar este protocolo.

---

## 2. Los 7 Escenarios Obligatorios en iPhone Real

Ejecuta los escenarios en orden. Después de los bloques clave (o al terminar Safari y luego al terminar PWA Standalone), pulsa **Copiar JSON** y guarda el resultado.

### Escenario 1 — Jetsam y Estrés de RAM en el Mural (3+ bloques / 24–30+ fotos)
**Modo:** iOS Safari (y repetir chequeo rápido en PWA Standalone tras Escenario 4).
1. Abre `Moments` → toca **Modo LazUs** en un mes con **≥ 24–30 fotos** (3+ bloques).
2. Espera a que termine de procesar el bloque visible.
3. Haz **scroll rápido** hasta el último bloque y regresa arriba **3 veces seguidas**.
4. Toca **Editar** en un bloque antiguo (horneado), arrastra **1 silueta** y toca **Listo** (dispara re-horneado WebP).
5. Toca **Compartir** para exportar el PNG `1080×1920` y luego cierra el Mural.
6. **Qué verificar:**
   - **0 recargas espontáneas** (pantalla blanca / reload por Jetsam OOM).
   - Exportación PNG completada sin congelamiento prolongado.
   - En el JSON: `bake.summary` (`p50Ms`, `p95Ms`, `maxMs`), `exportPng.summary` (`maxMs`) y `exportPng.samples[].blobKb`.

---

### Escenario 2 — Recorte ONNX y Baking WebP (Cold vs. Warm)
**Modo:** iOS Safari (registrar tipo de red: `Wi-Fi` o `5G`).
1. **Medición Cold (primera carga):** Con caché de recortes vacía (o en el primer bloque nunca procesado), abre el Mural y espera a que terminen los recortes ONNX + el primer horneado.
   - Anota si se descargaron los pesos desde `/api/assets/segmentation/` sin error.
   - Pulsa **Copiar JSON** (etiquétalo como `JSON Cold`) y luego pulsa **Limpiar**.
2. **Medición Warm (pesos ya en `lazus-segmentation-assets-v1`):** Scrollea al segundo bloque aún no recortado/horneado para medir inferencia ONNX con pesos locales y baking WebP en caliente.
3. **Qué verificar en el JSON:**
   - `cutout.summary.p50Ms`, `cutout.summary.p95Ms`, `cutout.deferredCount` (verificar si saltó el presupuesto adaptativo de `8 s`).
   - `bake.summary.p50Ms` / `maxMs`, `bake.samples[].blobKb` y `bake.samples[].mimeType` (confirmar `image/webp` y detectar si iOS cayó a `image/jpeg`).

---

### Escenario 3 — GPU, FPS, INP y `prefers-reduced-motion` (WebGL + Mural `live`)
**Modo:** iOS Safari o PWA Standalone.
1. En `TodayPage` (`LiquidSilkBackground` + `LiquidCrystalCard`):
   - Toca **Medir FPS 5s** y deja la pantalla en reposo 5 s.
   - Vuelve a tocar **Medir FPS 5s** mientras escribes una respuesta o abres/cierras un modal.
2. En el **bloque `live`** del Mural (Bloque 0 o bloque en modo edición con 8–10 siluetas y `drop-shadow`):
   - Toca **Medir FPS 5s** y haz scroll continuo + drag de una silueta durante los 5 s.
3. Mantén `TodayPage` abierta **2–3 minutos** seguidos: anota si el iPhone se calienta notablemente o si los FPS caen progresivamente (*thermal throttling*).
4. Ve a *iOS Ajustes → Accesibilidad → Movimiento → Reducir movimiento = ON*, vuelve a LazUs, recarga con `?perf=1` y confirma:
   - `env.prefersReducedMotion: true` en el JSON.
   - El fondo WebGL se desactiva limpiamente (muestra CSS fallback sin parpadeos ni animaciones bruscas).
5. Vuelve a dejar **Reducir movimiento = OFF** para los escenarios siguientes.
6. **Qué verificar en el JSON:**
   - `fps.sessions[]` (`avgFps`, `minFps`, `droppedFrames`) en cada prueba.
   - `vitals.lcpMs`, `vitals.cls`, `vitals.inpMs`, `vitals.longTasksCount`, `vitals.maxLongTaskMs`.

---

### Escenario 4 — `display-mode: standalone`, `storage.persist()` y Evicción de IndexedDB
**Modo:** Transición de Safari → PWA Standalone (Home Screen).
1. En **Safari (sin instalar)**, entra a ajustes de notificaciones y confirma que aparece el flujo `ios_needs_install` (`IosStandaloneInstallGuide`).
2. Instala la app: *Botón Compartir de Safari → Añadir a pantalla de inicio*.
3. Abre el ícono instalado en Home Screen.
   - Para activar el panel en standalone: si el manifest abre `/`, añade `?perf=1` en el flujo de prueba o abre primero la URL con `?perf=1` antes de añadir a pantalla de inicio (o navega al enlace con `?perf=1`).
4. Verifica en el JSON:
   - `env.isIos: true` y `env.isStandalone: true`.
   - `storage.persisted` (`true` / `false`), `storage.usageMb`, `storage.quotaMb`.
   - `storage.tables`: conteos > 0 en `subject_cutouts`, `mural_baked_blocks` y `mural_wall_prefs`.
5. **Prueba de persistencia tras cierre forzado:** Cierra la PWA por completo desde el selector de apps (*swipe up*), espera 5 s, vuelve a abrirla, entra al mismo mes en el Mural y confirma:
   - Los recortes y bloques horneados siguen intactos (`cutout.cacheHits` / `bake.cacheHits` > 0, **0 recálculos ONNX repetidos**).

---

### Escenario 5 — Web Push Real en iOS Standalone (APNs)
**Modo:** PWA Standalone instalada en Home Screen.
1. Abre ajustes de notificaciones dentro de la PWA instalada, concede permiso cuando iOS lo solicite y confirma estado `subscribed`.
2. Dispara **"Enviar aviso de prueba"** (`sendTestNotification`) en los **3 estados**:
   - **(a) PWA en background:** Pulsa enviar y sal inmediatamente a la pantalla de inicio antes de que llegue.
   - **(b) iPhone bloqueado:** Pulsa enviar y bloquea la pantalla con el botón lateral.
   - **(c) PWA cerrada en frío (force-quit):** Pulsa enviar (o envía desde el dispositivo pareja) y cierra la PWA con *swipe up*.
3. Toca la notificación recibida en los estados **(a)** y **(c)** y confirma que abre la PWA directamente en la ruta objetivo esperada (validando `pendingNavigationMailbox.ts` + `src/sw.ts`).
4. **Qué verificar:** Entrega confiable vía APNs en los 3 estados y navegación correcta al tocar la notificación sin quedar atascado en pantalla de carga.

---

### Escenario 6 — Reconexión WebSocket tras Background (`visibilitychange` / `pageshow`)
**Modo:** PWA Standalone en `TodayPage`.
1. Con `TodayPage` abierta y `?perf=1` activo, pulsa **Limpiar** en el overlay.
2. Envía la PWA a segundo plano durante **60 segundos** (y bloquea la pantalla).
3. Mientras el iPhone está en segundo plano, desde el **dispositivo pareja** envía un corazón o responde el reto diario.
4. Desbloquea el iPhone y vuelve a la PWA **sin recargar manualmente**.
5. Repite el paso 2–4 con **5 minutos** en segundo plano.
6. **Qué verificar:**
   - La app reconcilia el estado de pareja/reto automáticamente sin recargar.
   - Los canvas WebGL (`LiquidSilkBackground` y `LiquidCrystalCard`) reanudan animados y **no quedan negros ni congelados**.
   - En el JSON: `realtime.reconnectSummary` (`p50Ms`, `maxMs`), `realtime.pongTimeouts` y `webgl.contextLostCount`.

---

### Escenario 7 — Lectura Física de Tag NFC del Sistema Operativo (`/tap/:tagId`)
**Modo:** iPhone desbloqueado, pantalla encendida, **fuera de LazUs**.
1. Acerca la parte superior del iPhone al tag NFC físico grabado con `https://<tu-dominio>/tap/<tagId>`.
2. Toca el banner nativo de iOS que aparece en la parte superior.
3. Prueba ambos casos:
   - **Con sesión activa:** Resuelve correctamente la acción de pareja/afecto (100% vía deep link HTTPS, **cero Web NFC API**).
   - **Sin sesión activa:** Redirige a login y tras autenticarse retorna al flujo de `/tap/:tagId`.

---

## 3. Tabla de Umbrales de Decisión (Puerta hacia Fase 3)

Evalúa el reporte JSON exportado + tus observaciones contra esta tabla. **Solo un ❌ Fail activa la Fase 3** (aplicando exclusivamente las palancas correspondientes). Si todo está en ✅ Pass o ⚠️ Warn aceptable, **la Fase 3 se omite** y se pasa directo a la **Fase 4 (*"Medido, sin cambios"*)**.

| Métrica / Escenario | Campo en JSON (`?perf=1`) | ✅ Pass (no tocar código) | ⚠️ Warn (vigilar / documentar) | ❌ Fail (activa Fase 3) |
| :--- | :--- | :--- | :--- | :--- |
| **Jetsam / OOM en Mural (3+ bloques + export PNG)** | Observación directa | 0 recargas forzadas | — | ≥ 1 recarga espontánea o crash |
| **Inferencia ONNX por foto (warm, Worker 600 px)** | `cutout.summary.p95Ms`, `cutout.deferredCount` | `p95Ms ≤ 4,500` | `4,500 – 8,000` | `p95Ms > 8,000` o timeouts frecuentes |
| **Baking WebP por bloque (8–10 fotos cacheadas)** | `bake.summary.maxMs`, `bake.samples[].blobKb`, `mimeType` | `≤ 1,200 ms` y `blobKb ≤ 350` | `1,200 – 2,500 ms` o `350–600 KB` | `> 2,500 ms`, `> 600 KB` o fallo de codificación |
| **Exportación PNG 9:16 (`1080×1920`)** | `exportPng.summary.maxMs` | `≤ 3,000 ms` sin congelar UI | `3,000 – 5,000 ms` | `> 5,000 ms` o fallo de memoria |
| **FPS en `TodayPage` y scroll/drag Mural (`live`/`baked`)** | `fps.sessions[].avgFps`, `minFps` | `avg ≥ 50` y `min ≥ 35` | `avg 40–49` | `avg < 40`, jank severo o thermal throttling notable |
| **Web Vitals (LCP / CLS / INP en móvil)** | `vitals.lcpMs`, `cls`, `inpMs` | `LCP ≤ 2,500`, `CLS ≤ 0.1`, `INP ≤ 200` | `LCP 2,500–4,000` o `INP 200–350` | `LCP > 4,000`, `CLS > 0.25` o `INP > 350` |
| **Recuperación WebGL tras background** | `webgl.contextLostCount` + visual | 100% visibles y animados | Parpadeo breve (`< 500 ms`) | Tarjeta/fondo negro o congelado sin recuperar |
| **Reconexión WS tras background (1–5 min)** | `realtime.reconnectSummary.maxMs`, `pongTimeouts` | `≤ 3,000 ms` + reconciliación auto | `3,000 – 6,000 ms` | `> 6,000 ms` o requiere reload manual |
| **PWA Standalone + Storage + Web Push + NFC físico** | `env.isStandalone`, `storage.*` + pruebas | Los 4 flujos completan sin error | `storage.persisted: false` sin evicción al reabrir | Push no llega/no navega, IndexedDB se borra o `/tap/:tagId` falla |

> **Nota sobre iOS Safari:** Es normal que WebKit reporte `null` en `vitals.cls`, `vitals.inpMs` o `vitals.maxLongTaskMs` si la versión de iOS no expone esos `PerformanceObserver` `entryTypes`. Un valor `null` no constituye un ❌ Fail.

---

## 4. Plantilla de Captura (Copiar, Rellenar y Pegar)

Al terminar tus pruebas en el iPhone, copia este bloque, rellena los resultados y pégalo junto con el JSON exportado desde `?perf=1`:

```markdown
### Resultados QA iPhone Real (Fase 2)
- **Dispositivo / iOS:** iPhone ___ · iOS ___
- **Fecha / Commit SHA:** 2026-__-__ · `337581d`
- **Red / Batería inicial:** Wi-Fi / 5G · ___%
- **Entorno HTTPS probado:** Preview / Producción

#### Checklist de los 7 Escenarios
1. **Jetsam y estrés RAM en Mural (3+ bloques + export PNG):** [Pass / Fail] — Notas:
2. **Recorte ONNX y Baking WebP (Cold vs. Warm):** [Pass / Warn / Fail] — Notas:
3. **GPU, FPS, INP y `prefers-reduced-motion`:** [Pass / Warn / Fail] — Notas (calentamiento / 2–3 min):
4. **PWA Standalone, `storage.persist()` y reinicio en frío:** [Pass / Warn / Fail] — Notas:
5. **Web Push real vía APNs (background / bloqueado / cerrada):** [Pass / Fail] — Notas:
6. **Reconexión WebSocket tras background (60 s y 5 min) + WebGL:** [Pass / Warn / Fail] — Notas:
7. **Lectura física de tag NFC (`/tap/:tagId`):** [Pass / Fail] — Notas:

#### Reporte JSON (`?perf=1`, Zero-PII)
```json
{
  "schemaVersion": 1
}
```
```

---

## 5. Siguiente Paso Según Resultado

- **Si los 7 escenarios quedan en ✅ Pass (o ⚠️ Warn aceptable):** Regresa a la conversación con la plantilla rellena y pide cerrar directamente en **Fase 4** (`docs/qa/IOS_BASELINE_REPORT.md` en estado *"Medido, sin cambios"* + enlace en `docs/operations-runbook.md`).
- **Si 1 o más escenarios caen en ❌ Fail:** Abre una **Conversación 2 nueva** en la rama `perf/ios-qa-baseline`, pega la plantilla rellena + el JSON de `?perf=1` y solicita ejecutar la **Fase 3** exclusivamente para los ítems fuera de presupuesto.
