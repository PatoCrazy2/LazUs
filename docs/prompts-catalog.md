# Catálogo de Prompts Diarios — LazUs

Guía editable y legible para revisar, pulir y ampliar el catálogo de preguntas diarias con ayuda de un LLM.  
Fuente ejecutable del seed: [`server/db/seeds/prompts.ts`](../server/db/seeds/prompts.ts) (`pnpm run db:seed` hace **upsert por `slug`**, así que editar un texto existente y volver a correr el seed actualiza la DB sin romper actividades pasadas).

---

## Guía editorial (pásale esto a tu LLM)

- **Identidad:** íntimo, cálido, cotidiano y real para una pareja de dos. Evitar frases cursis de tarjeta postal, preguntas genéricas de test o tono terapéutico rígido.
- **Largo ideal:** 1 oración clara (máx. ~140 caracteres), fácil de leer y responder desde el celular en menos de 1 minuto.
- **Idioma:** español natural y cercano (tuteo neutro).
- **Regla de `slug`:** único, en `kebab-case`, con prefijo de categoría o tipo (ej. `gtk-`, `mem-`, `fut-`, `grat-`, `val-`, `mus-`, `rom-`, `play-`, `irl-`, `chk-`, `photo-`, `both-`, `voice-`, `draw-`, `special-`).
- **No cambiar un `slug` ya cargado** si solo quieres mejorar su redacción; cambia únicamente el texto del `prompt`.

### Valores permitidos (validados por el schema de Postgres/Zod)

- **`category`:** `getting_to_know` | `memories` | `future` | `gratitude` | `life_values` | `music` | `romance` | `play` | `together_irl` | `daily_checkin`
- **`tone`:** `light` | `playful` | `tender` | `deep`
- **`occasion`:** `daily` | `long_distance` | `special_date`
- **`intensity`:** `1` (suave) | `2` (medio) | `3` (intenso)
- **`responseType`:** `text_only` | `photo_only` | `both` | `music` | `voice` | `drawing` | `choice` | `prediction` | `scale`

---

## Resumen actual (49 prompts)

| Tipo de respuesta | Cantidad |
| :--- | ---: |
| `text_only` | 15 |
| `photo_only` | 11 |
| `both` (foto + texto) | 9 |
| `drawing` | 6 |
| `music` | 3 |
| `voice` | 2 |
| `choice` | 1 |
| `prediction` | 1 |
| `scale` | 1 |

*(Incluye 4 fechas especiales. Ideales para ampliar con un LLM: `choice`, `prediction`, `music`, `voice`, `life_values` y `together_irl`.)*

---

## Conociéndonos (`getting_to_know`)

| `slug` | `responseType` | `tone` | `occasion` | `intensity` | Prompt |
| :--- | :--- | :--- | :--- | :---: | :--- |
| `gtk-first-impression` | `text_only` | `tender` | `daily` | 1 | ¿Qué fue lo primero que pensaste de mí la primera vez que nos vimos? |
| `gtk-superpower` | `text_only` | `playful` | `daily` | 1 | Si pudieras darme un superpoder para hacerme la vida más fácil, ¿cuál elegirías? |
| `photo-workspace-corner` | `photo_only` | `light` | `daily` | 1 | Muéstrame cómo se ve tu rincón de trabajo, estudio o descanso en este momento. |
| `both-color-today` | `both` | `light` | `daily` | 1 | Encuentra algo de tu color favorito a tu alrededor, tómale foto y dime qué vibra te da. |
| `draw-next-date-plan` | `drawing` | `playful` | `daily` | 1 | Dibuja el antojo o plan que más se te antoja hacer juntos esta semana. |

## Recuerdos (`memories`)

| `slug` | `responseType` | `tone` | `occasion` | `intensity` | Prompt |
| :--- | :--- | :--- | :--- | :---: | :--- |
| `mem-favorite-trip` | `text_only` | `tender` | `daily` | 1 | ¿Cuál ha sido nuestro momento favorito juntos este año y por qué? |
| `mem-laugh-cry` | `text_only` | `playful` | `daily` | 1 | Recuerda una vez en la que nos reímos tanto que casi no podíamos respirar. |
| `both-memory-place` | `both` | `tender` | `daily` | 1 | Sube una foto de un lugar o algo que te recordó a mí y escribe qué pensaste. |
| `both-throwback-screen` | `both` | `deep` | `daily` | 1 | Busca una foto vieja de nosotros (o tómale foto a un recuerdo impreso) y dime qué sentías ese día. |
| `draw-favorite-memory-scene` | `drawing` | `tender` | `daily` | 1 | Dibuja una escena rápida de un momento nuestro que siempre te saca una sonrisa. |

## Futuro (`future`)

| `slug` | `responseType` | `tone` | `occasion` | `intensity` | Prompt |
| :--- | :--- | :--- | :--- | :---: | :--- |
| `fut-sunday-morning` | `text_only` | `tender` | `daily` | 1 | Imagina nuestro domingo ideal dentro de 5 años: ¿dónde estamos y qué desayunamos? |
| `fut-next-trip` | `text_only` | `light` | `daily` | 1 | ¿Qué destino deberíamos poner en el puesto #1 de nuestra lista de viajes? |
| `both-future-wish-photo` | `both` | `tender` | `daily` | 1 | Toma una foto de algo que te inspire para nuestro próximo plan juntos y cuéntame tu idea. |
| `draw-dream-place` | `drawing` | `tender` | `daily` | 1 | Dibuja el lugar donde te gustaría despertar juntos algún día. |

## Gratitud (`gratitude`)

| `slug` | `responseType` | `tone` | `occasion` | `intensity` | Prompt |
| :--- | :--- | :--- | :--- | :---: | :--- |
| `grat-small-detail` | `text_only` | `tender` | `daily` | 1 | Menciona un detalle pequeño que hice esta semana y que te alegró el día. |
| `grat-admire` | `text_only` | `deep` | `daily` | 1 | ¿Qué es lo que más admiras de la forma en que enfrento los días difíciles? |
| `both-favorite-moment-today` | `both` | `tender` | `daily` | 1 | Comparte una foto de un detalle bonito de tu día y cuéntame por qué te gustó. |
| `both-smile-reason` | `both` | `tender` | `daily` | 1 | Sube una selfie o foto de algo que hoy te sacó una sonrisa y escribe por qué. |

## Vida y Valores (`life_values`)

| `slug` | `responseType` | `tone` | `occasion` | `intensity` | Prompt |
| :--- | :--- | :--- | :--- | :---: | :--- |
| `val-non-negotiable` | `text_only` | `deep` | `daily` | 1 | ¿Qué valor sientes que es el pilar más fuerte de nuestra relación? |

## Música (`music`)

| `slug` | `responseType` | `tone` | `occasion` | `intensity` | Prompt |
| :--- | :--- | :--- | :--- | :---: | :--- |
| `mus-reminds-me-of-you` | `music` | `tender` | `daily` | 1 | Elige una canción que escuchas y automáticamente piensas en mí. |
| `mus-mood-today` | `music` | `light` | `daily` | 1 | ¿Cuál es la banda sonora de tu día hoy? |

## Romance (`romance`)

| `slug` | `responseType` | `tone` | `occasion` | `intensity` | Prompt |
| :--- | :--- | :--- | :--- | :---: | :--- |
| `rom-miss-most` | `text_only` | `tender` | `long_distance` | 1 | ¿Qué parte de estar cerca de mí extrañas más cuando no nos vemos? |
| `rom-date-night` | `text_only` | `playful` | `daily` | 2 | ¿Qué te gustaría que hiciéramos en nuestra próxima cita a solas? |
| `photo-hands-together` | `photo_only` | `tender` | `daily` | 1 | Toma una foto de nuestras manos juntas, o de tu mano enviándome un saludo. |
| `both-object-from-partner` | `both` | `tender` | `daily` | 1 | Toma una foto de algún regalo, nota o cosa mía que tengas cerca y dime qué significa para ti. |
| `both-date-vibe` | `both` | `tender` | `daily` | 2 | Comparte una foto de un detalle romántico o bonito de hoy y qué te gustaría hacer juntos. |
| `voice-sweet-note` | `voice` | `tender` | `daily` | 1 | Graba una nota de voz contándome algo que te gustó o agradeces de mí esta semana. |
| `voice-goodnight-message` | `voice` | `deep` | `long_distance` | 2 | Déjame un audio corto como si estuviera justo a tu lado antes de dormir. |
| `draw-our-amulet` | `drawing` | `tender` | `daily` | 1 | Dibuja un pequeño símbolo o amuleto que sientas que nos representa. |

## Juego (`play`)

| `slug` | `responseType` | `tone` | `occasion` | `intensity` | Prompt |
| :--- | :--- | :--- | :--- | :---: | :--- |
| `play-would-you-rather` | `choice` | `playful` | `daily` | 1 | ¿Qué prefieres para nuestra próxima noche libre? *(opciones en `promptConfig`)* |
| `play-predict-coffee` | `prediction` | `playful` | `daily` | 1 | ¿Cuál es la bebida o snack infalible que nunca falta cuando salimos? |
| `photo-selfie-mood` | `photo_only` | `playful` | `long_distance` | 1 | Mándame una selfie espontánea con tu cara de hoy. |
| `photo-outfit-today` | `photo_only` | `playful` | `daily` | 1 | Enséñame tu outfit o un detalle de lo que llevas puesto hoy. |
| `photo-funny-face` | `photo_only` | `playful` | `daily` | 1 | Regálame una foto haciendo la cara más graciosa o tierna que te salga hoy. |
| `draw-partner-portrait` | `drawing` | `playful` | `daily` | 1 | Dibuja a tu pareja en 30 segundos sin preocuparte por la perfección. |

## Juntos IRL (`together_irl`)

| `slug` | `responseType` | `tone` | `occasion` | `intensity` | Prompt |
| :--- | :--- | :--- | :--- | :---: | :--- |
| `irl-20s-hug` | `text_only` | `tender` | `daily` | 1 | Reto de hoy: dense un abrazo de al menos 20 segundos sin mirar el celular y cuéntame qué sentiste. |
| `photo-cozy-evening` | `photo_only` | `tender` | `daily` | 1 | Captura en una foto cómo se ve tu noche tranquila de hoy. |
| `both-weekend-plan` | `both` | `playful` | `daily` | 1 | Comparte una foto de lo que estás haciendo este fin de semana y cuéntame tu mood. |
| `photo-walk-step` | `photo_only` | `light` | `daily` | 1 | Si saliste a caminar o moverte hoy, toma una foto del camino o de tus tenis en acción. |

## Check-in Diario (`daily_checkin`)

| `slug` | `responseType` | `tone` | `occasion` | `intensity` | Prompt |
| :--- | :--- | :--- | :--- | :---: | :--- |
| `chk-energy-today` | `scale` | `light` | `daily` | 1 | ¿Cómo llega tu energía hoy del 1 al 5? *(escala 1–5 en `promptConfig`)* |
| `photo-view-right-now` | `photo_only` | `light` | `daily` | 1 | Toma una foto de lo que estás viendo justo en este momento. |
| `photo-morning-drink` | `photo_only` | `light` | `daily` | 1 | Toma una foto de tu café, té o desayuno de hoy antes de empezar el día. |
| `photo-sky-window` | `photo_only` | `light` | `daily` | 1 | Asómate y toma una foto del cielo o de la vista desde donde estás ahora. |
| `photo-favorite-snack` | `photo_only` | `playful` | `daily` | 1 | Toma una foto de ese antojo o comida que te está haciendo feliz hoy. |
| `draw-today-mood` | `drawing` | `light` | `daily` | 1 | Dibuja en pocos trazos cómo se siente tu día hoy. |

## Fechas Especiales (`special_date`)

| `slug` | `specialDate` | `category` | `responseType` | `tone` | Prompt |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `special-valentines` | `02-14` | `romance` | `text_only` | `tender` | Feliz San Valentín ❤️ Si hoy pudieras escribirme una promesa para este año, ¿cuál sería? |
| `special-christmas` | `12-25` | `gratitude` | `text_only` | `tender` | En esta Navidad 🎄 ¿cuál es el mejor regalo no material que nos dimos este año? |
| `special-new-year` | `01-01` | `future` | `text_only` | `playful` | ¡Feliz Año Nuevo! ✨ ¿Qué aventura quieres que vivamos sí o sí en los próximos 12 meses? |
| `special-anniversary` | `anniversary` | `music` | `music` | `tender` | ¡Feliz Aniversario! 🥂 ¿Qué canción resume mejor nuestra historia hasta hoy? |

---

## Cómo iterar con un LLM

1. Pásale este archivo con una instrucción tipo: *"Revisa este catálogo de LazUs, propón mejoras de redacción para los que suenen genéricos y genera 10 nuevos prompts para `choice`, `prediction`, `music`, `voice` y `life_values` respetando el formato."*
2. Cuando apruebes los cambios, los aplicamos en [`server/db/seeds/prompts.ts`](../server/db/seeds/prompts.ts) y actualizamos este documento.
3. Ejecuta `pnpm run db:seed` contra Neon (actualiza textos por `slug` e inserta los nuevos sin duplicar ni romper retos anteriores).
