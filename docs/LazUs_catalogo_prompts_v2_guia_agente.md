# LazUs --- Evolución del catálogo de experiencias y prompts

**Brief funcional, editorial y técnico para el agente de desarrollo**\
**Versión:** 2.0 · **Base de partida:** catálogo actual de 49 prompts\
**Objetivo:** mejorar el contenido existente, retirar actividades
débiles, incorporar nuevas experiencias y adaptar la implementación a la
arquitectura real de LazUs sin romper datos ni funcionalidades.

------------------------------------------------------------------------

## 1. Instrucción principal para el agente

Trabaja sobre el proyecto LazUs existente. **Antes de modificar código,
inspecciona la implementación real**: modelos/validaciones de prompts,
seeds, `promptConfig`, asignación diaria, reglas de fechas especiales,
flujo de respuestas, sincronización y UI de cada tipo de input.

Este documento define la intención del producto y una propuesta
editorial. No asumas que los nombres de campos, enums, relaciones o
flujos descritos aquí existen exactamente así en el código. Adapta la
propuesta a lo que ya está construido y explica cualquier
incompatibilidad antes de introducir cambios estructurales.

### Objetivos

1.  Corregir redacción, claridad y utilidad de los prompts actuales.
2.  Retirar actividades redundantes, forzadas o de poco valor.
3.  Incorporar propuestas nuevas y variadas.
4.  Aprovechar los nueve tipos de respuesta existentes: `text_only`,
    `photo_only`, `both`, `music`, `voice`, `drawing`, `choice`,
    `prediction` y `scale`.
5.  Dar más valor a fechas especiales universales y, sobre todo, a
    fechas personalizadas de cada pareja.
6.  Evitar que la experiencia se sienta como un cuestionario, una app de
    productividad o una obligación diaria.
7.  Mantener compatibilidad con respuestas históricas y actividades ya
    creadas.

### Restricciones de implementación

-   No reemplazar ni migrar la arquitectura sin necesidad.
-   No renombrar slugs existentes que se conserven.
-   Editar el texto de un prompt existente manteniendo su `slug`.
-   No borrar físicamente registros que puedan estar referenciados por
    respuestas históricas. Si se retiran, desactivarlos, excluirlos de
    la selección futura o aplicar el mecanismo equivalente que ya use el
    proyecto.
-   No ejecutar seeds contra producción/Neon sin autorización explícita.
-   No inventar campos o enums antes de revisar el schema real.
-   Mantener compatibilidad con las respuestas ya almacenadas.
-   Si una mejora requiere un nuevo flujo de interacción (por ejemplo,
    predicción con revelación), implementarlo solo si el modelo y la UI
    lo permiten de forma segura; de lo contrario, proponer una
    adaptación incremental.

------------------------------------------------------------------------

## 2. Identidad editorial de LazUs

LazUs debe sentirse como una colección de pequeñas oportunidades para
acercarse a la pareja, no como una aplicación que hace preguntas todos
los días.

### Voz y tono

-   Español natural, cercano y neutro; usar tuteo.
-   Íntimo, cálido, cotidiano y auténtico.
-   Evitar cursilería de tarjeta postal, frases artificiales, lenguaje
    terapéutico rígido y preguntas de entrevista.
-   Evitar expresiones ambiguas o de moda que no todo el mundo usa, por
    ejemplo "¿qué vibra te da?".
-   No usar palabras innecesariamente abstractas como "pilar", "no
    negociable" o "amuleto" si existe una forma más cotidiana de
    decirlo.
-   No presuponer que todas las parejas viven juntas, viajan, tienen
    fotos en común, celebran las mismas festividades o están físicamente
    cerca.
-   No forzar selfies, fotografías personales ni demostraciones
    románticas.
-   No formular preguntas que hagan sentir que existe una respuesta
    correcta.

### Longitud y claridad

-   Ideal: una oración breve, aproximadamente 140 caracteres como máximo
    cuando sea posible.
-   Debe entenderse en una lectura rápida desde el móvil.
-   Una instrucción por prompt. Si necesita contexto adicional, usar una
    descripción breve en la configuración, no recargar la pregunta.
-   La persona debe entender rápidamente qué tiene que hacer y qué puede
    compartir.

### Criterio de calidad

Un prompt se conserva si cumple al menos una función clara: - ayuda a
descubrir algo nuevo de la pareja; - recupera un recuerdo compartido; -
provoca una conversación significativa; - invita a jugar, imaginar o
sorprenderse; - permite compartir un fragmento cotidiano con
intención; - crea un recuerdo que valga la pena conservar.

Evitar prompts que solo piden subir una foto cotidiana sin explicar por
qué esa foto sería interesante para la otra persona.

------------------------------------------------------------------------

## 3. Diagnóstico del catálogo original

El catálogo de partida contiene 49 prompts: 15 `text_only`, 11
`photo_only`, 9 `both`, 6 `drawing`, 3 `music`, 2 `voice`, 1 `choice`, 1
`prediction` y 1 `scale`. Incluye cuatro fechas especiales.

### Problemas encontrados

1.  **Fotografías repetitivas:** cielo, vista, comida, bebida, espacio
    de trabajo y "lo que estás viendo" se parecen demasiado si se usan
    con frecuencia.
2.  **Tipos infrautilizados:** `choice`, `prediction`, `music` y `voice`
    tienen mucho potencial y poca presencia.
3.  **Predicción mal definida:** el prompt original de snack pregunta
    por un dato conocido; no plantea adivinar una respuesta que luego se
    revele.
4.  **Preguntas abstractas:** "pilar más fuerte de nuestra relación" y
    "amuleto" pueden sonar poco naturales.
5.  **Actividades condicionadas:** algunas presuponen que ambos están
    juntos, que salieron a caminar o que tienen fotografías compartidas.
6.  **Check-in poco humano:** "¿Cómo llega tu energía?" suena a
    productividad; debe sentirse como una pregunta cotidiana.
7.  **Fechas especiales limitadas:** las cuatro fechas actuales no
    aprovechan aniversarios mensuales, cumpleaños ni hitos
    personalizados.

------------------------------------------------------------------------

## 4. Taxonomía actual y compatibilidad

El catálogo original declara estos valores:

### Categorías

-   `getting_to_know`
-   `memories`
-   `future`
-   `gratitude`
-   `life_values`
-   `music`
-   `romance`
-   `play`
-   `together_irl`
-   `daily_checkin`

### Tonos

-   `light`
-   `playful`
-   `tender`
-   `deep`

### Ocasiones

-   `daily`
-   `long_distance`
-   `special_date`

### Intensidad

-   `1`: suave
-   `2`: media
-   `3`: intensa

### Tipos de respuesta

-   `text_only`
-   `photo_only`
-   `both`
-   `music`
-   `voice`
-   `drawing`
-   `choice`
-   `prediction`
-   `scale`

**Importante:** verificar los enums reales de Zod/Postgres antes de
modificar. No añadir valores nuevos a ciegas.

------------------------------------------------------------------------

## 5. Catálogo existente corregido

Esta sección es la propuesta editorial para los prompts actuales.
Mantener el `slug` en todos los casos marcados como conservar o
corregir. Los textos pueden ajustarse ligeramente si la UI necesita
límites de longitud.

### 5.1 Conociéndonos (`getting_to_know`)

  -----------------------------------------------------------------------------------------------------
  Slug                       Tipo           Tono        Ocasión     Intensidad Prompt       Acción
                                                                               propuesto    
  -------------------------- -------------- ----------- --------- ------------ ------------ -----------
  `gtk-first-impression`     `text_only`    `tender`    `daily`              1 ¿Qué fue lo  Conservar
                                                                               primero que  
                                                                               pensaste de  
                                                                               mí cuando    
                                                                               nos          
                                                                               conocimos?   

  `gtk-superpower`           `text_only`    `playful`   `daily`              1 Si pudieras  Corregir
                                                                               regalarme    
                                                                               una          
                                                                               habilidad,   
                                                                               ¿cuál        
                                                                               elegirías    
                                                                               para mí?     

  `photo-workspace-corner`   `photo_only`   `light`     `daily`              1 Muéstrame un Corregir
                                                                               rincón de tu 
                                                                               casa en el   
                                                                               que te guste 
                                                                               estar.       

  `both-color-today`         `both`         `light`     `daily`              1 Encuentra    Corregir
                                                                               algo de un   
                                                                               color que te 
                                                                               guste,       
                                                                               tómale una   
                                                                               foto y       
                                                                               cuéntame por 
                                                                               qué lo       
                                                                               elegiste.    

  `draw-next-date-plan`      `drawing`      `playful`   `daily`              1 Dibuja el    Corregir
                                                                               plan que más 
                                                                               se te antoja 
                                                                               hacer        
                                                                               conmigo esta 
                                                                               semana.      
  -----------------------------------------------------------------------------------------------------

### 5.2 Recuerdos (`memories`)

  --------------------------------------------------------------------------------------------------------
  Slug                           Tipo          Tono        Ocasión     Intensidad Prompt       Acción
                                                                                  propuesto    
  ------------------------------ ------------- ----------- --------- ------------ ------------ -----------
  `mem-favorite-trip`            `text_only`   `tender`    `daily`              1 ¿Qué salida  Corregir
                                                                                  o aventura   
                                                                                  nuestra      
                                                                                  repetirías   
                                                                                  mañana       
                                                                                  mismo?       

  `mem-laugh-cry`                `text_only`   `playful`   `daily`              1 ¿Recuerdas   Corregir
                                                                                  alguna vez   
                                                                                  que nos      
                                                                                  reímos tanto 
                                                                                  que no       
                                                                                  podíamos     
                                                                                  parar?       

  `both-memory-place`            `both`        `tender`    `daily`              1 Comparte una Corregir
                                                                                  foto de un   
                                                                                  lugar que te 
                                                                                  recuerde a   
                                                                                  nosotros y   
                                                                                  cuéntame por 
                                                                                  qué.         

  `both-throwback-screen`        `both`        `tender`    `daily`              1 Busca una    Corregir
                                                                                  foto antigua 
                                                                                  nuestra y    
                                                                                  cuéntame qué 
                                                                                  recuerdas de 
                                                                                  ese día.     

  `draw-favorite-memory-scene`   `drawing`     `tender`    `daily`              1 Dibuja una   Conservar
                                                                                  escena de un 
                                                                                  momento      
                                                                                  nuestro que  
                                                                                  siempre te   
                                                                                  haga         
                                                                                  sonreír.     
  --------------------------------------------------------------------------------------------------------

### 5.3 Futuro (`future`)

  ---------------------------------------------------------------------------------------------------
  Slug                       Tipo          Tono       Ocasión     Intensidad Prompt       Acción
                                                                             propuesto    
  -------------------------- ------------- ---------- --------- ------------ ------------ -----------
  `fut-sunday-morning`       `text_only`   `tender`   `daily`              1 Imagina un   Corregir
                                                                             domingo      
                                                                             perfecto     
                                                                             juntos       
                                                                             dentro de    
                                                                             cinco años.  
                                                                             ¿Cómo sería? 

  `fut-next-trip`            `text_only`   `light`    `daily`              1 Si mañana    Corregir
                                                                             pudiéramos   
                                                                             escaparnos   
                                                                             juntos,      
                                                                             ¿adónde te   
                                                                             gustaría ir? 

  `both-future-wish-photo`   `both`        `tender`   `daily`              1 Comparte una Corregir
                                                                             foto de algo 
                                                                             que te       
                                                                             inspire para 
                                                                             un plan que  
                                                                             te gustaría  
                                                                             vivir        
                                                                             conmigo.     

  `draw-dream-place`         `drawing`     `tender`   `daily`              1 Dibuja un    Conservar
                                                                             lugar en el  
                                                                             que te       
                                                                             gustaría     
                                                                             despertar    
                                                                             conmigo      
                                                                             algún día.   
  ---------------------------------------------------------------------------------------------------

### 5.4 Gratitud (`gratitude`)

  ---------------------------------------------------------------------------------------------------------
  Slug                           Tipo          Tono       Ocasión     Intensidad Prompt         Acción
                                                                                 propuesto      
  ------------------------------ ------------- ---------- --------- ------------ -------------- -----------
  `grat-small-detail`            `text_only`   `tender`   `daily`              1 ¿Qué detalle   Corregir
                                                                                 pequeño que    
                                                                                 tuve contigo   
                                                                                 te alegró el   
                                                                                 día            
                                                                                 últimamente?   

  `grat-admire`                  `text_only`   `tender`   `daily`              1 ¿Qué es algo   Corregir
                                                                                 de mí que      
                                                                                 admiras y que  
                                                                                 quizá no me    
                                                                                 doy cuenta?    

  `both-favorite-moment-today`   `both`        `tender`   `daily`              1 Comparte una   Conservar
                                                                                 foto de un     
                                                                                 detalle bonito 
                                                                                 de tu día y    
                                                                                 cuéntame por   
                                                                                 qué te gustó.  

  `both-smile-reason`            `both`        `tender`   `daily`              1 Comparte una   Corregir
                                                                                 foto de algo   
                                                                                 que hoy te     
                                                                                 sacó una       
                                                                                 sonrisa y      
                                                                                 cuéntame qué   
                                                                                 pasó.          
  ---------------------------------------------------------------------------------------------------------

### 5.5 Vida y valores (`life_values`)

  --------------------------------------------------------------------------------------------
  Slug                   Tipo          Tono      Ocasión     Intensidad Prompt      Acción
                                                                        propuesto   
  ---------------------- ------------- --------- --------- ------------ ----------- ----------
  `val-non-negotiable`   `text_only`   `deep`    `daily`              2 ¿Qué cosa   Corregir
                                                                        te gustaría 
                                                                        que nunca   
                                                                        faltara     
                                                                        entre       
                                                                        nosotros?   

  --------------------------------------------------------------------------------------------

### 5.6 Música (`music`)

  --------------------------------------------------------------------------------------------
  Slug                      Tipo      Tono       Ocasión     Intensidad Prompt      Acción
                                                                        propuesto   
  ------------------------- --------- ---------- --------- ------------ ----------- ----------
  `mus-reminds-me-of-you`   `music`   `tender`   `daily`              1 Elige una   Corregir
                                                                        canción que 
                                                                        te haga     
                                                                        pensar en   
                                                                        mí cada vez 
                                                                        que la      
                                                                        escuchas.   

  `mus-mood-today`          `music`   `light`    `daily`              1 ¿Qué        Corregir
                                                                        canción     
                                                                        describe    
                                                                        cómo te has 
                                                                        sentido     
                                                                        hoy?        
  --------------------------------------------------------------------------------------------

### 5.7 Romance (`romance`)

  -----------------------------------------------------------------------------------------------------------------
  Slug                         Tipo           Tono        Ocasión             Intensidad Prompt         Acción
                                                                                         propuesto      
  ---------------------------- -------------- ----------- ----------------- ------------ -------------- -----------
  `rom-miss-most`              `text_only`    `tender`    `long_distance`              1 ¿Qué es lo que Conservar
                                                                                         más extrañas   
                                                                                         de estar       
                                                                                         conmigo cuando 
                                                                                         no nos vemos?  

  `rom-date-night`             `text_only`    `playful`   `daily`                      2 Si esta noche  Corregir
                                                                                         fuera solo     
                                                                                         para nosotros, 
                                                                                         ¿qué te        
                                                                                         gustaría que   
                                                                                         hiciéramos?    

  `photo-hands-together`       `photo_only`   `tender`    `daily`                      1 Toma una foto  Corregir
                                                                                         de nuestras    
                                                                                         manos juntas o 
                                                                                         de algo que te 
                                                                                         recuerde a ese 
                                                                                         momento.       

  `both-object-from-partner`   `both`         `tender`    `daily`                      1 Fotografía un  Conservar
                                                                                         regalo, una    
                                                                                         nota o algo    
                                                                                         mío que        
                                                                                         conserves y    
                                                                                         cuéntame qué   
                                                                                         significa para 
                                                                                         ti.            

  `both-date-vibe`             `both`         `tender`    `daily`                      2 Comparte una   Corregir
                                                                                         foto de algo   
                                                                                         que te         
                                                                                         gustaría hacer 
                                                                                         conmigo en     
                                                                                         nuestra        
                                                                                         próxima cita.  

  `voice-sweet-note`           `voice`        `tender`    `daily`                      1 Graba un audio Corregir
                                                                                         corto          
                                                                                         contándome     
                                                                                         algo de mí que 
                                                                                         te haya        
                                                                                         gustado o que  
                                                                                         agradezcas     
                                                                                         últimamente.   

  `voice-goodnight-message`    `voice`        `tender`    `long_distance`              2 Déjame un      Corregir
                                                                                         audio corto    
                                                                                         como si        
                                                                                         estuviera a tu 
                                                                                         lado antes de  
                                                                                         dormir.        

  `draw-our-amulet`            `drawing`      `tender`    `daily`                      1 Dibuja un      Corregir
                                                                                         símbolo que    
                                                                                         represente     
                                                                                         nuestra        
                                                                                         relación.      
  -----------------------------------------------------------------------------------------------------------------

### 5.8 Juego (`play`)

  --------------------------------------------------------------------------------------------------------------
  Slug                      Tipo           Tono        Ocasión             Intensidad Prompt        Acción
                                                                                      propuesto     
  ------------------------- -------------- ----------- ----------------- ------------ ------------- ------------
  `play-would-you-rather`   `choice`       `playful`   `daily`                      1 ¿Qué plan     Conservar;
                                                                                      elegirías     revisar
                                                                                      para nuestra  opciones
                                                                                      próxima tarde 
                                                                                      libre?        

  `play-predict-coffee`     `prediction`   `playful`   `daily`                      1 ¿Qué crees    Corregir;
                                                                                      que elegiría  convertir en
                                                                                      yo para comer predicción
                                                                                      si hoy        real
                                                                                      pudiéramos    
                                                                                      pedir         
                                                                                      cualquier     
                                                                                      cosa?         

  `photo-selfie-mood`       `photo_only`   `playful`   `long_distance`              1 Envíame una   Corregir
                                                                                      foto          
                                                                                      espontánea de 
                                                                                      algo que      
                                                                                      represente    
                                                                                      cómo va tu    
                                                                                      día.          

  `photo-outfit-today`      `photo_only`   `playful`   `daily`                      1 Muéstrame una Corregir
                                                                                      prenda de tu  
                                                                                      armario que   
                                                                                      te gustaría   
                                                                                      que yo usara  
                                                                                      alguna vez.   

  `photo-funny-face`        `photo_only`   `playful`   `daily`                      1 Regálame una  Conservar
                                                                                      foto haciendo 
                                                                                      la cara más   
                                                                                      graciosa que  
                                                                                      se te ocurra. 

  `draw-partner-portrait`   `drawing`      `playful`   `daily`                      1 Dibújame en   Corregir
                                                                                      30 segundos,  
                                                                                      sin borrar y  
                                                                                      sin           
                                                                                      preocuparte   
                                                                                      por el        
                                                                                      resultado.    
  --------------------------------------------------------------------------------------------------------------

**Configuración necesaria para `play-would-you-rather`:** opciones
concretas, breves y equilibradas. Evitar opciones que impliquen gastos,
viajes o disponibilidad que no todas las parejas tienen.

### 5.9 Juntos IRL (`together_irl`)

  -------------------------------------------------------------------------------------------------
  Slug                   Tipo           Tono        Ocasión     Intensidad Prompt       Acción
                                                                           propuesto    
  ---------------------- -------------- ----------- --------- ------------ ------------ -----------
  `irl-20s-hug`          `text_only`    `tender`    `daily`              1 Si están     Corregir;
                                                                           juntos,      revisar si
                                                                           dense un     el tipo
                                                                           abrazo de 20 admite una
                                                                           segundos. Si acción sin
                                                                           no, cuéntame respuesta
                                                                           qué abrazo   
                                                                           te gustaría  
                                                                           darme.       

  `photo-cozy-evening`   `photo_only`   `tender`    `daily`              1 Comparte una Corregir
                                                                           foto de cómo 
                                                                           estás        
                                                                           pasando este 
                                                                           momento      
                                                                           tranquilo.   

  `both-weekend-plan`    `both`         `playful`   `daily`              1 Comparte una Corregir
                                                                           foto de algo 
                                                                           que te       
                                                                           gustaría     
                                                                           hacer        
                                                                           conmigo este 
                                                                           fin de       
                                                                           semana.      

  `photo-walk-step`      `photo_only`   `light`     `daily`              1 Fotografía   Corregir
                                                                           algo bonito  
                                                                           que hayas    
                                                                           encontrado   
                                                                           hoy sin      
                                                                           buscarlo.    
  -------------------------------------------------------------------------------------------------

### 5.10 Check-in diario (`daily_checkin`)

  -----------------------------------------------------------------------------------------------------
  Slug                     Tipo           Tono        Ocasión     Intensidad Prompt      Acción
                                                                             propuesto   
  ------------------------ -------------- ----------- --------- ------------ ----------- --------------
  `chk-energy-today`       `scale`        `light`     `daily`              1 ¿Qué tanta  Corregir;
                                                                             energía     revisar
                                                                             tienes hoy? etiquetas de
                                                                                         escala

  `photo-view-right-now`   ---            ---         ---                --- ---         Retirar de la
                                                                                         selección
                                                                                         futura:
                                                                                         demasiado
                                                                                         genérico y
                                                                                         redundante

  `photo-morning-drink`    ---            ---         ---                --- ---         Retirar:
                                                                                         fotografía
                                                                                         cotidiana sin
                                                                                         intención
                                                                                         suficiente

  `photo-sky-window`       `photo_only`   `light`     `daily`              1 Comparte    Conservar solo
                                                                             una foto    si la
                                                                             del cielo   frecuencia de
                                                                             de hoy.     fotos es baja;
                                                                                         alternativa:
                                                                                         retirar por
                                                                                         redundancia

  `photo-favorite-snack`   `photo_only`   `playful`   `daily`              1 Muéstrame   Corregir
                                                                             ese antojo  
                                                                             que te está 
                                                                             alegrando   
                                                                             el día.     

  `draw-today-mood`        `drawing`      `light`     `daily`              1 Dibuja tu   Corregir
                                                                             día como si 
                                                                             fuera el    
                                                                             clima de    
                                                                             hoy.        
  -----------------------------------------------------------------------------------------------------

### 5.11 Fechas especiales existentes (`special_date`)

  ---------------------------------------------------------------------------------------------------------
  Slug                    Fecha /         Categoría     Tipo          Tono        Prompt        Acción
                          disparador                                              propuesto     
  ----------------------- --------------- ------------- ------------- ----------- ------------- -----------
  `special-valentines`    `02-14`         `romance`     `text_only`   `tender`    Si hoy        Corregir
                                                                                  pudieras      
                                                                                  hacerme una   
                                                                                  promesa para  
                                                                                  este año,     
                                                                                  ¿cuál sería?  

  `special-christmas`     `12-25`         `gratitude`   `text_only`   `tender`    ¿Qué momento  Corregir
                                                                                  de este año   
                                                                                  guardarías    
                                                                                  como uno de   
                                                                                  tus regalos   
                                                                                  favoritos?    

  `special-new-year`      `01-01`         `future`      `text_only`   `playful`   ¿Qué          Corregir
                                                                                  experiencia   
                                                                                  te gustaría   
                                                                                  que           
                                                                                  viviéramos    
                                                                                  juntos este   
                                                                                  año?          

  `special-anniversary`   `anniversary`   `music`       `music`       `tender`    Elige una     Conservar
                                                                                  canción que   
                                                                                  represente    
                                                                                  nuestra       
                                                                                  historia      
                                                                                  hasta hoy.    
  ---------------------------------------------------------------------------------------------------------

### Retirar o excluir

Retirar de la rotación futura, sin borrar respuestas históricas:

-   `photo-view-right-now`
-   `photo-morning-drink`

Evaluar retirar también `photo-sky-window` si la rotación ya contiene
otras actividades visuales similares. No reemplazar automáticamente un
prompt retirado por otro casi idéntico.

`photo-walk-step` se conserva con una redacción más inclusiva, sin
exigir que la persona haya salido a caminar.

------------------------------------------------------------------------

## 6. Nuevos prompts propuestos

Estos son prompts nuevos; asignar slugs únicos. Antes de insertarlos,
comprobar que no existan ya en la base de datos. Mantener el formato de
slug kebab-case y el prefijo de categoría/tipo que utiliza el proyecto.

### 6.1 Conociéndonos (`getting_to_know`)

  ---------------------------------------------------------------------------------------------------
  Slug sugerido               Tipo           Tono        Ocasión         Intensidad Prompt
  --------------------------- -------------- ----------- ----------- -------------- -----------------
  `gtk-small-joy`             `text_only`    `light`     `daily`                  1 ¿Qué cosa pequeña
                                                                                    puede mejorar tu
                                                                                    día
                                                                                    inmediatamente?

  `gtk-free-day-prediction`   `prediction`   `playful`   `daily`                  1 ¿Qué crees que
                                                                                    elegiría yo para
                                                                                    pasar un día
                                                                                    completamente
                                                                                    libre?

  `gtk-date-choice`           `choice`       `playful`   `daily`                  1 ¿Qué prefieres:
                                                                                    una cita planeada
                                                                                    al detalle o una
                                                                                    aventura
                                                                                    improvisada?
  ---------------------------------------------------------------------------------------------------

### 6.2 Recuerdos (`memories`)

  ---------------------------------------------------------------------------------------------
  Slug sugerido                 Tipo        Tono        Ocasión         Intensidad Prompt
  ----------------------------- ----------- ----------- ----------- -------------- ------------
  `mem-first-meeting-drawing`   `drawing`   `playful`   `daily`                  1 Dibuja cómo
                                                                                   crees que
                                                                                   fue nuestro
                                                                                   primer
                                                                                   encuentro.

  `mem-smile-voice`             `voice`     `tender`    `daily`                  1 Cuéntame en
                                                                                   un audio un
                                                                                   recuerdo
                                                                                   nuestro que
                                                                                   todavía te
                                                                                   haga
                                                                                   sonreír.

  `mem-photo-to-keep`           `both`      `tender`    `daily`                  1 Elige una
                                                                                   foto nuestra
                                                                                   que
                                                                                   guardarías
                                                                                   para siempre
                                                                                   y cuéntame
                                                                                   por qué.
  ---------------------------------------------------------------------------------------------

### 6.3 Futuro (`future`)

  --------------------------------------------------------------------------------------------------------
  Slug sugerido                       Tipo           Tono        Ocasión         Intensidad Prompt
  ----------------------------------- -------------- ----------- ----------- -------------- --------------
  `fut-experience-bucket-list`        `text_only`    `tender`    `daily`                  1 ¿Qué
                                                                                            experiencia te
                                                                                            gustaría que
                                                                                            viviéramos
                                                                                            juntos al
                                                                                            menos una vez?

  `fut-next-anniversary-prediction`   `prediction`   `playful`   `daily`                  1 ¿Dónde crees
                                                                                            que estaremos
                                                                                            celebrando
                                                                                            nuestro
                                                                                            próximo
                                                                                            aniversario?

  `fut-next-plan-choice`              `choice`       `light`     `daily`                  1 ¿Qué te
                                                                                            gustaría
                                                                                            planear
                                                                                            primero: una
                                                                                            cita especial
                                                                                            o una pequeña
                                                                                            escapada?

  `fut-shared-tradition`              `text_only`    `tender`    `daily`                  2 ¿Qué tradición
                                                                                            te gustaría
                                                                                            que
                                                                                            inventáramos y
                                                                                            repitiéramos
                                                                                            cada año?
  --------------------------------------------------------------------------------------------------------

### 6.4 Gratitud (`gratitude`)

  -----------------------------------------------------------------------------------------
  Slug sugerido           Tipo        Tono        Ocasión         Intensidad Prompt
  ----------------------- ----------- ----------- ----------- -------------- --------------
  `grat-peaceful-photo`   `both`      `tender`    `daily`                  1 Fotografía
                                                                             algo que te dé
                                                                             paz y cuéntame
                                                                             por qué te
                                                                             gustaría
                                                                             compartirlo
                                                                             conmigo.

  `grat-unsaid-voice`     `voice`     `tender`    `daily`                  1 Graba algo de
                                                                             nosotros que
                                                                             agradezcas y
                                                                             que no me
                                                                             hayas dicho
                                                                             últimamente.

  `grat-support-choice`   `choice`    `tender`    `daily`                  1 Cuando tienes
                                                                             un mal día,
                                                                             ¿qué
                                                                             prefieres: que
                                                                             te escuche,
                                                                             que te abrace
                                                                             o que te
                                                                             distraiga?
  -----------------------------------------------------------------------------------------

### 6.5 Vida y valores (`life_values`)

  --------------------------------------------------------------------------------------------------
  Slug sugerido                  Tipo          Tono        Ocasión         Intensidad Prompt
  ------------------------------ ------------- ----------- ----------- -------------- --------------
  `val-love-learning`            `text_only`   `deep`      `daily`                  2 ¿Qué
                                                                                      aprendiste
                                                                                      sobre el amor
                                                                                      antes de
                                                                                      conocerme?

  `val-relationship-tradition`   `text_only`   `tender`    `daily`                  2 ¿Qué costumbre
                                                                                      te gustaría
                                                                                      que fuera solo
                                                                                      nuestra?

  `val-feeling-understood`       `text_only`   `tender`    `daily`                  2 ¿Qué puedo
                                                                                      hacer para que
                                                                                      te sientas más
                                                                                      escuchado/a?
  --------------------------------------------------------------------------------------------------

### 6.6 Música (`music`)

  -----------------------------------------------------------------------------------------
  Slug sugerido             Tipo        Tono        Ocasión         Intensidad Prompt
  ------------------------- ----------- ----------- ----------- -------------- ------------
  `mus-sunset-together`     `music`     `tender`    `daily`                  1 Elige una
                                                                               canción que
                                                                               te gustaría
                                                                               escuchar
                                                                               conmigo
                                                                               mientras
                                                                               vemos el
                                                                               atardecer.

  `mus-movie-ending`        `music`     `playful`   `daily`                  1 Si nuestra
                                                                               historia
                                                                               fuera una
                                                                               película,
                                                                               ¿qué canción
                                                                               sonaría al
                                                                               final?

  `mus-first-date-memory`   `music`     `tender`    `daily`                  1 Elige una
                                                                               canción que
                                                                               pondrías
                                                                               para
                                                                               recordar
                                                                               nuestra
                                                                               primera
                                                                               cita.
  -----------------------------------------------------------------------------------------

### 6.7 Romance (`romance`)

  -------------------------------------------------------------------------------------------------
  Slug sugerido            Tipo          Tono        Ocasión               Intensidad Prompt
  ------------------------ ------------- ----------- ----------------- -------------- -------------
  `rom-teleport-message`   `voice`       `tender`    `long_distance`                1 Si apareciera
                                                                                      frente a ti
                                                                                      ahora mismo,
                                                                                      ¿qué sería lo
                                                                                      primero que
                                                                                      me dirías?

  `rom-next-date-photo`    `both`        `playful`   `daily`                        1 Comparte una
                                                                                      foto de algo
                                                                                      que te
                                                                                      gustaría
                                                                                      hacer conmigo
                                                                                      en nuestra
                                                                                      próxima cita.

  `rom-moment-to-repeat`   `text_only`   `tender`    `daily`                        1 ¿Qué momento
                                                                                      conmigo te
                                                                                      gustaría
                                                                                      repetir
                                                                                      exactamente
                                                                                      igual?
  -------------------------------------------------------------------------------------------------

### 6.8 Juego (`play`)

  -----------------------------------------------------------------------------------------------
  Slug sugerido              Tipo           Tono        Ocasión         Intensidad Prompt
  -------------------------- -------------- ----------- ----------- -------------- --------------
  `play-next-date-drawing`   `drawing`      `playful`   `daily`                  1 Dibuja nuestra
                                                                                   próxima cita
                                                                                   sin decirme
                                                                                   qué plan
                                                                                   tienes en
                                                                                   mente.

  `play-dinner-prediction`   `prediction`   `playful`   `daily`                  1 ¿Qué crees que
                                                                                   pediría yo si
                                                                                   hoy pudiéramos
                                                                                   comer lo que
                                                                                   quisiéramos?

  `play-weekend-choice`      `choice`       `playful`   `daily`                  1 Para este fin
                                                                                   de semana,
                                                                                   ¿qué eliges:
                                                                                   plan tranquilo
                                                                                   en casa o
                                                                                   salir a
                                                                                   descubrir un
                                                                                   lugar nuevo?

  `play-five-traces`         `drawing`      `playful`   `daily`                  1 Dibuja algo
                                                                                   que te
                                                                                   recuerde a mí
                                                                                   usando solo
                                                                                   cinco trazos.
  -----------------------------------------------------------------------------------------------

### 6.9 Juntos IRL (`together_irl`)

  -----------------------------------------------------------------------------------------------
  Slug sugerido              Tipo          Tono        Ocasión         Intensidad Prompt
  -------------------------- ------------- ----------- ----------- -------------- ---------------
  `irl-small-surprise`       `text_only`   `playful`   `daily`                  1 ¿Qué pequeño
                                                                                  detalle
                                                                                  podríamos
                                                                                  preparar para
                                                                                  sorprendernos
                                                                                  esta semana?

  `irl-next-weekend-photo`   `both`        `playful`   `daily`                  1 Muéstrame algo
                                                                                  que te gustaría
                                                                                  hacer conmigo
                                                                                  este fin de
                                                                                  semana.

  `irl-hug-or-message`       `choice`      `tender`    `daily`                  1 ¿Qué necesitas
                                                                                  más hoy: un
                                                                                  abrazo largo o
                                                                                  un mensaje
                                                                                  bonito?
  -----------------------------------------------------------------------------------------------

### 6.10 Check-in diario (`daily_checkin`)

  -------------------------------------------------------------------------------------
  Slug sugerido        Tipo        Tono        Ocasión         Intensidad Prompt
  -------------------- ----------- ----------- ----------- -------------- -------------
  `chk-day-weather`    `drawing`   `light`     `daily`                  1 Dibuja tu día
                                                                          como si fuera
                                                                          el clima de
                                                                          hoy.

  `chk-energy-scale`   `scale`     `light`     `daily`                  1 ¿Qué tanta
                                                                          pila tienes
                                                                          hoy?

  `chk-need-today`     `choice`    `light`     `daily`                  1 ¿Qué te
                                                                          vendría mejor
                                                                          hoy:
                                                                          descansar,
                                                                          salir un rato
                                                                          o distraerte?
  -------------------------------------------------------------------------------------

------------------------------------------------------------------------

## 7. Configuración de los tipos de respuesta

El tipo no debe ser solo una etiqueta visual. Debe definir qué
interacción espera el prompt y qué datos guarda el sistema.

Antes de implementar, inspeccionar los componentes y contratos
existentes. Reutilizar el flujo actual siempre que sea posible.

### `text_only`

-   Respuesta de texto libre.
-   Límite de caracteres razonable y consistente con la UI actual.
-   No exigir respuestas largas.
-   Mostrar la respuesta de la pareja según las reglas actuales de
    privacidad/revelación.

### `photo_only`

-   Una imagen como respuesta.
-   Permitir omitir o sustituir la imagen según las reglas actuales.
-   Evitar que todos los prompts visuales pidan selfies.
-   La pregunta debe dar contexto de por qué compartir esa imagen.

### `both`

-   Imagen más texto breve.
-   El texto debe aportar contexto, recuerdo o intención; no repetir
    literalmente la instrucción.
-   Validar si ambos campos son obligatorios o si se permite responder
    solo con uno, de acuerdo con la UX existente.

### `music`

-   Permitir seleccionar o compartir una canción y, cuando la
    implementación lo soporte, su enlace/proveedor.
-   Guardar título, artista y URL/identificador si el modelo actual lo
    permite.
-   No asumir integración con Spotify/Apple Music si no existe.
-   Mostrar una tarjeta musical clara y reproducible cuando haya
    soporte.

### `voice`

-   Grabar audio corto.
-   Sugerencia editorial: 5--20 segundos, configurable según capacidades
    reales.
-   Mostrar duración y controles de reproducción.
-   Considerar estados de grabación, permisos, cancelación, reintento y
    subida.
-   No bloquear la respuesta si el permiso del micrófono no está
    disponible; ofrecer una alternativa solo si el producto ya admite
    esa equivalencia.

### `drawing`

-   Lienzo simple y usable en móvil.
-   Permitir limpiar, deshacer y enviar.
-   No juzgar la calidad del dibujo.
-   Los prompts deben dar una consigna concreta o un límite lúdico
    opcional.

### `choice`

-   Pregunta con opciones predefinidas en `promptConfig` o el mecanismo
    equivalente existente.
-   Las opciones deben ser claras, equilibradas y mutuamente
    comprensibles.
-   Una elección por persona, salvo que el diseño existente permita
    selección múltiple.
-   Gran oportunidad: revelar las respuestas de ambos después de que
    hayan respondido.

Ejemplo de configuración conceptual (adaptar al schema real):

``` json
{
  "options": [
    { "id": "planned", "label": "Una cita planeada" },
    { "id": "spontaneous", "label": "Una aventura improvisada" }
  ]
}
```

### `prediction`

Debe distinguirse de una pregunta de conocimiento.

Flujo ideal: 1. La persona A predice qué responderá B. 2. La predicción
queda guardada sin mostrarse prematuramente a B. 3. B responde con su
elección real. 4. Se revelan ambas respuestas. 5. Se muestra si
coincidieron, sin convertirlo en una evaluación de la relación.

Si la arquitectura actual no permite almacenar dos valores relacionados,
no simular una predicción con un campo de texto. Diseñar una ampliación
compatible o dejar el tipo en una primera fase editorial hasta
implementar el flujo.

Ejemplo conceptual:

``` json
{
  "predictionTarget": "partner",
  "answerOptions": [
    { "id": "home", "label": "Quedarnos en casa" },
    { "id": "outside", "label": "Salir a algún lugar" },
    { "id": "surprise", "label": "Hacer algo improvisado" }
  ],
  "revealWhenBothAnswered": true
}
```

### `scale`

-   Escala breve, por ejemplo 1--5.
-   Etiquetas comprensibles, no métricas clínicas.
-   Ejemplo: "Hoy tengo poca pila" → "Hoy tengo muchísima pila".
-   No presentar el resultado como diagnóstico ni evaluación de salud
    mental.

------------------------------------------------------------------------

## 8. Fechas especiales y experiencias de pareja

Las fechas deben aprovecharse para crear experiencias memorables, no
solo cambiar el texto de una pregunta.

### 8.1 Fechas universales sugeridas

  ----------------------------------------------------------------------------------------
  Slug sugerido                Fecha          Categoría      Tipo           Prompt
  ---------------------------- -------------- -------------- -------------- --------------
  `special-valentines-voice`   `02-14`        `romance`      `voice`        Graba un
                                                                            mensaje corto
                                                                            para decirme
                                                                            algo que te
                                                                            guste de
                                                                            nosotros.

  `special-new-year-memory`    `01-01`        `memories`     `both`         Comparte una
                                                                            foto de
                                                                            nuestro
                                                                            momento
                                                                            favorito del
                                                                            año que
                                                                            terminó.

  `special-year-end`           `12-31`        `gratitude`    `text_only`    Si solo
                                                                            pudieras
                                                                            guardar un
                                                                            recuerdo de
                                                                            este año con
                                                                            nosotros,
                                                                            ¿cuál sería?

  `special-christmas-wish`     `12-25`        `future`       `text_only`    ¿Qué te
                                                                            gustaría que
                                                                            viviéramos
                                                                            juntos en la
                                                                            próxima
                                                                            Navidad?

  `special-halloween-couple`   `10-31`        `play`         `choice`       Si tuviéramos
                                                                            que
                                                                            disfrazarnos
                                                                            juntos, ¿qué
                                                                            elegirías?

  `special-summer-song`        `06-21`        `music`        `music`        Elige la
                                                                            canción que
                                                                            debería
                                                                            acompañar
                                                                            nuestro
                                                                            verano.
  ----------------------------------------------------------------------------------------

No es necesario activar todas estas fechas en la primera versión.
Validar qué celebraciones tienen sentido para el público y evitar
duplicar experiencias en el mismo día.

### 8.2 Fechas personalizadas de pareja

Estas tienen prioridad estratégica sobre acumular festividades
genéricas.

Permitir, si el producto y el modelo lo permiten, registrar eventos
como:

-   aniversario de relación;
-   cumpleaños de cada persona;
-   primer encuentro;
-   primera cita;
-   primer beso;
-   primer viaje juntos;
-   fecha en que se dijeron "te quiero";
-   cualquier fecha personalizada creada por la pareja.

Cada evento debería tener, como mínimo conceptual: - identificador de
pareja; - nombre del evento; - fecha; - tipo de evento; - recurrencia
(anual, mensual, única); - visibilidad/estado.

**No asumir que ambos recuerdan o celebran los mismos hitos.** Permitir
nombres personalizados y fechas editables.

### 8.3 Experiencias para hitos personalizados

  -----------------------------------------------------------------------
  Hito                    Experiencia sugerida    Tipo
  ----------------------- ----------------------- -----------------------
  Aniversario             Elegir una canción que  `music`
                          represente la historia  
                          de ambos.               

  Primer encuentro        Contar qué recuerda     `text_only`
                          cada uno de ese día.    

  Primera cita            Compartir una foto o    `both`
                          recuerdo de esa cita.   

  Primer beso             Grabar qué recuerda     `voice`
                          cada uno de ese         
                          momento.                

  Cumpleaños de A         B graba una dedicatoria `voice`
                          para A.                 

  Cumpleaños de B         A comparte un recuerdo  `text_only`
                          favorito de B.          

  Primer viaje juntos     Elegir una foto que     `both`
                          represente el viaje.    

  Cada mes juntos         Elegir un momento del   `both`
                          último mes para         
                          guardar.                

  Cada 100 días           Crear una pequeña       `text_only` o `both`
                          cápsula de recuerdo.    
  -----------------------------------------------------------------------

### 8.4 Rituales recurrentes sugeridos

  -----------------------------------------------------------------------
  Momento                 Prompt                  Tipo
  ----------------------- ----------------------- -----------------------
  Primer domingo del mes  ¿Qué te gustaría que    `choice`
                          hiciéramos juntos antes 
                          de que termine este     
                          mes?                    

  Último día del mes      Si guardaras un solo    `both`
                          recuerdo de este mes,   
                          ¿cuál sería?            

  Cada aniversario        ¿Qué momento de este    `text_only`
  mensual                 último mes te gustaría  
                          repetir?                

  Cada 100 días juntos    ¿Qué recuerdo nuestro   `both`
                          guardarías en una       
                          cápsula del tiempo?     
  -----------------------------------------------------------------------

### Consideraciones técnicas para fechas

-   Definir zona horaria por pareja o usar la configuración ya
    existente; no depender ciegamente de UTC para disparar eventos
    locales.
-   Considerar eventos anuales y años bisiestos.
-   Evitar que una fecha especial duplique la actividad diaria de forma
    inesperada.
-   Definir prioridad cuando coincidan aniversario, cumpleaños y
    festividad.
-   Evitar notificaciones repetidas si el usuario ya completó la
    experiencia.
-   Si una fecha personalizada se edita, recalcular futuros disparos sin
    alterar el historial.
-   No asumir que `specialDate` acepta cualquier fecha o evento; revisar
    el modelo actual. Si solo acepta `MM-DD` y `anniversary`, diseñar
    una extensión compatible.

------------------------------------------------------------------------

## 9. Esfuerzo, intensidad y variedad

No confundir profundidad emocional con esfuerzo de respuesta.

### Intensidad emocional

-   `1`: ligera, cotidiana, divertida o afectuosa.
-   `2`: personal, reflexiva o romántica.
-   `3`: profunda, vulnerable o especialmente significativa.

La intensidad debe ser coherente con el contenido. No asignar intensidad
3 solo porque una pregunta habla de sentimientos.

### Esfuerzo de respuesta (atributo nuevo opcional)

Propuesta conceptual:

-   `quick`: 5--15 segundos.
-   `medium`: 20--60 segundos.
-   `special`: 1--3 minutos.

No añadir `effortLevel` al schema hasta comprobar cómo se seleccionan y
presentan actualmente las actividades. Si se implementa, debe ser
opcional y tener valor por defecto para no romper registros antiguos.

### Reglas de variedad

-   Evitar dos actividades consecutivas con el mismo tipo de input
    cuando sea posible.
-   Evitar encadenar varias solicitudes de foto.
-   Alternar actividades individuales y compartidas.
-   No asignar repetidamente prompts de intensidad 2 o 3.
-   Considerar días de baja energía: permitir respuestas rápidas.
-   Las fechas especiales pueden romper la rotación normal, pero no
    deben generar una carga excesiva.

------------------------------------------------------------------------

## 10. Modo de interacción: evolución opcional

Puede ser útil distinguir cómo participan las dos personas. Es una
propuesta de producto, no un requisito para el primer cambio.

Valores conceptuales:

-   `individual`: cada persona responde por separado.
-   `sequential`: una persona responde y la otra reacciona después.
-   `simultaneous`: ambos responden antes de revelar.
-   `collaborative`: ambos construyen una respuesta o recuerdo
    compartido.

Ejemplos: - Pregunta de texto cotidiana: `individual`. - Predicción:
`simultaneous` con revelación posterior. - Dibujo para que el otro
adivine: `sequential`. - Cápsula de aniversario: `collaborative`.

Primero comprobar si el flujo actual de retos y respuestas ya representa
estos comportamientos. No crear un campo redundante si las relaciones
existentes ya lo resuelven.

------------------------------------------------------------------------

## 11. Plan de trabajo recomendado para el agente

### Fase 1 --- Auditoría

1.  Leer el seed real de prompts.
2.  Revisar schema, tipos TypeScript, validaciones Zod y modelos de
    Postgres.
3.  Revisar cómo se selecciona el prompt diario y cómo se manejan
    ocasiones.
4.  Revisar cada componente de respuesta y su persistencia.
5.  Revisar cómo se guardan y consultan las fechas especiales.
6.  Entregar un resumen de compatibilidad: qué puede actualizarse solo
    con seed, qué requiere UI y qué requiere migración.

### Fase 2 --- Limpieza editorial

1.  Actualizar los prompts existentes de las tablas de la sección 5.
2.  Mantener los slugs de los prompts conservados.
3.  Marcar como inactivos/excluidos los prompts que se retiran.
4.  Verificar que los tipos, tonos, ocasiones e intensidades sean
    válidos.
5.  Revisar que las preguntas no presupongan convivencia, viajes,
    cercanía física o recuerdos fotográficos.

### Fase 3 --- Incorporación de nuevos prompts

1.  Añadir los nuevos prompts de la sección 6.
2.  Comprobar unicidad de slugs.
3.  Añadir `promptConfig` válido para `choice` y `prediction` según el
    schema real.
4.  No activar `prediction` si no existe un flujo real de predicción y
    revelación; se puede dejar preparado o implementar en una fase
    específica.
5.  Revisar distribución por categoría y tipo para evitar saturación.

### Fase 4 --- Fechas

1.  Mantener las cuatro fechas existentes y actualizar sus textos.
2.  Incorporar nuevas fechas universales solo si la lógica actual puede
    manejarlas.
3.  Diseñar el soporte para fechas personalizadas de pareja.
4.  Resolver zona horaria, recurrencia, prioridad y duplicados.
5.  Probar eventos coincidentes y fechas editadas.

### Fase 5 --- Pruebas

-   Seed repetible/idempotente.
-   No duplicar prompts por slug.
-   No romper respuestas históricas.
-   No asignar prompts inactivos.
-   Validar configuración de cada tipo de input.
-   Probar parejas en zona horaria distinta si el producto lo permite.
-   Probar fechas anuales y eventos personalizados.
-   Probar que ambos integrantes puedan completar y revelar respuestas
    según el flujo previsto.
-   Probar estados de carga, error, reintento y respuesta incompleta en
    inputs multimedia.

### Entregables esperados

1.  Auditoría breve de la implementación actual.
2.  Catálogo actualizado en el seed y, si existe, en el documento
    fuente.
3.  Lista de prompts retirados y motivo.
4.  Nuevos prompts añadidos con sus metadatos.
5.  Cambios de UI/backend necesarios, separados de los cambios
    editoriales.
6.  Migraciones, solo si son necesarias.
7.  Pruebas ejecutadas y resultado.
8.  Instrucciones para ejecutar el seed en desarrollo. No ejecutar en
    producción sin autorización.

------------------------------------------------------------------------

## 12. Criterios de aceptación

El trabajo se considera completo cuando:

-   [ ] Los prompts conservados mantienen su slug.
-   [ ] Los prompts retirados no se borran si tienen historial asociado.
-   [ ] No quedan preguntas con redacción ambigua o artificial.
-   [ ] Los prompts fotográficos tienen una intención clara.
-   [ ] `choice` tiene opciones válidas y una UI funcional.
-   [ ] `prediction` no se presenta como predicción si solo es una
    pregunta normal.
-   [ ] `music`, `voice` y `drawing` utilizan correctamente sus
    componentes existentes.
-   [ ] Las fechas especiales no duplican ni rompen la actividad diaria.
-   [ ] Los nuevos eventos personalizados no alteran el historial.
-   [ ] El seed puede ejecutarse varias veces sin duplicar registros.
-   [ ] Las respuestas antiguas siguen siendo consultables.
-   [ ] La rotación tiene variedad de inputs, esfuerzo e intensidad.
-   [ ] La experiencia mantiene una voz cálida, sencilla y natural.

------------------------------------------------------------------------

## 13. Decisiones de producto que no deben perderse

1.  **Calidad antes que cantidad.** Es preferible tener 80 actividades
    distintas y memorables que cientos de preguntas repetitivas.
2.  **La foto es un medio, no el objetivo.** Debe conectar con un
    recuerdo, deseo, lugar o detalle que la persona quiera compartir.
3.  **Prediction debe crear sorpresa.** La gracia está en adivinar y
    descubrir cuánto conoce una persona a la otra.
4.  **Choice debe generar conversación.** La elección puede ser
    divertida, revelar preferencias o ayudar a planear algo juntos.
5.  **Voice debe crear recuerdos.** No limitar los audios a mensajes
    románticos genéricos.
6.  **Las fechas propias de la pareja son prioritarias.** Tienen más
    significado que llenar el calendario de festividades.
7.  **No todas las actividades deben ser profundas.** También debe haber
    juego, espontaneidad y momentos cotidianos.
8.  **No imponer intimidad.** Permitir alternativas cuando una actividad
    presuponga cercanía física, fotos o disponibilidad.
9.  **No confundir intensidad con esfuerzo.** Una pregunta profunda
    puede ser fácil de responder; un dibujo divertido puede requerir más
    tiempo.
10. **Adaptarse a la aplicación real.** Este documento es una guía de
    evolución, no autorización para reescribir el sistema sin auditarlo.

------------------------------------------------------------------------

## 14. Prompt operativo para ejecutar esta tarea con un agente de código

> Analiza este documento y el proyecto LazUs existente. Primero
> inspecciona la implementación real del catálogo de prompts, sus
> schemas, seeds, configuración, selección diaria, respuestas y fechas
> especiales. No modifiques código hasta presentar un breve diagnóstico
> de compatibilidad.
>
> Después implementa la evolución editorial del catálogo: actualiza los
> prompts conservados manteniendo sus slugs, excluye los que se indican
> como retirados sin borrar su historial, y agrega los nuevos prompts
> con slugs únicos y metadatos válidos.
>
> Reutiliza los tipos de input existentes. Para `choice` y `prediction`,
> verifica que `promptConfig` y el flujo de respuestas soporten las
> interacciones descritas. No declares funcional una predicción si no
> existe una respuesta real de la pareja y una revelación posterior. Si
> una mejora exige migración o cambios de backend/UI, sepárala de la
> limpieza editorial y explica su impacto.
>
> Revisa la lógica de fechas especiales y propone una implementación
> compatible para aniversarios, cumpleaños y fechas personalizadas. No
> asumas que el schema actual lo soporta. Considera zona horaria,
> recurrencia, eventos coincidentes e idempotencia.
>
> Mantén compatibilidad con respuestas históricas, no ejecutes seeds
> contra producción y no hagas cambios destructivos. Al terminar,
> entrega un resumen de archivos modificados, prompts
> añadidos/retirados, decisiones técnicas, pruebas realizadas y pasos
> para ejecutar el seed en desarrollo.

------------------------------------------------------------------------

**Fin del documento.**
