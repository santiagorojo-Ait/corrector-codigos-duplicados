import { useState, useRef } from "react";

import { normCode, compareIds, num, autoMap } from "./utils/normalize";
import { detectDuplicates } from "./utils/detect";
import { readFile, makeExcel } from "./utils/excel";

import StepBar from "./components/StepBar";
import ColumnMapper from "./components/ColumnMapper";
import SummaryCards from "./components/SummaryCards";
import DupGroupCard from "./components/DupGroupCard";
import VerifyPanel from "./components/VerifyPanel";
import DownloadStep from "./components/DownloadStep";

const USE_DESC = true;
const DESC_THRESHOLD = 0.5;

const thCls = "text-left px-2 py-1.5 border-b border-gray-200 text-xs font-semibold whitespace-nowrap bg-gray-50";
const tdCls = "px-2 py-1.5 border-b border-gray-100 text-xs overflow-hidden text-ellipsis whitespace-nowrap max-w-[200px]";

export default function App() {
  const [step, setStep] = useState("upload");

  const [rows, setRows] = useState([]);
  const [cols, setCols] = useState([]);
  const [colMap, setColMap] = useState({ codInt: "", codArt: "", codOrig: "", desc: "", stock: "" });

  const [dups, setDups] = useState({});
  const [singles, setSingles] = useState([]);
  const [picks, setPicks] = useState({});

  const [corrected, setCorrected] = useState([]);
  const [stockData, setStockData] = useState([]);
  const [verifyMsg, setVerifyMsg] = useState(null);

  const [providerRows, setProviderRows] = useState([]);
  const [providerCols, setProviderCols] = useState([]);
  const [providerMap, setProviderMap] = useState({ codArt: "", codOrig: "" });

  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [aiLoading, setAiLoading] = useState(null);

  const fileRef = useRef(null);
  const verifyRef = useRef(null);

  const mapped = colMap.codInt && colMap.codArt && colMap.codOrig && colMap.desc && colMap.stock;
  const providerMapped = providerMap.codArt && providerMap.codOrig;
  const dupKeys = Object.keys(dups);
  const allPicked = dupKeys.length > 0 && dupKeys.every(k => picks[k] != null);
  const totalDupArticles = dupKeys.reduce((s, k) => s + dups[k].length, 0);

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

  function detect() {
    if (!mapped) return;
    setError("");
    const { dups: d, singles: s } = detectDuplicates(rows, colMap, USE_DESC, DESC_THRESHOLD);
    setDups(d); setSingles(s);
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
    } catch { /* silently fail — user can pick manually */ }
    setAiLoading(null);
  }

  function confirm() {
    const candidates = [];
    for (const s of singles) candidates.push({ ...s, _mergedStock: num(s[colMap.stock]) });
    for (const [k, arr] of Object.entries(dups)) {
      const keepIdx = picks[k];
      const kept = arr.find(x => x._i === keepIdx);
      const totalStock = arr.reduce((s, x) => s + num(x[colMap.stock]), 0);
      candidates.push({ ...kept, _mergedStock: totalStock });
    }

    const seenArt = {}, seenOrig = {};
    const toMergeInto = new Array(candidates.length).fill(-1);
    for (let i = 0; i < candidates.length; i++) {
      const nArt = normCode(candidates[i][colMap.codArt]);
      const nOrig = normCode(candidates[i][colMap.codOrig]);
      let conflictIdx = -1;
      if (nArt && seenArt[nArt] != null) conflictIdx = seenArt[nArt];
      else if (nOrig && nOrig !== "0" && seenOrig[nOrig] != null) conflictIdx = seenOrig[nOrig];
      if (conflictIdx !== -1) {
        const existingId = candidates[conflictIdx][colMap.codInt];
        const currentId = candidates[i][colMap.codInt];
        if (compareIds(currentId, existingId) > 0) {
          candidates[i]._mergedStock += candidates[conflictIdx]._mergedStock;
          toMergeInto[conflictIdx] = i;
          if (nArt) seenArt[nArt] = i;
          if (nOrig && nOrig !== "0") seenOrig[nOrig] = i;
        } else {
          candidates[conflictIdx]._mergedStock += candidates[i]._mergedStock;
          toMergeInto[i] = conflictIdx;
        }
      } else {
        if (nArt) seenArt[nArt] = i;
        if (nOrig && nOrig !== "0") seenOrig[nOrig] = i;
      }
    }

    const result = [], stk = [];
    for (let i = 0; i < candidates.length; i++) {
      if (toMergeInto[i] !== -1) continue;
      const item = { ...candidates[i] };
      item[colMap.stock] = candidates[i]._mergedStock;
      delete item._mergedStock; delete item._i; delete item._nArt;
      delete item._nOrig; delete item._desc; delete item._aiReason;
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

  async function onProviderFileUpload(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setLoading(true); setVerifyMsg(null);
    try {
      const data = await readFile(file);
      if (!data.length) { setLoading(false); return; }
      const pcols = Object.keys(data[0]);
      setProviderRows(data); setProviderCols(pcols);
      setProviderMap(autoMap(pcols));
    } catch { setVerifyMsg({ ok: false, title: "No se pudo leer el archivo.", details: null }); }
    setLoading(false);
    if (verifyRef.current) verifyRef.current.value = "";
  }

  function runVerify() {
    if (!providerMapped || !providerRows.length) return;
    const providerKeys = new Set(
      providerRows.map(r => normCode(r[providerMap.codArt]) + "|" + normCode(r[providerMap.codOrig]))
    );
    const providerArtCodes = new Set(
      providerRows.map(r => normCode(r[providerMap.codArt])).filter(Boolean)
    );
    const notInProvider = corrected.filter(r => {
      const key = normCode(r[colMap.codArt]) + "|" + normCode(r[colMap.codOrig]);
      return !providerKeys.has(key) && !providerArtCodes.has(normCode(r[colMap.codArt]));
    });
    const correctedArtCodes = new Set(corrected.map(r => normCode(r[colMap.codArt])).filter(Boolean));
    const notInCorrected = providerRows.filter(r => !correctedArtCodes.has(normCode(r[providerMap.codArt])));
    const allOk = notInProvider.length === 0 && notInCorrected.length === 0;
    setVerifyMsg({
      ok: allOk,
      title: allOk
        ? `Verificación exitosa: la lista corregida (${corrected.length} artículos) coincide con la del proveedor (${providerRows.length} artículos).`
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

  return (
    <div className="max-w-4xl mx-auto px-4 py-5">
      <h1 className="text-xl font-bold mb-0.5 text-gray-900">Detector de Artículos Duplicados</h1>
      <p className="text-xs text-gray-400 mb-5">
        Boxer · Identidad = Proveedor + Cód. Artículo + Cód. Original · Normaliza{" "}
        <code className="bg-gray-100 px-1 py-0.5 rounded text-xs">. - /</code> y ceros iniciales
      </p>

      <StepBar current={step} />

      {error && (
        <div className="rounded-lg px-4 py-2.5 mb-4 text-sm bg-red-50 text-red-700 border border-red-200">{error}</div>
      )}
      {loading && (
        <div className="text-center py-4 text-sm text-gray-400">Procesando...</div>
      )}

      {/* ═══ STEP 1: UPLOAD ═══ */}
      {step === "upload" && (
        <div>
          <div className="border-2 border-dashed border-gray-300 rounded-xl px-5 py-7 text-center mb-5 bg-gray-50">
            <p className="text-sm font-semibold mb-1">Subí el Excel de artículos del proveedor</p>
            <p className="text-xs text-gray-400 mb-3">Código interno, código artículo, código original, descripción, stock</p>
            <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" onChange={onUpload} className="text-sm" />
          </div>

          {cols.length > 0 && (
            <ColumnMapper
              cols={cols}
              colMap={colMap}
              onChange={(key, val) => setColMap(p => ({ ...p, [key]: val }))}
              onDetect={detect}
              mapped={mapped}
            />
          )}

          {rows.length > 0 && (
            <div className="rounded-lg overflow-hidden border border-gray-200">
              <div className="bg-gray-100 px-3 py-1.5 text-xs font-semibold text-gray-500">
                Vista previa (5 filas) · {rows.length} filas en total
              </div>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse">
                  <thead><tr>{cols.map(c => <th key={c} className={thCls}>{c}</th>)}</tr></thead>
                  <tbody>{rows.slice(0, 5).map((r, i) => (
                    <tr key={i}>{cols.map(c => <td key={c} className={tdCls}>{String(r[c] ?? "")}</td>)}</tr>
                  ))}</tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ═══ STEP 2: REVIEW ═══ */}
      {step === "review" && (
        <div>
          <SummaryCards cards={[
            { label: "Artículos en total",    value: rows.length,                                         color: "#151528" },
            { label: "Grupos de duplicados",  value: dupKeys.length,                                      color: dupKeys.length > 0 ? "#c47a00" : "#1a7a47" },
            { label: "Artículos duplicados",  value: totalDupArticles,                                    color: dupKeys.length > 0 ? "#c47a00" : "#1a7a47" },
            ...(dupKeys.length > 0 ? [{ label: "Se eliminarán", value: totalDupArticles - dupKeys.length, color: "#b91c1c" }] : []),
          ]} />

          {dupKeys.length === 0 ? (
            <div className="text-center rounded-xl py-8 px-5 bg-green-50">
              <p className="text-base font-bold text-green-800 mb-1.5">✓ Sin duplicados</p>
              <p className="text-sm text-gray-500">No se encontraron artículos duplicados.</p>
              <button onClick={() => setStep("upload")} className="mt-3 bg-transparent border-none text-green-800 font-semibold text-sm cursor-pointer underline">
                ← Volver
              </button>
            </div>
          ) : (
            <>
              <div className="rounded-lg px-4 py-2.5 mb-3.5 bg-yellow-50 border border-yellow-300 text-sm">
                Se preseleccionó el artículo con <strong>ID mayor</strong> como el correcto (el más reciente en Boxer).
                Podés cambiar la selección o usar <strong>✦ Sugerir IA</strong> para que analice el grupo.
              </div>

              <div className="max-h-[540px] overflow-y-auto">
                {dupKeys.map(k => (
                  <DupGroupCard
                    key={k}
                    groupKey={k}
                    arr={dups[k]}
                    colMap={colMap}
                    picked={picks[k]}
                    onPick={(gk, idx) => setPicks(p => ({ ...p, [gk]: idx }))}
                    onSuggestAI={suggestWithAI}
                    aiLoading={aiLoading}
                    num={num}
                  />
                ))}
              </div>

              <div className="flex gap-3 mt-4 items-center">
                <button onClick={() => setStep("upload")}
                  className="rounded-lg px-5 py-2.5 text-sm font-semibold text-gray-700 bg-white border border-gray-300 hover:bg-gray-50 cursor-pointer">
                  ← Volver
                </button>
                <button onClick={confirm} disabled={!allPicked}
                  className={`rounded-lg px-5 py-2.5 text-sm font-semibold text-white transition-colors
                    ${allPicked ? "bg-green-800 hover:bg-green-700 cursor-pointer" : "bg-gray-400 cursor-not-allowed opacity-60"}`}>
                  Confirmar selección ({dupKeys.length} grupos) →
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {/* ═══ STEP 3: VERIFY ═══ */}
      {step === "verify" && (
        <div>
          <SummaryCards cards={[
            { label: "Artículos originales",  value: rows.length,                      color: "#151528" },
            { label: "Lista corregida",        value: corrected.length,                 color: "#1a7a47" },
            { label: "Duplicados eliminados",  value: rows.length - corrected.length,   color: "#b91c1c" },
            { label: "Entradas de stock",      value: stockData.length,                 color: "#2e6db8" },
          ]} />

          {stockData.length > 0 && (
            <div className="mb-4 rounded-lg overflow-hidden border border-gray-200">
              <div className="bg-gray-100 px-3 py-1.5 text-xs font-semibold text-gray-500">
                Vista previa — Plantilla de stock Boxer
              </div>
              <table className="w-full border-collapse">
                <thead>
                  <tr>
                    <th className={thCls}>Código de proveedor</th>
                    <th className={thCls}>Código original</th>
                    <th className={thCls}>Cantidad</th>
                  </tr>
                </thead>
                <tbody>
                  {stockData.slice(0, 8).map((r, i) => (
                    <tr key={i}>
                      <td className={`${tdCls} font-mono`}>{r["Código de proveedor"]}</td>
                      <td className={`${tdCls} font-mono`}>{r["Código original"]}</td>
                      <td className={`${tdCls} font-bold`}>{r.Cantidad}</td>
                    </tr>
                  ))}
                  {stockData.length > 8 && (
                    <tr><td colSpan={3} className="text-center text-xs text-gray-400 py-1.5 italic">...y {stockData.length - 8} más</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          <VerifyPanel
            verifyRef={verifyRef}
            onFileUpload={onProviderFileUpload}
            providerCols={providerCols}
            providerRows={providerRows}
            providerMap={providerMap}
            onMapChange={(key, val) => setProviderMap(p => ({ ...p, [key]: val }))}
            providerMapped={providerMapped}
            onRunVerify={runVerify}
            verifyMsg={verifyMsg}
          />

          <div className="flex gap-3">
            <button onClick={() => setStep("review")}
              className="rounded-lg px-5 py-2.5 text-sm font-semibold text-gray-700 bg-white border border-gray-300 hover:bg-gray-50 cursor-pointer">
              ← Volver a revisar
            </button>
            <button onClick={() => setStep("download")}
              className="rounded-lg px-5 py-2.5 text-sm font-semibold text-white bg-green-800 hover:bg-green-700 cursor-pointer">
              Descargar archivos →
            </button>
          </div>
        </div>
      )}

      {/* ═══ STEP 4: DOWNLOAD ═══ */}
      {step === "download" && (
        <DownloadStep
          corrected={corrected}
          stockData={stockData}
          onDownloadCorrected={dlCorrected}
          onDownloadStock={dlStock}
          onReset={reset}
        />
      )}
    </div>
  );
}
