# CONTEXTO — Detector de Artículos Duplicados (Boxer)

## 1. Stack Tecnológico

- **Framework:** React 18 (proyecto standalone con Vite)
- **Estilos:** Tailwind CSS via `@tailwindcss/vite`
- **Librería Excel:** `SheetJS (xlsx)` — lectura con `new Uint8Array(e.target.result)` + `type: "array"`, escritura con `XLSX.writeFile`
- **Deploy:** Vercel (configurado con `vercel.json`)
- **Sin backend** — todo el procesamiento es client-side

---

## 2. Arquitectura y Estructura

```
src/
├── utils/
│   ├── normalize.js   — normCode, compareIds, num, autoMap
│   ├── detect.js      — UnionFind + detectDuplicates
│   └── excel.js       — readFile, makeExcel
├── components/
│   ├── StepBar.jsx
│   ├── ColumnMapper.jsx
│   ├── SummaryCards.jsx
│   ├── DupGroupCard.jsx   — React.memo con areEqual explícito
│   ├── VerifyPanel.jsx
│   └── DownloadStep.jsx
└── App.jsx            — orquesta estado, flujo y lógica de negocio
```

- **Flujo lineal de 4 pasos** gestionado con `step` state: `upload → review → verify → download`
- **Estado principal (todo en `App`):**
  - `rows / cols / colMap` — lista del cliente cargada y mapeo de columnas
  - `dups / singles / picks` — resultado de detección y selecciones del usuario
  - `corrected / stockData` — archivos de salida generados en `confirm()`
  - `providerRows / providerCols / providerMap` — lista del proveedor para verificación cruzada (paso 3)
  - `isProcessing` — overlay de carga durante `detect()` y `confirm()`
- **Funciones puras en `src/utils/`:**
  - `normCode(v)` — normalización de códigos
  - `detectDuplicates(rows, colMap)` — algoritmo Union-Find (sin parámetros de descripción)
  - `autoMap(cols)` — auto-detección de columnas por nombre
  - `compareIds(a, b)` — comparación numérica/lexicográfica de IDs
- **Algoritmo:** Union-Find con path compression y union by rank; agrupa por `codArt` OR `codOrig` (transitivo)

---

## 3. Estado Actual — Funcionalidades implementadas

- ✅ Proyecto standalone Vite + React 18 + Tailwind CSS
- ✅ Deploy configurado en Vercel (`vercel.json`)
- ✅ Carga de archivo Excel/CSV con zona Drag & Drop (pasos 1 y 3)
- ✅ Mapeo manual de columnas con auto-detección por nombre
- ✅ Detección de duplicados por código artículo y/o código original (Union-Find transitivo)
- ✅ Normalización de códigos: ignora `. - /`, elimina ceros a la izquierda, uppercase, espacios respetados
- ✅ Tarjetas de resumen del análisis (total, grupos, duplicados, a eliminar)
- ✅ Revisión por grupo: tabla con selección manual + badge "nuevo" en artículo de mayor ID
- ✅ Auto-selección por ID mayor (artículo más reciente = correcto en Boxer)
- ✅ Overlay de procesamiento (`isProcessing`) con spinner durante detección y confirmación
- ✅ `DupGroupCard` con `React.memo` + `areEqual` explícito — sin lag al seleccionar en listas largas
- ✅ Callback `handlePick` estable con `useCallback` — no rompe memoización
- ✅ Pase de deduplicación final en `confirm()` — garantiza salida idempotente
- ✅ Descarga `Lista_Corregida.xlsx` (mismas columnas que el original, stock sumado al artículo conservado)
- ✅ Descarga `Carga_Stock.xlsx` — **solo** artículos que absorbieron duplicados; `Cantidad` = stock de los eliminados exclusivamente
- ✅ Verificación cruzada paso 3: compara lista corregida vs lista del proveedor
- ✅ Mapeo de columnas independiente para la lista del proveedor en paso 3
- ✅ Botón "← Volver a verificar" en paso 4

---

## 4. Decisiones de diseño tomadas (no revertir)

- **Descripción eliminada como criterio de agrupación** — generaba falsos negativos. Los artículos se agrupan estrictamente por `codArt` OR `codOrig`. `normDesc` y `descSimilarity` fueron eliminadas.
- **Sugerencia IA eliminada** — el botón "✦ Sugerir IA" y toda la integración con Anthropic API fueron removidos. La selección es siempre manual o por auto-selección de ID mayor.
- **`Carga_Stock.xlsx` solo contiene stock transferido** — no incluye singles ni el stock propio del artículo conservado. `Cantidad` = suma del stock de los artículos eliminados de ese grupo.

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
- La descripción **no se usa** en la detección — decisión firme, no revertir

### Detección
- Algoritmo Union-Find transitivo: dos artículos son duplicados si comparten `codArt` OR `codOrig`
- La salida de `confirm()` es **idempotente**: procesar la lista corregida no detecta nuevos duplicados
- `detectDuplicates(rows, colMap)` — sin parámetros `useDesc` ni `descThreshold`

### `Carga_Stock.xlsx` — regla de negocio estricta
- Solo se incluyen artículos que absorbieron al menos un duplicado (`_transferredStock > 0`)
- `Cantidad` = suma del stock de los artículos **eliminados** del grupo (no del total merged)
- Los singles (sin duplicados) nunca aparecen en este archivo
- En el segundo pase de deduplicación, si un candidato absorbe a otro, se suma el `_mergedStock` completo del absorbido como `_transferredStock`

### Verificación cruzada (paso 3)
- La lista del proveedor puede tener cabeceras con cualquier nombre → siempre mostrar mapeo propio
- Se compara por `normCode(codArt)` — para tolerar diferencias en `codOrig` entre sistemas
- Mostrar dos listas separadas: artículos que sobran y artículos que faltan

### Convenciones de código
- Leer archivos siempre con `new Uint8Array(e.target.result)` + `type: "array"` (no ArrayBuffer directo)
- `sheet_to_json` siempre con `{ defval: "" }` para evitar `undefined` en normalización
- `compareIds`: primero intentar comparación numérica, fallback a lexicográfica
- `DupGroupCard`: siempre usar `areEqual` explícito en `React.memo` que compare `picked` y `groupKey`
- `onPick` en `App`: siempre `useCallback` con dependencias vacías; firma `(groupKey, idx)`

---

## 6. Referencia de implementación
- El componente original monolítico está en `src/reference/detector_original.jsx` (solo para referencia histórica)
- La migración está completa — no hay inline styles, no hay lógica en el archivo de referencia activa
