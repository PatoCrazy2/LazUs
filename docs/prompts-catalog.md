# Catálogo de Prompts Diarios — LazUs (v2)

Fuente legible sincronizada con [`server/db/seeds/prompts.ts`](../server/db/seeds/prompts.ts) (`pnpm run db:seed` hace **upsert por `slug`**, actualizando textos y `isActive` sin borrar respuestas históricas).

> **Tipos activos en rotación:** los 9 tipos (`text_only`, `photo_only`, `both`, `music`, `voice`, `drawing`, `choice`, `prediction`, `scale`) están habilitados en `ENABLED_HITO3_RESPONSE_TYPES`.

---

## Resumen actual (79 total: 77 activos · 2 retirados)

| Tipo de respuesta | Total | Notas |
| :--- | ---: | :--- |
| `text_only` | 24 | |
| `photo_only` | 11 | 9 activos · 2 retirados (`isActive: false`) |
| `both` (foto + texto) | 11 | |
| `drawing` | 9 | Activado en rotación |
| `choice` | 8 | Opciones definidas en `promptConfig.options` |
| `music` | 7 | |
| `voice` | 5 | Activado en rotación |
| `prediction` | 3 | Predicción real con Blind Reveal |
| `scale` | 1 | Etiquetas actualizadas (`Poca pila` → `Muchísima pila`) |

---

## Cambios aplicados respecto a v1
- **Retirados sin borrar historial (`isActive: false`):** `photo-view-right-now`, `photo-morning-drink`.
- **Conservado y pulido:** `photo-sky-window` (*"Comparte una foto del cielo de hoy."*).
- **Nuevos prompts únicos añadidos:** 27 diarios + 3 fechas especiales (`06-21`, `10-31`, `12-31`).
- **Duplicados omitidos del borrador v2:** `chk-day-weather` (= `draw-today-mood`), `chk-energy-scale` (= `chk-energy-today`), `play-dinner-prediction` (= `play-predict-coffee`), `rom-next-date-photo` (= `both-date-vibe`), `irl-next-weekend-photo` (≈ `both-weekend-plan`).
- **Pendiente para v1.1 (requiere migración + UI):** fechas personalizadas de pareja (cumpleaños, primer beso, hitos mensuales/100 días) y atributos opcionales `effortLevel` / `interactionMode`.

---

## Fechas especiales activas (7)

| `slug` | `specialDate` | Categoría | Tipo | Prompt |
| :--- | :--- | :--- | :--- | :--- |
| `special-valentines` | `02-14` | `romance` | `text_only` | Si hoy pudieras hacerme una promesa para este año, ¿cuál sería? |
| `special-summer-song` | `06-21` | `music` | `music` | Elige la canción que debería acompañar nuestro verano. |
| `special-halloween-couple` | `10-31` | `play` | `choice` | Si tuviéramos que disfrazarnos juntos, ¿qué elegirías? |
| `special-christmas` | `12-25` | `gratitude` | `text_only` | ¿Qué momento de este año guardarías como uno de tus regalos favoritos? |
| `special-year-end` | `12-31` | `gratitude` | `text_only` | Si solo pudieras guardar un recuerdo de este año con nosotros, ¿cuál sería? |
| `special-new-year` | `01-01` | `future` | `text_only` | ¿Qué experiencia te gustaría que viviéramos juntos este año? |
| `special-anniversary` | `anniversary` | `music` | `music` | Elige una canción que represente nuestra historia hasta hoy. |

*(El listado completo por categoría con los 79 `slug` vive en [`server/db/seeds/prompts.ts`](../server/db/seeds/prompts.ts); para iterar con un LLM, usa las reglas editoriales de [`docs/LazUs_catalogo_prompts_v2_guia_agente.md`](./LazUs_catalogo_prompts_v2_guia_agente.md).)*
