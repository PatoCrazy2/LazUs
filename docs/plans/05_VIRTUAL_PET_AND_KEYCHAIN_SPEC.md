# Especificación de Producto y Hardware — Mascota Virtual & Llavero Físico LazUs

> **Estado:** Borrador de especificación (Referencia para producto, firmware y futuros agentes)  
> **Referencia visual:** [LazUs_ Virtual Pet Keychain Design Board.png](../references/LazUs_%20Virtual%20Pet%20Keychain%20Design%20Board.png)  
> **Relación con la arquitectura actual:** Complementa la PWA actual (React + Vite + Hono + Neon + Durable Objects + Dexie) sin romper el modelo Zero-Leak ni el flujo NFC estándar ([ADR-001](../adr/001-nfc-standard-urls.md)).

---

## 1. Visión y Estrategia de Producto

### 1.1 Propósito
Evolucionar el componente físico de LazUs desde un tag NFC pasivo (pulsera sin atractivo propio) hacia un **ecosistema de mascota virtual compartida** que vive primero en la app y se materializa en un **par de llaveros físicos con pantalla a color**.

### 1.2 Funnel y Modelo de Negocio
1. **Adopción inicial gratuita en la App:** La pareja descarga/usa LazUs, se vincula, adopta su mascota ilustrada (estilo ilustrado moderno, **no pixel art**), la personaliza y la usa en actividades diarias y minijuegos.
2. **Apego emocional:** Al convivir con la mascota en la app (`UsPage`, avisos, duelos de decisión), el objeto físico adquiere valor emocional previo.
3. **Monetización por hardware:** Venta del **par de llaveros emparejados** como extensión física de la mascota que ya cuidan juntos.
4. **Convivencia App-Only y Hardware:** LazUs **nunca** debe bloquear su uso a parejas sin llavero. Quien no tenga hardware ve e interactúa con su mascota espejo dentro de la app.

### 1.3 Hoja de Ruta de Plataforma (PWA → Nativa)
- **Fase actual (PWA):** Comunicación del llavero por **Wi-Fi directo** al backend (`lazus.app`) + **NTAG pasivo** por URL HTTPS (`/tap/:tagId`). No depender de Web Bluetooth ni Web NFC en iOS/Safari.
- **Fase futura (App Nativa / Capacitor):** Envolver el frontend React + Vite en contenedor nativo para habilitar **BLE en segundo plano** (iOS CoreBluetooth / Android BLE), permitiendo usar el teléfono como puente de sincronización fuera de redes Wi-Fi conocidas y Push nativo.

---

## 2. Principios Invariantes (Reglas para Agentes y Firmware)

1. **Zero-Leak Blind Reveal:** El dispositivo físico **jamás** recibe `submissions.content`, `submissions.payload`, `submissions.mediaKey`, fotos del mural (`mural_photos`), ni el texto del prompt diario antes ni después del reveal. Solo recibe estados derivados mínimos (`pending`, `waiting_partner`, `ready_to_reveal`, `revealed`).
2. **Autoridad en PostgreSQL:** La mascota, su configuración, el estado de actividad y la propiedad del dispositivo viven en Neon PostgreSQL (`server/db/schema.ts`), nunca en la memoria del llavero ni en Dexie.
3. **Privacidad en el dispositivo:** El llavero no almacena cookies de sesión, correos, tokens OAuth ni URLs firmadas de R2. Se autentica con un `device_secret` revocable.
4. **Idempotencia y Offline-First:** Toda acción iniciada desde el llavero (caricia, evento de afecto, encuentro físico) genera un `client_mutation_id` (UUIDv4) y se encola en almacenamiento local (NVS/Flash) si no hay red, procesándose con `idempotency_keys` en backend.
5. **Presupuesto $0/mes en Cloudflare:** El llavero **no** hace polling agresivo ni mantiene WebSockets 24/7 en batería. Sincroniza bajo demanda (al despertar por movimiento/toque) y con intervalos espaciados (~20–30 min si está activo), o por WebSocket solo mientras carga enchufado.

---

## 3. Mecánicas de la Mascota (App + Llavero)

### 3.1 Estados Principales en el Llavero
- **Reposo / Reloj:** Pantalla apagada en bolsillo para ahorrar batería; al levantarlo o tocarlo muestra la hora sobre el fondo animado de la mascota. *(Modo reloj always-on disponible solo cuando está conectado a USB-C).*
- **Ciclo Día/Noche:** Cambia automáticamente según la hora local calculada con `couples.timezone` (ej. duerme de noche con animación `Zzz`).
- **Estado de la Actividad Diaria:**
  - *Pendiente mía:* La mascota espera atenta y sostiene una **pista visual del tipo de actividad** (`daily_activities.responseType`): audífonos (`music`), cámara (`photo_only`), pincel (`drawing`), bola de cristal (`prediction`), dado (`play`).
  - *Esperando a mi pareja:* Expresión paciente / corazón latiendo suave.
  - *Lista para revelar (`status === 'revealed'` o ambos completaron):* Animación celebratoria / sobre brillante invitando a abrir LazUs (o acercar el teléfono al NFC trasero).
- **Afecto en tiempo real:** Animación y patrón háptico/sonoro diferenciado para los 4 tipos existentes en `SafeRealtimeEventSchema`: `heart_tap`, `hug`, `kiss`, `thinking_of_you`.
- **Novedades del Mural:** Cuando llega `mural_photo_added`, la mascota sostiene una mini Polaroid hasta que se abre el mural en la app.
- **Fechas Especiales:** Reacción automática en `couples.anniversaryDate` y `activityPrompts.specialDate` (gorrito, pastel, flores).

### 3.2 Interacciones Físicas del Llavero
- **Levantar / Inclinar (IMU):** Despierta la pantalla (*Wake-on-Raise*) y la mascota sigue levemente la inclinación o reacciona si se agita.
- **Toque corto (Touch / Botón):** Cambia entre vista reloj/mascota, muestra estado rápido o marca lectura.
- **Mantener presionado (Caricia):** Llena un gesto de cariño y dispara `POST /api/device/affection` hacia el llavero y app de la pareja.
- **Sacudir (IMU):** Interacción lúdica (ej. tirar dado / participar en minijuego de decisión) o despertar rápido.
- **Toque con teléfono (NFC trasero):** Abre `https://lazus.app/tap/:tagId` ejecutando el flujo existente en `src/features/nfc/services/tapResolver.ts`.
- **Contacto físico entre el par (Hall + Imán):** Al juntar ambos llaveros (como en la vista 6 del mockup), se activa un evento de encuentro (`together_bump`), se animan ambos mirando al centro y se registra en estadísticas de pareja. *(Nota: nunca bloquear funciones base por lejanía para no afectar a parejas a distancia).*

### 3.3 Módulo de Minijuegos de Decisión (En App + Extensión al Llavero)
- **Objetivo:** Resolver decisiones cotidianas en pareja (ej. *¿qué película vemos?*, *¿qué cenamos?*, *¿quién lava los platos?*) en 15–30 segundos, aumentando la retención semanal más allá del loop de 1 actividad diaria.
- **Rol de la mascota:** Cada miembro usa la apariencia/variante de su mascota como avatar/personaje en duelos rápidos en tiempo real coordinados por `CoupleDurableObject`.
- **Integración futura con el llavero:** Sacudir el llavero como dado/voto o mostrar una corona en la pantalla del ganador.

---

## 4. Arquitectura de Datos y API (Propuesta)

### 4.1 Nuevas Tablas en PostgreSQL (`server/db/schema.ts`)
1. **`couple_pets`** (1:1 con `couples`):
   - `id`, `coupleId` (unique FK → `couples.id`), `name`, `species`, `appearanceConfig` (`jsonb`: paleta, accesorios, fondo), `moodState`, `configVersion` (entero incremental para caché en hardware), `updatedAt`.
2. **`hardware_devices`** (1 fila por llavero físico):
   - `id`, `coupleId` (FK → `couples.id`), `ownerUserId` (FK → `users.id`), `nfcTagId` (FK opcional → `nfc_tags.id`), `deviceSecretHash` (SHA-256 del secreto Bearer), `peerKeyEncrypted` (clave compartida del par para validar proximidad/encuentro local), `firmwareVersion`, `lastSeenAt`, `revokedAt`, `createdAt`.
3. **Extensión de `affection_events`:**
   - Añadir columna opcional `source` (`'pwa' | 'keychain'`) y nuevos tipos de evento si se requieren (`'pet_pat'`, `'together_bump'`).

### 4.2 Endpoints de Dispositivo (`/api/device/*`)
Separados del middleware CSRF de navegador en `server/index.ts`, autenticados mediante `Authorization: Bearer <device_secret>`:
- `POST /api/device/pair`: Intercambia un código efímero (6–8 chars generado en la PWA autenticada) por un `device_secret` y `peer_key`.
- `GET /api/device/state`: Devuelve un DTO compacto (~200 bytes) libre de PII y contenido sensible:
  - `epoch_ms` y `tz_offset_s` (sincronización de reloj sin RTC externo).
  - `activity_state` (`pending_self` | `waiting_partner` | `ready_to_reveal` | `revealed`).
  - `activity_type` (para pista visual del objeto).
  - `unread_affection`, `mural_new`, `is_special_date`.
  - `pet_v` y `pet_cfg` (solo si cambió `configVersion`).
- `POST /api/device/affection`: Registra afecto o `together_bump` con `client_mutation_id` (idempotente), dispara `CoupleDurableObject` y Web Push/Push nativo a la pareja.

### 4.3 Seguridad del Hardware
- **Provisioning:** Portal cautivo Wi-Fi (`SoftAP`) en primer encendido para guardar credenciales Wi-Fi en NVS y capturar el código de vinculación de LazUs.
- **Pérdida o robo:** Botón en la PWA para revocar el llavero (`revokedAt`), invalidar `deviceSecretHash` y rotar `peerKey`. Al intentar sincronizar, el dispositivo borra su NVS y vuelve a pantalla de desvinculado.
- **Anti-tracking BLE (cuando se active proximidad):** Nunca emitir identificador estático por BLE; usar MAC aleatoria rotativa y payload firmado temporalmente con `peerKey`.

---

## 5. Hardware: Dimensiones, Componentes Necesarios y Funcionalidad

### 5.1 Dimensiones de Referencia (Mockup)
- **Carcasa:** `46 mm` (ancho) × `58 mm` (alto) × `18 mm` (grosor).
- **Pantalla:** Circular `Ø32.4 mm` de área visible (`240 × 240 px`, 65K colores IPS).
- **Zona NFC trasera:** `Ø25 mm`.
- **Controles externos:** Botón frontal `Ø7 mm`, LED de estado `Ø3 mm` (opcional), interruptor lateral `8 × 3 mm`, rejilla de bocina lateral, puerto USB-C inferior `9 × 3.5 mm`.

### 5.2 Componentes Necesarios y su Funcionalidad

| Componente | Especificación (Prototipo / Serie) | Funcionalidad en el Sistema | Notas de Integración Física |
| :--- | :--- | :--- | :--- |
| **Microcontrolador + Pantalla + Touch + IMU** | Prototipo: **Waveshare ESP32-S3-Touch-LCD-1.28** *(GC9A01 + CST816S + QMI8658)*<br>Serie: PCB custom con **ESP32-S3-MINI-1** (pre-certificado) | Cerebro del llavero: renderiza la mascota ilustrada a color (LVGL/sprites RGB565), lee toques/caricias en pantalla, detecta levantamiento/inclinación/sacudida (IMU 6 ejes), gestiona Wi-Fi/BLE y carga la batería. | Mide ~Ø40 mm × 8 mm de grosor. Deja ~14 mm libres en la parte inferior de los 58 mm para acomodar audio, botón y háptica. |
| **Batería LiPo con protección (PCM)** | `3.7 V`, `300–400 mAh` (`30 × 20 × 5 mm`), conector MX1.25 | Alimenta el llavero durante 1 día completo (14–18 h con pantalla apagada en reposo + *Wake-on-Raise*). Carga nocturna en buró. | Debe incluir circuito PCM integrado contra sobredescarga y cortocircuito. Verificar polaridad antes de conectar a la Waveshare. |
| **Bocina mini + Amplificador I2S** | Mini altavoz `15 × 11 × 3 mm` (8Ω 1W) + Amp **`MAX98357A`** | Reproduce sonidos tiernos de mascota, efectos de minijuegos, ronroneos y avisos de afecto con calidad de audio digital (superior a un buzzer). | En `18 mm` de grosor **no** va detrás de la batería; se ubica en la zona inferior bajo la pantalla. Consume 3 GPIOs (`BCLK`, `LRC`, `DIN`). |
| **Motor Háptico tipo moneda** | LRA o ERM `Ø10 × 2.7 mm` (`3 V`) + transistor/MOSFET (o driver `DRV2605L`) | Da sensación táctil física: latido al enviar/recibir `heart_tap`, vibración suave al acariciar, confirmación al juntar dos llaveros o recibir notificación en silencio. | **Nunca** conectar directo a un GPIO del ESP32. Ubicar en la zona inferior/lateral junto a la bocina para respetar los `18 mm` de grosor. |
| **Tag NFC Pasivo Anti-Metal** | **NTAG213 / NTAG215 (`Ø25 mm`) con lámina de ferrita** | Al acercar un teléfono iOS/Android abre `https://lazus.app/tap/:tagId` de forma nativa sin apps intermedias ni Web NFC. | La **lámina de ferrita es obligatoria**: sin ella, la batería LiPo y la PCB desintonizan la antena y el teléfono no lee el tag. |
| **Sensor Hall + Imán de Neodimio** | Sensor Hall digital micropower + mini imán (polos invertidos entre par A y B) | Detecta el contacto físico directo ("chocar/juntar" los dos llaveros) y despierta al ESP32 de *deep sleep* por interrupción sin gastar batería. | Confirmación opcional vía paquete corto ESP-NOW/BLE con `peerKey` para evitar falsos positivos con llaves o superficies metálicas. |
| **Botón táctil físico + Interruptor lateral** | Pulsador `Ø7 mm` + switch deslizante `8 × 3 mm` | Botón frontal para despertar/interactuar con guantes o sin mirar; interruptor lateral para **Modo Silencio físico** inmediato (corta audio, mantiene háptica). | El interruptor requiere sellado/ajuste fino en carcasa para evitar entrada de polvo en el bolsillo. |
| **Puerto USB-C de carga/datos** | Conector inferior `9 × 3.5 mm` | Carga nocturna de la LiPo y flasheo de firmware en prototipo. | En la Waveshare el USB-C queda en el borde del círculo (`Ø40 mm`); el prototipo requiere un pequeño breakout/extensor para bajarlo a la base (`58 mm`). |
| **Vidrio frontal + Carcasa** | Vidrio templado circular + carcasa en resina SLA / MJF (prototipo) o inyección ABS/PC (serie) | Protege la pantalla IPS contra rayones de llaves en el bolsillo y contiene argolla metálica superior. | Tolerancia estricta para no superar `18 mm` de espesor total. |

### 5.3 Componentes Descartados o Opcionales
- **RTC externo (DS3231) — Descartado:** La hora se sincroniza desde el servidor/teléfono en cada despertar/conexión diaria; no justifica espacio ni costo.
- **LED RGB externo (`Ø3 mm` en mockup) — Opcional / Prescindible:** La pantalla IPS de 65K colores ya comunica estado; el LED solo aporta valor si se quiere indicar carga con la pantalla apagada (un LED SMD discreto detrás de plástico translúcido evita perforar la carcasa).
- **Chip NFC activo (PN532/ST25DV) — Descartado:** Innecesario mientras exista Wi-Fi/BLE para datos y NTAG pasivo para disparo de URL.

---

## 6. Fases de Implementación Recomendadas

1. **Fase 1 — Software & Arte (Sin riesgo de hardware):**
   - Definir la mascota ilustrada con el ilustrador aliado (paleta, estados base, noche, accesorios).
   - Implementar la mascota en la app (`UsPage`) y el módulo de **Minijuegos de Decisión** usando `CoupleDurableObject`.
2. **Fase 2 — Prototipo Funcional (1 Par con Waveshare):**
   - Verificar GPIOs disponibles en la revisión exacta de Waveshare ESP32-S3-Touch-LCD-1.28 antes de cablear `MAX98357A` + motor + Hall + botón + switch.
   - Armar firmware base: Portal Wi-Fi + `GET /api/device/state` + `POST /api/device/affection` + *Wake-on-Raise* + animación 240×240 + NTAG anti-metal.
   - Validar con 1–2 parejas reales durante 2 semanas (ergonomía en llaves, carga nocturna, volumen de bocina, uso real).
3. **Fase 3 — Nativa & Producción:**
   - Empaquetar frontend con **Capacitor** para añadir BLE en segundo plano (sincronización fuera de casa).
   - Diseñar **PCB custom** (ESP32-S3-MINI-1 + MAX98357A + cargador LiPo + USB-C inferior integrado) para bajar costo unitario, reducir grosor y optimizar *deep sleep*.
