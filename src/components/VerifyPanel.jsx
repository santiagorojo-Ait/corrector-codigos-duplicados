import { useRef } from "react";

function Sel({ value, onChange, options }) {
  return (
    <select
      value={value}
      onChange={e => onChange(e.target.value)}
      className="w-full rounded-md border border-gray-300 px-3 py-1.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-green-700"
    >
      <option value="">— Seleccionar —</option>
      {options.map(o => <option key={o} value={o}>{o}</option>)}
    </select>
  );
}

function DropZone({ inputRef, onChange, label }) {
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
      className="border-2 border-dashed border-gray-300 rounded-xl px-5 py-5 text-center bg-white hover:border-green-600 transition-colors"
    >
      <p className="text-xs font-semibold text-gray-600 mb-1">{label}</p>
      <p className="text-xs text-gray-400 mb-3">Arrastrá un archivo acá o</p>
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        className="rounded-lg px-4 py-1.5 text-xs font-semibold text-white bg-green-800 hover:bg-green-700 cursor-pointer transition-colors"
      >
        Seleccionar archivo
      </button>
      <input ref={inputRef} type="file" accept=".xlsx,.xls,.csv" onChange={onChange} className="hidden" />
    </div>
  );
}

export default function VerifyPanel({
  onFileUpload,
  providerCols, providerRows, providerMap, onMapChange,
  providerMapped, onRunVerify,
  verifyMsg,
}) {
  const inputRef = useRef(null);

  return (
    <div className="rounded-xl p-4 mb-4 bg-gray-50 border border-gray-200">
      <p className="text-sm font-bold mb-1">Verificar contra lista del proveedor <span className="font-normal text-gray-500">(opcional)</span></p>
      <p className="text-xs text-gray-500 mb-3">
        Subí la lista original del proveedor para corroborar que la lista corregida no tenga artículos ausentes ni de más.
      </p>

      <DropZone inputRef={inputRef} onChange={onFileUpload} label="Lista del proveedor (.xlsx, .xls, .csv)" />

      {providerCols.length > 0 && (
        <div className="mt-4 pt-4 border-t border-gray-200">
          <p className="text-xs font-bold mb-2.5 text-gray-700">
            Mapeá las columnas de la lista del proveedor
            <span className="font-normal text-gray-400 ml-1.5">({providerRows.length} filas · {providerCols.join(", ")})</span>
          </p>
          <div className="grid grid-cols-2 gap-3 mb-3">
            {[
              { key: "codArt",  label: "Código artículo (proveedor)" },
              { key: "codOrig", label: "Código original" },
            ].map(f => (
              <div key={f.key}>
                <label className="block text-xs font-semibold mb-1 text-gray-600">{f.label}</label>
                <Sel value={providerMap[f.key]} onChange={v => onMapChange(f.key, v)} options={providerCols} />
              </div>
            ))}
          </div>
          <button
            onClick={onRunVerify}
            disabled={!providerMapped}
            className={`rounded-lg px-4 py-2 text-sm font-semibold text-white transition-colors
              ${providerMapped ? "bg-green-800 hover:bg-green-700 cursor-pointer" : "bg-gray-400 cursor-not-allowed"}`}
          >
            Comparar listas
          </button>
        </div>
      )}

      {verifyMsg && (
        <div className={`mt-4 rounded-lg px-4 py-3 text-sm border
          ${verifyMsg.ok ? "bg-green-50 border-green-300" : "bg-yellow-50 border-yellow-300"}`}>
          {verifyMsg.ok ? "✓ " : "⚠ "}
          <strong>{verifyMsg.title}</strong>
          {verifyMsg.details && verifyMsg.details.map((d, i) => (
            <div key={i} className="mt-2.5">
              <div className={`text-xs font-semibold mb-1 ${d.items.length > 0 ? "text-red-700" : "text-gray-500"}`}>
                {d.heading}
              </div>
              {d.items.length === 0
                ? <div className="text-xs text-green-700">✓ Ninguno.</div>
                : (
                  <ul className="list-disc pl-5 text-xs space-y-0.5">
                    {d.items.slice(0, 8).map((it, j) => <li key={j}>{it}</li>)}
                    {d.items.length > 8 && <li className="text-gray-400">...y {d.items.length - 8} más</li>}
                  </ul>
                )
              }
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
