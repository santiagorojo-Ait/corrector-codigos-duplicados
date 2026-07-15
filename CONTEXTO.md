# CONTEXTO — Detector de Artículos Duplicados (Boxer)

## 1. Stack Tecnológico

- **Framework:** React 18 (actualmente como JSX artifact en Claude.ai → migrar a proyecto standalone)
- **Estilos:** migrar a **Tailwind CSS** (actualmente inline styles puros, sin clases)
- **Librería Excel:** `SheetJS (xlsx)` — lectura con `new Uint8Array(e.target.result)` + `type: "array"`, escritura con `XLSX.writeFile`
- **IA opcional:** Anthropic API `/v1/messages`, modelo `claude-sonnet-4-6`, llamada directa desde el cliente
- **Deploy target:** Vercel
- **Sin backend** — todo el procesamiento es client-side

---

## 2. Arquitectura y Estructura

- **Un solo componente:** `App` (monolítico por restricciones del artifact — al migrar, separar en componentes)
- **Flujo lineal de 4 pasos** gestionado con `step` state: `upload → review → verify → download`
- **Estado principal (todo en `App`):**
  - `rows / cols / colMap` — lista del cliente cargada y mapeo de columnas
  - `dups / singles / picks` — resultado de detección y selecciones del usuario
  - `corrected / stockData` — archivos de salida generados en `confirm()`
  - `providerRows / providerCols / providerMap` — lista del proveedor para verificación cruzada (paso 3), con mapeo propio independiente
- **Funciones puras clave** (extraer como utils al migrar):
  - `normCode(v)` — normalización de códigos
  - `normDesc(v)` + `descSimilarity(a, b)` — similitud de descripciones
  - `detectDuplicates(rows, colMap, useDesc, threshold)` — algoritmo Union-Find
  - `autoMap(cols)` — auto-detección de columnas por nombre
  - `compareIds(a, b)` — comparación numérica/lexicográfica de IDs
- **Algoritmo:** Union-Find con path compression y union by rank; agrupa por `codArt` OR `codOrig` (transitivo)

---

## 3. Estado Actual — Funcionalidades terminadas

- ✅ Carga de archivo Excel/CSV con vista previa (5 filas)
- ✅ Mapeo manual de columnas con auto-detección por nombre
- ✅ Detección de duplicados por código artículo, código original, o ambos (Union-Find transitivo)
- ✅ Normalización de códigos: ignora `. - /`, elimina ceros a la izquierda, uppercase
- ✅ Filtro interno por similitud de descripción (umbral 50%, no expuesto al usuario)
- ✅ Tarjetas de resumen del análisis (total, grupos, duplicados, a eliminar)
- ✅ Revisión por grupo: tabla con selección manual + badge "nuevo" en artículo de mayor ID
- ✅ Auto-selección por ID mayor (artículo más reciente = correcto en Boxer)
- ✅ Sugerencia IA por grupo (botón "✦ Sugerir IA" → llama a Anthropic API)
- ✅ Pase de deduplicación final en `confirm()` — garantiza salida idempotente
- ✅ Descarga `Lista_Corregida.xlsx` (mismas columnas que el original, stock sumado)
- ✅ Descarga `Carga_Stock.xlsx` (formato plantilla Boxer: Código de proveedor / Código original / Cantidad)
- ✅ Verificación cruzada paso 3: compara lista corregida vs lista del proveedor
- ✅ Mapeo de columnas independiente para la lista del proveedor en paso 3
- ✅ Documentación en `.docx` generada (8 páginas)

---

## 4. Próximos Pasos / Pendientes

- 🔲 **Migración a proyecto React standalone** con Tailwind CSS (reemplazar todos los inline styles)
- 🔲 Separar en componentes: `StepBar`, `ColumnMapper`, `DupGroupCard`, `SummaryCards`, `VerifyPanel`, `DownloadStep`
- 🔲 Extraer funciones puras a `src/utils/` (normalización, detección, Excel I/O)
- 🔲 Configurar deploy en Vercel
- 🔲 (Opcional) Mover la llamada a Anthropic API a una API Route de Next.js para no exponer la key en el cliente

---

## 5. Reglas del Proyecto

### Lógica de negocio Boxer (no negociable)
- **Identidad de artículo en Boxer:** `Proveedor + Código artículo + Código original` — si cualquiera cambia, Boxer crea un artículo nuevo
- **Artículo correcto = ID mayor** (el más reciente en la BD, creado al final por Boxer tras la importación con códigos actualizados)
- **El stock NO es criterio de selección** — el artículo viejo típicamente tiene el stock, pero eso no lo hace el correcto
- **El stock de los eliminados se suma al conservado** y se exporta en `Carga_Stock.xlsx`
- **La lista corregida no se importa directamente a Boxer** — los duplicados se resuelven manualmente en `Proveedores → Artículos duplicados`; el archivo de stock se carga después vía carga masiva

### Normalización de códigos
- Se ignoran: `. - /` (documentado en Boxer)
- Se eliminan ceros a la izquierda (problema de Excel con códigos numéricos)
- Los **espacios se respetan** (quitarlos generó falsos positivos en versiones anteriores — bug ya corregido)
- Descripción usada internamente al 50% de similitud — **no exponer como opción al usuario**

### Detección
- Algoritmo Union-Find transitivo: dos artículos son duplicados si comparten `codArt` OR `codOrig`
- La salida de `confirm()` es **idempotente**: procesar la lista corregida no detecta nuevos duplicados
- Grupos con descripciones muy distintas (< 50% similitud) no se agrupan aunque compartan código — evita falsos positivos

### Verificación cruzada (paso 3)
- La lista del proveedor puede tener cabeceras con cualquier nombre → siempre mostrar mapeo propio
- Se compara por `normCode(codArt)` — no por clave compuesta — para tolerar diferencias en `codOrig` entre sistemas
- Mostrar dos listas separadas: artículos que sobran y artículos que faltan

### Convenciones de código
- Leer archivos siempre con `new Uint8Array(e.target.result)` + `type: "array"` (no ArrayBuffer directo)
- `sheet_to_json` siempre con `{ defval: "" }` para evitar `undefined` en normalización
- `compareIds`: primero intentar comparación numérica, fallback a lexicográfica

## 6. Referencia de implementación
- El componente original completo está en `src/reference/detector_original.jsx`
- La migración consiste en: separar en componentes, reemplazar inline styles por Tailwind, extraer utils
- NO reescribir la lógica de negocio — solo refactorizar estructura y estilos