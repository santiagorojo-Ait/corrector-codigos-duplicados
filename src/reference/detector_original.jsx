import { useState, useRef } from "react";
import * as XLSX from "xlsx";

/* ══════════════════════════════════════════
   NORMALIZACIÓN DE CÓDIGOS
   Según doc Boxer: se ignoran . - /
   Problema Excel: ceros a la izquierda
══════════════════════════════════════════ */
function normCode(v) {
  if (v == null || v === "") return "";
  // Boxer solo ignora . - / en la comparación de códigos (no espacios)
  let s = String(v).trim().replace(/[.\-\/]/g, "").toUpperCase();
  // Problema Excel: "00547" guardado como número 547 en algunas celdas
  s = s.replace(/^0+/, "") || "0";
  return s;
}

/* Normaliza descripción para comparación */
function normDesc(v) {
  if (v == null || v === "") return "";
  return String(v)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/* Similitud de descripción: palabras en común / total de palabras únicas */
function descSimilarity(a, b) {
  const wa = new Set(normDesc(a).split(" ").filter(w => w.length > 2));
  const wb = new Set(normDesc(b).split(" ").filter(w => w.length > 2));
  if (wa.size === 0 && wb.size === 0) return 1;
  if (wa.size === 0 || wb.size === 0) return 0;
  let common = 0;
  for (const w of wa) if (wb.has(w)) common++;
  return common / Math.max(wa.size, wb.size);
}

function num(v) {
  const n = parseFloat(v);
  return isNaN(n) ? 0 : n;
}

function compareIds(a, b) {
  const na = parseFloat(a), nb = parseFloat(b);
  if (!isNaN(na) && !isNaN(nb)) return na - nb;
  return String(a ?? "").localeCompare(String(b ?? ""));
}

function readFile(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = (e) => {
      try {
        const wb = XLSX.read(new Uint8Array(e.target.result), { type: "array" });
        const ws = wb.Sheets[wb.SheetNames[0]];
        resolve(XLSX.utils.sheet_to_json(ws, { defval: "" }));
      } catch (err) { reject(err); }
    };
    r.onerror = () => reject(new Error("Error leyendo archivo"));
    r.readAsArrayBuffer(file);
  });
}

function makeExcel(data, headers, filename) {
  const ws = XLSX.utils.json_to_sheet(data, { header: headers });
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Hoja1");
  XLSX.writeFile(wb, filename);
}

/* ══════════════════════════════════════════
   DETECCIÓN DE DUPLICADOS — LÓGICA BOXER

   Un artículo duplicado en Boxer ocurre cuando:
   - El proveedor cambió el código original → Boxer
     encuentra el mismo código de artículo pero
     distinto código original → crea uno nuevo
   - El proveedor cambió el código de artículo →
     Boxer no encuentra ninguno con esa clave → crea uno nuevo

   Por lo tanto, dos registros son duplicados si:
   A) Mismo código de artículo (normalizado)
   B) Mismo código original (normalizado) — pero solo si no es vacío
   C) (Opcional) La descripción es muy similar

   Usamos Union-Find para agrupar transitivamente:
   si A=B por código artículo y B=C por código original,
   los tres van al mismo grupo.
══════════════════════════════════════════ */
class UnionFind {
  constructor(n) {
    this.p = Array.from({ length: n }, (_, i) => i);
    this.r = new Array(n).fill(0);
  }
  find(x) {
    if (this.p[x] !== x) this.p[x] = this.find(this.p[x]);
    return this.p[x];
  }
  union(a, b) {
    const ra = this.find(a), rb = this.find(b);
    if (ra === rb) return;
    if (this.r[ra] < this.r[rb]) this.p[ra] = rb;
    else if (this.r[ra] > this.r[rb]) this.p[rb] = ra;
    else { this.p[rb] = ra; this.r[ra]++; }
  }
}

function detectDuplicates(rows, colMap, useDesc, descThreshold) {
  const enriched = rows.map((row, i) => ({
    ...row,
    _i: i,
    _nArt: normCode(row[colMap.codArt]),
    _nOrig: normCode(row[colMap.codOrig]),
    _desc: row[colMap.desc] ?? "",
  }));

  const uf = new UnionFind(enriched.length);

  /* Agrupar por código de artículo */
  const byArt = {};
  for (let i = 0; i < enriched.length; i++) {
    const k = enriched[i]._nArt;
    if (!k) continue;
    if (!byArt[k]) byArt[k] = [];
    byArt[k].push(i);
  }
  for (const idxs of Object.values(byArt)) {
    if (idxs.length < 2) continue;
    // Si usa descripción, solo une los que tienen descripción similar
    for (let j = 1; j < idxs.length; j++) {
      const a = idxs[0], b = idxs[j];
      if (!useDesc || descSimilarity(enriched[a]._desc, enriched[b]._desc) >= descThreshold) {
        uf.union(a, b);
      }
    }
  }

  /* Agrupar por código original (solo si no está vacío) */
  const byOrig = {};
  for (let i = 0; i < enriched.length; i++) {
    const k = enriched[i]._nOrig;
    if (!k || k === "0") continue; // ignorar vacíos/ceros
    if (!byOrig[k]) byOrig[k] = [];
    byOrig[k].push(i);
  }
  for (const idxs of Object.values(byOrig)) {
    if (idxs.length < 2) continue;
    for (let j = 1; j < idxs.length; j++) {
      const a = idxs[0], b = idxs[j];
      if (!useDesc || descSimilarity(enriched[a]._desc, enriched[b]._desc) >= descThreshold) {
        uf.union(a, b);
      }
    }
  }

  /* Construir componentes */
  const components = {};
  for (let i = 0; i < enriched.length; i++) {
    const root = uf.find(i);
    if (!components[root]) components[root] = [];
    components[root].push(enriched[i]);
  }

  const dups = {}, singles = [];
  let gIdx = 1;
  for (const arr of Object.values(components)) {
    if (arr.length > 1) {
      /* Etiqueta del grupo: códigos de artículo y original únicos */
      const arts = [...new Set(arr.map(r => r._nArt).filter(Boolean))];
      const origs = [...new Set(arr.map(r => r._nOrig).filter(Boolean))];
      const label = `Grupo ${gIdx++}: Art [${arts.join(" / ")}] · Orig [${origs.join(" / ")}]`;
      dups[label] = arr;
    } else {
      singles.push(arr[0]);
    }
  }
  return { dups, singles };
}

/* ══════════════════════════════════════════
   AUTO-MAPEO DE COLUMNAS
══════════════════════════════════════════ */
function autoMap(cols) {
  const m = { codInt: "", codArt: "", codOrig: "", desc: "", stock: "" };
  const n = s => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9\s]/g, " ").trim();
  for (const c of cols) {
    const l = n(c);
    if (!m.codInt && (l === "id" || l.includes("interno") || l === "nro" || l === "numero")) m.codInt = c;
    else if (!m.codOrig && (l === "original" || l.includes("original") || l === "nroori" || l === "cod orig")) m.codOrig = c;
    else if (!m.codArt && (l === "articulo" || l === "codigo" || l === "cod" || (l.includes("articulo") && !l.includes("original") && !l.includes("interno")) || (l.includes("proveedor") && !l.includes("nombre")))) m.codArt = c;
    else if (!m.desc && (l.includes("descrip") || l === "detalle" || l === "nombre")) m.desc = c;
    else if (!m.stock && (l.includes("stock") || l === "cantidad" || l === "cant" || l === "existencia")) m.stock = c;
  }
  return m;
}

/* ══════════════════════════════════════════
   UI COMPONENTS
══════════════════════════════════════════ */
const STEPS = ["upload", "review", "verify", "download"];
const STEP_LABELS = ["1. Cargar", "2. Revisar", "3. Verificar", "4. Descargar"];

function StepBar({ current }) {
  const ci = STEPS.indexOf(current);
  return (
    <div style={{ display: "flex", gap: 4, marginBottom: 24 }}>
      {STEP_LABELS.map((l, i) => (
        <div key={i} style={{
          flex: 1, textAlign: "center", padding: "8px 0", borderRadius: 6,
          fontSize: 12, fontWeight: 600,
          background: i === ci ? "#1a7a47" : i < ci ? "#c3e5d3" : "#e9eaef",
          color: i === ci ? "#fff" : i < ci ? "#1a7a47" : "#9b9bae",
        }}>{l}</div>
      ))}
    </div>
  );
}

function Sel({ value, onChange, options }) {
  return (
    <select value={value} onChange={e => onChange(e.target.value)}
      style={{ width: "100%", borderRadius: 6, border: "1px solid #d1d1da", padding: "7px 10px", fontSize: 13, background: "#fff" }}>
      <option value="">— Seleccionar —</option>
      {options.map(o => <option key={o} value={o}>{o}</option>)}
    </select>
  );
}

const thS = { textAlign: "left", padding: "5px 8px", borderBottom: "1px solid #ddd", fontWeight: 600, fontSize: 11, whiteSpace: "nowrap", background: "#f5f5f9" };
const tdS = { padding: "5px 8px", borderBottom: "1px solid #eee", fontSize: 12 };
const btnPri = { borderRadius: 7, padding: "10px 22px", fontSize: 14, fontWeight: 600, color: "#fff", background: "#1a7a47", border: "none", cursor: "pointer" };
const btnSec = { borderRadius: 7, padding: "10px 22px", fontSize: 14, fontWeight: 600, color: "#333", background: "#fff", border: "1px solid #ccc", cursor: "pointer" };

/* ══════════════════════════════════════════
   MAIN APP
══════════════════════════════════════════ */
export default function App() {
  const [step, setStep] = useState("upload");
  const [rows, setRows] = useState([]);
  const [cols, setCols] = useState([]);
  const [colMap, setColMap] = useState({ codInt: "", codArt: "", codOrig: "", desc: "", stock: "" });
  // Descripción usada internamente con umbral fijo del 50%
  const USE_DESC = true; const DESC_THRESHOLD = 0.5;
  const [dups, setDups] = useState({});
  const [singles, setSingles] = useState([]);
  const [picks, setPicks] = useState({});   // key → _i del artículo conservado
  const [corrected, setCorrected] = useState([]);
  const [stockData, setStockData] = useState([]);
  const [verifyMsg, setVerifyMsg] = useState(null);
  // Paso 3: lista del proveedor con su propio mapeo de columnas
  const [providerRows, setProviderRows] = useState([]);
  const [providerCols, setProviderCols] = useState([]);
  const [providerMap, setProviderMap] = useState({ codArt: "", codOrig: "" });
  const providerMapped = providerMap.codArt && providerMap.codOrig;
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const fileRef = useRef(null);
  const verifyRef = useRef(null);

  const mapped = colMap.codInt && colMap.codArt && colMap.codOrig && colMap.desc && colMap.stock;
  const dupKeys = Object.keys(dups);
  const allPicked = dupKeys.length > 0 && dupKeys.every(k => picks[k] != null);
  const totalDupArticles = dupKeys.reduce((s, k) => s + dups[k].length, 0);

  /* ── Carga de archivo ── */
  async function onUpload(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(""); setLoading(true);
    try {
      const data = await readFile(file);
      if (!data.length) { setError("Archivo vacío."); setLoading(false); return; }
      const c = Object.keys(data[0]);
      setCols(c); setRows(data);
      setColMap(autoMap(c));
      setDups({}); setSingles([]); setPicks({}); setVerifyMsg(null);
    } catch { setError("No se pudo leer el archivo."); }
    setLoading(false);
  }

  /* ── Detección ── */
  function detect() {
    if (!mapped) return;
    setError("");
    const { dups: d, singles: s } = detectDuplicates(rows, colMap, USE_DESC, DESC_THRESHOLD);
    setDups(d); setSingles(s);

    /* Auto-selección: el artículo con ID mayor (más nuevo, creado al final por Boxer) */
    const auto = {};
    for (const [k, arr] of Object.entries(d)) {
      let newest = arr[0];
      for (const it of arr) {
        if (compareIds(it[colMap.codInt], newest[colMap.codInt]) > 0) newest = it;
      }
      auto[k] = newest._i;
    }
    setPicks(auto);
    setStep("review");
  }

  /* ── Sugerencia IA para un grupo ── */
  async function suggestWithAI(groupKey) {
    const arr = dups[groupKey];
    setAiLoading(groupKey);

    const articles = arr.map((it, i) => ({
      idx: i,
      id: it[colMap.codInt],
      codArt: it[colMap.codArt],
      codOrig: it[colMap.codOrig],
      desc: it[colMap.desc],
      stock: it[colMap.stock],
    }));

    const prompt = `Sos un experto en el sistema Boxer para repuestos de autos. 
Tenés un grupo de artículos duplicados del catálogo de un proveedor. 
En Boxer, cuando el proveedor cambia el código de artículo o el código original en su lista de precios, el sistema crea un artículo nuevo. El artículo viejo queda con el precio desactualizado y el stock; el nuevo tiene los códigos actualizados pero puede tener stock 0 o no.
El artículo correcto a conservar es generalmente el más nuevo (ID más alto, aparece al final de la lista).

Artículos del grupo:
${JSON.stringify(articles, null, 2)}

Respondé SOLO con un JSON así (sin backticks, sin explicación):
{
  "conservar_idx": <número del índice del artículo a conservar>,
  "razon": "<explicación breve en español de por qué ese es el correcto>"
}`;

    try {
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: "claude-sonnet-4-6",
          max_tokens: 1000,
          messages: [{ role: "user", content: prompt }],
        }),
      });
      const data = await res.json();
      const text = data.content?.find(b => b.type === "text")?.text ?? "";
      const clean = text.replace(/```json|```/g, "").trim();
      const parsed = JSON.parse(clean);
      const chosenItem = arr[parsed.conservar_idx];
      if (chosenItem) {
        setPicks(p => ({ ...p, [groupKey]: chosenItem._i }));
        setDups(prev => {
          const next = { ...prev };
          next[groupKey] = arr.map(it =>
            it._i === chosenItem._i ? { ...it, _aiReason: parsed.razon } : it
          );
          return next;
        });
      }
    } catch {
      /* silently fail, user can pick manually */
    }
    setAiLoading(null);
  }

  /* ── Confirmar selección ── */
  function confirm() {
    // Paso 1: construir la lista candidata (elegidos de cada grupo + singles)
    const candidates = [];
    for (const s of singles) candidates.push({ ...s, _mergedStock: num(s[colMap.stock]) });
    for (const [k, arr] of Object.entries(dups)) {
      const keepIdx = picks[k];
      const kept = arr.find(x => x._i === keepIdx);
      const totalStock = arr.reduce((s, x) => s + num(x[colMap.stock]), 0);
      candidates.push({ ...kept, _mergedStock: totalStock });
    }

    /*
     * Paso 2: pase de deduplicación final sobre la lista candidata.
     *
     * Puede ocurrir que dos artículos "elegidos" de grupos distintos
     * compartan un código entre sí (edge case de agrupación transitiva
     * incompleta) o que un single y un elegido compartan código.
     * Este pase lo resuelve con la misma lógica: conserva el de ID mayor.
     *
     * También resuelve el bug de re-análisis: si se vuelve a cargar
     * la lista corregida, este pase garantiza que la salida sea idempotente.
     */
    const seenArt = {};   // normCode(codArt) → índice en candidates
    const seenOrig = {};  // normCode(codOrig) → índice en candidates
    const toMergeInto = new Array(candidates.length).fill(-1); // -1 = mantener

    for (let i = 0; i < candidates.length; i++) {
      const nArt = normCode(candidates[i][colMap.codArt]);
      const nOrig = normCode(candidates[i][colMap.codOrig]);

      let conflictIdx = -1;
      if (nArt && seenArt[nArt] != null) conflictIdx = seenArt[nArt];
      else if (nOrig && nOrig !== "0" && seenOrig[nOrig] != null) conflictIdx = seenOrig[nOrig];

      if (conflictIdx !== -1) {
        // Conservar el de ID mayor; el otro se fusiona en él
        const existingId = candidates[conflictIdx][colMap.codInt];
        const currentId = candidates[i][colMap.codInt];
        if (compareIds(currentId, existingId) > 0) {
          // El actual (i) es más nuevo: fusionar el anterior en el actual
          candidates[i]._mergedStock += candidates[conflictIdx]._mergedStock;
          toMergeInto[conflictIdx] = i;
          // Actualizar índices de seen para apuntar al nuevo ganador
          if (nArt) seenArt[nArt] = i;
          if (nOrig && nOrig !== "0") seenOrig[nOrig] = i;
        } else {
          // El existente es más nuevo: fusionar el actual en el existente
          candidates[conflictIdx]._mergedStock += candidates[i]._mergedStock;
          toMergeInto[i] = conflictIdx;
        }
      } else {
        if (nArt) seenArt[nArt] = i;
        if (nOrig && nOrig !== "0") seenOrig[nOrig] = i;
      }
    }

    // Paso 3: construir resultado final y lista de stock
    const result = [];
    const stk = [];
    for (let i = 0; i < candidates.length; i++) {
      if (toMergeInto[i] !== -1) continue; // este fue absorbido por otro
      const item = { ...candidates[i] };
      item[colMap.stock] = candidates[i]._mergedStock;
      delete item._mergedStock;
      delete item._i; delete item._nArt; delete item._nOrig;
      delete item._desc; delete item._aiReason;
      result.push(item);
      stk.push({
        "Código de proveedor": item[colMap.codArt] ?? "",
        "Código original": item[colMap.codOrig] ?? "",
        Cantidad: candidates[i]._mergedStock,
      });
    }

    result.sort((a, b) => String(a[colMap.codInt] ?? "").localeCompare(String(b[colMap.codInt] ?? "")));
    setCorrected(result); setStockData(stk); setVerifyMsg(null);
    setStep("verify");
  }

  /* ── Paso 3a: cargar lista del proveedor y mostrar mapeo de columnas ── */
  async function onProviderFileUpload(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setLoading(true);
    setVerifyMsg(null);
    try {
      const data = await readFile(file);
      if (!data.length) { setLoading(false); return; }
      const pcols = Object.keys(data[0]);
      setProviderRows(data);
      setProviderCols(pcols);
      // Auto-mapeo para la lista del proveedor
      setProviderMap(autoMap(pcols));
    } catch { setVerifyMsg({ ok: false, title: "No se pudo leer el archivo.", details: null }); }
    setLoading(false);
    if (verifyRef.current) verifyRef.current.value = "";
  }

  /* ── Paso 3b: correr la comparación con el mapeo elegido ── */
  function runVerify() {
    if (!providerMapped || !providerRows.length) return;

    // Claves normalizadas de la lista del proveedor
    const providerKeys = new Set(
      providerRows.map(r => normCode(r[providerMap.codArt]) + "|" + normCode(r[providerMap.codOrig]))
    );
    const providerArtCodes = new Set(
      providerRows.map(r => normCode(r[providerMap.codArt])).filter(Boolean)
    );

    // En la lista corregida pero NO en la del proveedor
    const notInProvider = corrected.filter(r => {
      const key = normCode(r[colMap.codArt]) + "|" + normCode(r[colMap.codOrig]);
      return !providerKeys.has(key) && !providerArtCodes.has(normCode(r[colMap.codArt]));
    });

    // En la lista del proveedor pero NO en la corregida
    const correctedArtCodes = new Set(
      corrected.map(r => normCode(r[colMap.codArt])).filter(Boolean)
    );
    const notInCorrected = providerRows.filter(r =>
      !correctedArtCodes.has(normCode(r[providerMap.codArt]))
    );

    const allOk = notInProvider.length === 0 && notInCorrected.length === 0;

    setVerifyMsg({
      ok: allOk,
      title: allOk
        ? `Verificación exitosa: la lista corregida (${corrected.length} artículos) coincide con la lista del proveedor (${providerRows.length} artículos).`
        : `Se encontraron diferencias entre la lista corregida y la del proveedor.`,
      details: allOk ? null : [
        {
          heading: `En la lista corregida pero NO en la del proveedor (${notInProvider.length}):`,
          items: notInProvider.map(r => `ID ${r[colMap.codInt]} · Art: ${r[colMap.codArt]} · Orig: ${r[colMap.codOrig]} · ${r[colMap.desc]}`),
        },
        {
          heading: `En la lista del proveedor pero NO en la corregida (${notInCorrected.length}):`,
          items: notInCorrected.map(r => `Art: ${r[providerMap.codArt]} · Orig: ${r[providerMap.codOrig]}`),
        },
      ],
    });
  }

  /* ── Descargas ── */
  function dlCorrected() {
    const hdr = cols.length ? cols : Object.keys(corrected[0] || {});
    makeExcel(corrected.map(r => { const o = {}; for (const h of hdr) o[h] = r[h] ?? ""; return o; }), hdr, "Lista_Corregida.xlsx");
  }
  function dlStock() {
    makeExcel(stockData, ["Código de proveedor", "Código original", "Cantidad"], "Carga_Stock.xlsx");
  }
  function reset() {
    setStep("upload"); setRows([]); setCols([]); setDups({}); setSingles([]);
    setPicks({}); setCorrected([]); setStockData([]); setVerifyMsg(null); setError("");
    setProviderRows([]); setProviderCols([]); setProviderMap({ codArt: "", codOrig: "" });
    if (fileRef.current) fileRef.current.value = "";
  }

  /* ═══════════════ RENDER ═══════════════ */
  return (
    <div style={{ maxWidth: 980, margin: "0 auto", padding: "20px 16px", fontFamily: "'Inter', system-ui, sans-serif" }}>
      <h1 style={{ fontSize: 20, fontWeight: 700, margin: "0 0 2px", color: "#151528" }}>Detector de Artículos Duplicados</h1>
      <p style={{ fontSize: 12, margin: "0 0 20px", color: "#8a8a9e" }}>
        Boxer · Identidad = Proveedor + Cód. Artículo + Cód. Original · Normaliza <code style={{ background: "#f0f0f5", padding: "1px 4px", borderRadius: 3 }}>. - /</code> y ceros iniciales
      </p>

      <StepBar current={step} />

      {error && <div style={{ borderRadius: 8, padding: "10px 14px", marginBottom: 16, fontSize: 13, background: "#fdeaea", color: "#b91c1c", border: "1px solid #f5c6c6" }}>{error}</div>}
      {loading && <div style={{ textAlign: "center", padding: 16, fontSize: 13, color: "#8a8a9e" }}>Procesando...</div>}

      {/* ════ STEP 1: UPLOAD ════ */}
      {step === "upload" && (
        <div>
          <div style={{ border: "2px dashed #c5c5d3", borderRadius: 10, padding: "28px 20px", textAlign: "center", marginBottom: 20, background: "#f9f9fc" }}>
            <p style={{ fontSize: 14, fontWeight: 600, margin: "0 0 4px" }}>Subí el Excel de artículos del proveedor</p>
            <p style={{ fontSize: 12, margin: "0 0 12px", color: "#8a8a9e" }}>Código interno, código artículo, código original, descripción, stock</p>
            <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" onChange={onUpload} style={{ fontSize: 13 }} />
          </div>

          {cols.length > 0 && (
            <div style={{ borderRadius: 10, padding: 20, background: "#f4f5f9", border: "1px solid #dddde6", marginBottom: 16 }}>
              <p style={{ fontSize: 13, fontWeight: 700, margin: "0 0 12px" }}>
                Mapeá las columnas <span style={{ fontWeight: 400, color: "#8a8a9e" }}>({rows.length} filas)</span>
              </p>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 16 }}>
                {[
                  { key: "codInt", label: "Código interno (ID)" },
                  { key: "codArt", label: "Código artículo (proveedor)" },
                  { key: "codOrig", label: "Código original" },
                  { key: "desc", label: "Descripción" },
                  { key: "stock", label: "Stock" },
                ].map(f => (
                  <div key={f.key}>
                    <label style={{ display: "block", fontSize: 12, fontWeight: 600, marginBottom: 3, color: "#444" }}>{f.label}</label>
                    <Sel value={colMap[f.key]} onChange={v => setColMap(p => ({ ...p, [f.key]: v }))} options={cols} />
                  </div>
                ))}
              </div>

              <button onClick={detect} disabled={!mapped}
                style={{ ...btnPri, background: mapped ? "#1a7a47" : "#b0b0b0", cursor: mapped ? "pointer" : "not-allowed" }}>
                Detectar duplicados
              </button>
            </div>
          )}

          {/* Vista previa */}
          {rows.length > 0 && (
            <div style={{ borderRadius: 8, overflow: "hidden", border: "1px solid #dddde6" }}>
              <div style={{ background: "#edeef3", padding: "6px 12px", fontSize: 12, fontWeight: 600, color: "#555" }}>Vista previa (5 filas)</div>
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse" }}>
                  <thead><tr>{cols.map(c => <th key={c} style={thS}>{c}</th>)}</tr></thead>
                  <tbody>{rows.slice(0, 5).map((r, i) => (
                    <tr key={i}>{cols.map(c => <td key={c} style={{ ...tdS, maxWidth: 200, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{String(r[c] ?? "")}</td>)}</tr>
                  ))}</tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ════ STEP 2: REVIEW ════ */}
      {step === "review" && (
        <div>
          {/* ── Tarjetas de resumen ── */}
          <div style={{ display: "grid", gridTemplateColumns: dupKeys.length === 0 ? "repeat(3, 1fr)" : "repeat(4, 1fr)", gap: 8, marginBottom: 16 }}>
            {[
              { label: "Artículos en total", value: rows.length, color: "#151528" },
              { label: "Grupos de duplicados", value: dupKeys.length, color: dupKeys.length > 0 ? "#c47a00" : "#1a7a47" },
              { label: "Artículos duplicados", value: totalDupArticles, color: dupKeys.length > 0 ? "#c47a00" : "#1a7a47" },
              ...(dupKeys.length > 0 ? [{ label: "Se eliminarán", value: totalDupArticles - dupKeys.length, color: "#b91c1c" }] : []),
            ].map(s => (
              <div key={s.label} style={{ borderRadius: 8, padding: "12px 14px", background: "#fff", border: "1px solid #dddde6" }}>
                <div style={{ fontSize: 22, fontWeight: 700, color: s.color }}>{s.value}</div>
                <div style={{ fontSize: 11, color: "#8a8a9e", marginTop: 2 }}>{s.label}</div>
              </div>
            ))}
          </div>

          {dupKeys.length === 0 ? (
            <div style={{ textAlign: "center", borderRadius: 10, padding: "32px 20px", background: "#edf8f2" }}>
              <p style={{ fontSize: 16, fontWeight: 700, color: "#1a7a47", margin: "0 0 6px" }}>✓ Sin duplicados</p>
              <p style={{ fontSize: 13, color: "#6b7b73" }}>No se encontraron artículos duplicados.</p>
              <button onClick={() => setStep("upload")} style={{ marginTop: 12, background: "none", border: "none", color: "#1a7a47", fontWeight: 600, fontSize: 13, cursor: "pointer", textDecoration: "underline" }}>← Volver</button>
            </div>
          ) : (
            <>
              <div style={{ borderRadius: 8, padding: "10px 14px", marginBottom: 14, background: "#fef7e8", border: "1px solid #f0cc6a", fontSize: 13 }}>
                Se preseleccionó el artículo con <strong>ID mayor</strong> como el correcto (el más reciente en Boxer).
                Podés cambiar la selección o usar <strong>✦ Sugerir IA</strong> para que analice el grupo.
              </div>

              <div style={{ maxHeight: 540, overflowY: "auto" }}>
                {dupKeys.map(k => {
                  const arr = dups[k];
                  const totalStock = arr.reduce((s, x) => s + num(x[colMap.stock]), 0);
                  const aiReason = arr.find(it => it._aiReason)?._aiReason;
                  return (
                    <div key={k} style={{ borderRadius: 8, overflow: "hidden", marginBottom: 14, border: "1px solid #d5d5de" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 12px", background: "#edeef3", flexWrap: "wrap", gap: 6 }}>
                        <span style={{ fontSize: 12, fontWeight: 700, color: "#333" }}>{k}</span>
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <span style={{ fontSize: 11, color: "#777" }}>{arr.length} reg. · Stock total: {totalStock}</span>
                          <button onClick={() => suggestWithAI(k)} disabled={aiLoading === k}
                            style={{ fontSize: 11, fontWeight: 600, padding: "3px 10px", borderRadius: 5, border: "1px solid #1a7a47", background: aiLoading === k ? "#eee" : "#fff", color: "#1a7a47", cursor: aiLoading === k ? "default" : "pointer" }}>
                            {aiLoading === k ? "Analizando..." : "✦ Sugerir IA"}
                          </button>
                        </div>
                      </div>
                      {aiReason && (
                        <div style={{ padding: "6px 12px", background: "#f0faf5", fontSize: 12, color: "#1a7a47", borderBottom: "1px solid #c3e5d3" }}>
                          ✦ <strong>IA:</strong> {aiReason}
                        </div>
                      )}
                      <div style={{ overflowX: "auto" }}>
                        <table style={{ width: "100%", borderCollapse: "collapse" }}>
                          <thead>
                            <tr>
                              <th style={{ ...thS, width: 50 }}>Conservar</th>
                              <th style={thS}>ID</th>
                              <th style={thS}>Cód. Artículo</th>
                              <th style={thS}>Cód. Original</th>
                              <th style={{ ...thS, maxWidth: 260 }}>Descripción</th>
                              <th style={thS}>Stock</th>
                            </tr>
                          </thead>
                          <tbody>
                            {arr.map(it => {
                              const sel = picks[k] === it._i;
                              const isNewest = !arr.some(x => x._i !== it._i && compareIds(x[colMap.codInt], it[colMap.codInt]) > 0);
                              return (
                                <tr key={it._i} onClick={() => setPicks(p => ({ ...p, [k]: it._i }))}
                                  style={{ cursor: "pointer", background: sel ? "#e2f5eb" : "transparent", transition: "background .1s" }}>
                                  <td style={tdS}><input type="radio" checked={sel} readOnly style={{ accentColor: "#1a7a47" }} /></td>
                                  <td style={{ ...tdS, fontWeight: 700 }}>
                                    {it[colMap.codInt]}
                                    {isNewest && <span style={{ marginLeft: 4, fontSize: 10, padding: "1px 5px", borderRadius: 6, background: "#d4f5e2", color: "#166534", fontWeight: 700 }}>nuevo</span>}
                                  </td>
                                  <td style={{ ...tdS, fontFamily: "monospace" }}>{it[colMap.codArt]}</td>
                                  <td style={{ ...tdS, fontFamily: "monospace" }}>{it[colMap.codOrig]}</td>
                                  <td style={{ ...tdS, maxWidth: 260, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={it[colMap.desc]}>{it[colMap.desc]}</td>
                                  <td style={tdS}>{it[colMap.stock]}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div style={{ display: "flex", gap: 12, marginTop: 16, alignItems: "center" }}>
                <button onClick={() => setStep("upload")} style={btnSec}>← Volver</button>
                <button onClick={confirm} disabled={!allPicked}
                  style={{ ...btnPri, opacity: allPicked ? 1 : 0.5, cursor: allPicked ? "pointer" : "not-allowed" }}>
                  Confirmar selección ({dupKeys.length} grupos) →
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {/* ════ STEP 3: VERIFY ════ */}
      {step === "verify" && (
        <div>
          {/* ── Resumen de la corrección ── */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8, marginBottom: 16 }}>
            {[
              { label: "Artículos originales", value: rows.length, color: "#151528" },
              { label: "Lista corregida", value: corrected.length, color: "#1a7a47" },
              { label: "Duplicados eliminados", value: rows.length - corrected.length, color: "#b91c1c" },
              { label: "Entradas de stock", value: stockData.length, color: "#2e6db8" },
            ].map(s => (
              <div key={s.label} style={{ borderRadius: 8, padding: "12px 14px", background: "#fff", border: "1px solid #dddde6" }}>
                <div style={{ fontSize: 22, fontWeight: 700, color: s.color }}>{s.value}</div>
                <div style={{ fontSize: 11, color: "#8a8a9e", marginTop: 2 }}>{s.label}</div>
              </div>
            ))}
          </div>

          {/* Preview stock */}
          {stockData.length > 0 && (
            <div style={{ marginBottom: 16, borderRadius: 8, overflow: "hidden", border: "1px solid #dddde6" }}>
              <div style={{ background: "#edeef3", padding: "6px 12px", fontSize: 12, fontWeight: 600, color: "#555" }}>Vista previa — Plantilla de stock Boxer</div>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead><tr><th style={thS}>Código de proveedor</th><th style={thS}>Código original</th><th style={thS}>Cantidad</th></tr></thead>
                <tbody>
                  {stockData.slice(0, 8).map((r, i) => (
                    <tr key={i}>
                      <td style={{ ...tdS, fontFamily: "monospace" }}>{r["Código de proveedor"]}</td>
                      <td style={{ ...tdS, fontFamily: "monospace" }}>{r["Código original"]}</td>
                      <td style={{ ...tdS, fontWeight: 600 }}>{r.Cantidad}</td>
                    </tr>
                  ))}
                  {stockData.length > 8 && <tr><td colSpan={3} style={{ ...tdS, textAlign: "center", color: "#888", fontStyle: "italic" }}>...y {stockData.length - 8} más</td></tr>}
                </tbody>
              </table>
            </div>
          )}

          {/* ── Verificación contra lista del proveedor ── */}
          <div style={{ borderRadius: 10, padding: 16, marginBottom: 16, background: "#f4f5f9", border: "1px solid #dddde6" }}>
            <p style={{ fontSize: 13, fontWeight: 700, margin: "0 0 4px" }}>Verificar contra lista del proveedor (opcional)</p>
            <p style={{ fontSize: 12, margin: "0 0 12px", color: "#6b6b80" }}>
              Subí la lista original del proveedor para corroborar que la lista corregida no tenga artículos ausentes ni artículos de más respecto a la del proveedor.
            </p>
            <input ref={verifyRef} type="file" accept=".xlsx,.xls,.csv" onChange={onProviderFileUpload} style={{ fontSize: 13 }} />

            {/* Mapeo de columnas de la lista del proveedor */}
            {providerCols.length > 0 && (
              <div style={{ marginTop: 14, borderTop: "1px solid #dddde6", paddingTop: 14 }}>
                <p style={{ fontSize: 12, fontWeight: 700, margin: "0 0 10px", color: "#333" }}>
                  Mapeá las columnas de la lista del proveedor
                  <span style={{ fontWeight: 400, color: "#8a8a9e", marginLeft: 6 }}>({providerRows.length} filas · columnas: {providerCols.join(", ")})</span>
                </p>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 12 }}>
                  {[
                    { key: "codArt", label: "Código artículo (proveedor)" },
                    { key: "codOrig", label: "Código original" },
                  ].map(f => (
                    <div key={f.key}>
                      <label style={{ display: "block", fontSize: 12, fontWeight: 600, marginBottom: 3, color: "#444" }}>{f.label}</label>
                      <Sel value={providerMap[f.key]} onChange={v => setProviderMap(p => ({ ...p, [f.key]: v }))} options={providerCols} />
                    </div>
                  ))}
                </div>
                <button onClick={runVerify} disabled={!providerMapped}
                  style={{ ...btnPri, fontSize: 13, padding: "8px 20px", background: providerMapped ? "#1a7a47" : "#b0b0b0", cursor: providerMapped ? "pointer" : "not-allowed" }}>
                  Comparar listas
                </button>
              </div>
            )}
          </div>

          {verifyMsg && (
            <div style={{ borderRadius: 8, padding: "14px 16px", marginBottom: 16, fontSize: 13, background: verifyMsg.ok ? "#e8f8ee" : "#fef7e8", border: `1px solid ${verifyMsg.ok ? "#8fd4a8" : "#f0cc6a"}` }}>
              {verifyMsg.ok ? "✓ " : "⚠ "}<strong>{verifyMsg.title}</strong>
              {verifyMsg.details && verifyMsg.details.map((d, i) => (
                <div key={i} style={{ marginTop: 10 }}>
                  <div style={{ fontWeight: 600, fontSize: 12, marginBottom: 4, color: d.items.length > 0 ? "#b91c1c" : "#555" }}>{d.heading}</div>
                  {d.items.length === 0
                    ? <div style={{ fontSize: 12, color: "#1a7a47" }}>✓ Ninguno.</div>
                    : <ul style={{ margin: 0, paddingLeft: 20, fontSize: 12 }}>
                        {d.items.slice(0, 8).map((it, j) => <li key={j} style={{ marginBottom: 2 }}>{it}</li>)}
                        {d.items.length > 8 && <li style={{ color: "#888" }}>...y {d.items.length - 8} más</li>}
                      </ul>
                  }
                </div>
              ))}
            </div>
          )}

          <div style={{ display: "flex", gap: 12 }}>
            <button onClick={() => setStep("review")} style={btnSec}>← Volver a revisar</button>
            <button onClick={() => setStep("download")} style={btnPri}>Descargar archivos →</button>
          </div>
        </div>
      )}

      {/* ════ STEP 4: DOWNLOAD ════ */}
      {step === "download" && (
        <div style={{ textAlign: "center", padding: "32px 0" }}>
          <div style={{ fontSize: 44, marginBottom: 8 }}>✅</div>
          <p style={{ fontSize: 16, fontWeight: 700, color: "#1a7a47", margin: "0 0 24px" }}>Archivos listos</p>
          <div style={{ display: "flex", gap: 16, justifyContent: "center", flexWrap: "wrap" }}>
            <button onClick={dlCorrected} style={{ borderRadius: 10, padding: "16px 28px", fontSize: 14, fontWeight: 700, color: "#fff", background: "#1a7a47", border: "none", cursor: "pointer", minWidth: 230 }}>
              📄 Lista corregida<br /><span style={{ fontSize: 12, fontWeight: 400, opacity: 0.85 }}>{corrected.length} artículos sin duplicados</span>
            </button>
            <button onClick={dlStock} style={{ borderRadius: 10, padding: "16px 28px", fontSize: 14, fontWeight: 700, color: "#fff", background: "#2e6db8", border: "none", cursor: "pointer", minWidth: 230 }}>
              📦 Carga de stock<br /><span style={{ fontSize: 12, fontWeight: 400, opacity: 0.85 }}>{stockData.length} entradas · formato plantilla Boxer</span>
            </button>
          </div>
          <button onClick={reset} style={{ marginTop: 24, background: "none", border: "none", color: "#1a7a47", fontWeight: 600, fontSize: 13, cursor: "pointer", textDecoration: "underline" }}>
            Procesar otro archivo
          </button>
        </div>
      )}
    </div>
  );
}
