import { useState, useRef, useCallback } from "react";

import { normCode, compareIds, num, autoMap } from "./utils/normalize";
import { detectDuplicates } from "./utils/detect";
import { readFile, makeExcel } from "./utils/excel";

import StepBar from "./components/StepBar";
import ColumnMapper from "./components/ColumnMapper";
import SummaryCards from "./components/SummaryCards";
import DupGroupCard from "./components/DupGroupCard";
import VerifyPanel from "./components/VerifyPanel";
import DownloadStep from "./components/DownloadStep";

const thCls = "text-left px-2 py-1.5 border-b border-gray-200 text-xs font-semibold whitespace-nowrap bg-gray-50";
const tdCls = "px-2 py-1.5 border-b border-gray-100 text-xs overflow-hidden text-ellipsis whitespace-nowrap max-w-[200px]";

function DropZone({ inputRef, onChange, title, subtitle }) {
  const handleDrag = (e) => { e.preventDefault(); e.stopPropagation(); };
  const handleDrop = (e) => {
    e.preventDefault(); e.stopPropagation();
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    const dt = new DataTransfer();
    dt.items.add(file);
    inputRef.current.files = dt.files;
    onChange({ target: inputRef.current });
  };

  return (
    <div
      onDragOver={handleDrag} onDragEnter={handleDrag} onDrop={handleDrop}
      className="border-2 border-dashed border-gray-300 rounded-xl px-5 py-8 text-center mb-5 bg-gray-50 hover:border-green-600 transition-colors"
    >
      <p className="text-sm font-semibold mb-1">{title}</p>
      <p className="text-xs text-gray-400 mb-4">{subtitle}</p>
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        className="rounded-lg px-5 py-2 text-sm font-semibold text-white bg-green-800 hover:bg-green-700 cursor-pointer transition-colors"
      >
        Seleccionar archivo
      </button>
      <input ref={inputRef} type="file" accept=".xlsx,.xls,.csv" onChange={onChange} className="hidden" />
    </div>
  );
}

function ProcessingOverlay() {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
      <div className="bg-white rounded-2xl px-10 py-8 flex flex-col items-center gap-4 shadow-xl">
        <div className="w-10 h-10 border-4 border-green-800 border-t-transparent rounded-full animate-spin" />
        <p className="text-sm font-semibold text-gray-700">Procesando...</p>
      </div>
    </div>
  );
}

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
  const [isProcessing, setIsProcessing] = useState(false);

  const fileRef = useRef(null);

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
    setIsProcessing(true);
    setTimeout(() => {
      const { dups: d, singles: s } = detectDuplicates(rows, colMap);
      const auto = {};
      for (const [k, arr] of Object.entries(d)) {
        let newest = arr[0];
        for (const it of arr) {
          if (compareIds(it[colMap.codInt], newest[colMap.codInt]) > 0) newest = it;
        }
        auto[k] = newest._i;
      }
      setDups(d); setSingles(s); setPicks(auto);
      setIsProcessing(false);
      setStep("review");
    }, 50);
  }

  // Stable callback — only re-created when picks reference changes (not on every render).
  const handlePick = useCallback((groupKey, idx) => {
    setPicks(p => ({ ...p, [groupKey]: idx }));
  }, []);

  function confirm() {
    setIsProcessing(true);
    setTimeout(() => {
      const candidates = [];

      for (const s of singles) {
        candidates.push({ ...s, _mergedStock: num(s[colMap.stock]), _transferredStock: 0 });
      }

      for (const [k, arr] of Object.entries(dups)) {
        const keepIdx = picks[k];
        const kept = arr.find(x => x._i === keepIdx);
        const keptStock = num(kept[colMap.stock]);
        const deletedStock = arr.reduce((s, x) => x._i !== keepIdx ? s + num(x[colMap.stock]) : s, 0);
        candidates.push({
          ...kept,
          _mergedStock: keptStock + deletedStock,
          _transferredStock: deletedStock,
        });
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
            candidates[i]._transferredStock += candidates[conflictIdx]._mergedStock;
            candidates[i]._mergedStock += candidates[conflictIdx]._mergedStock;
            toMergeInto[conflictIdx] = i;
            if (nArt) seenArt[nArt] = i;
            if (nOrig && nOrig !== "0") seenOrig[nOrig] = i;
          } else {
            candidates[conflictIdx]._transferredStock += candidates[i]._mergedStock;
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
        delete item._mergedStock; delete item._transferredStock;
        delete item._i; delete item._nArt; delete item._nOrig; delete item._desc;
        result.push(item);
        if (candidates[i]._transferredStock > 0) {
          stk.push({
            "Código de proveedor": candidates[i][colMap.codArt] ?? "",
            "Código original": candidates[i][colMap.codOrig] ?? "",
            Cantidad: candidates[i]._transferredStock,
          });
        }
      }

      result.sort((a, b) => String(a[colMap.codInt] ?? "").localeCompare(String(b[colMap.codInt] ?? "")));
      setCorrected(result); setStockData(stk); setVerifyMsg(null);
      setIsProcessing(false);
      setStep("verify");
    }, 50);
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
      {isProcessing && <ProcessingOverlay />}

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
          <DropZone
            inputRef={fileRef}
            onChange={onUpload}
            title="Subí el Excel de artículos del proveedor"
            subtitle="Arrastrá un archivo acá o hacé clic para seleccionarlo (.xlsx, .xls, .csv)"
          />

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
                Podés cambiar la selección manualmente.
              </div>

              <div className="max-h-[540px] overflow-y-auto">
                {dupKeys.map(k => (
                  <DupGroupCard
                    key={k}
                    groupKey={k}
                    arr={dups[k]}
                    colMap={colMap}
                    picked={picks[k]}
                    onPick={handlePick}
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
          onBack={() => setStep("verify")}
        />
      )}
    </div>
  );
}
