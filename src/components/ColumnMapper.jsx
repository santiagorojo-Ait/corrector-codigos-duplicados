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

const FIELDS = [
  { key: "codInt",  label: "Código interno (ID)" },
  { key: "codArt",  label: "Código artículo (proveedor)" },
  { key: "codOrig", label: "Código original" },
  { key: "desc",    label: "Descripción" },
  { key: "stock",   label: "Stock" },
];

export default function ColumnMapper({ cols, colMap, onChange, onDetect, mapped }) {
  return (
    <div className="rounded-xl p-5 bg-gray-50 border border-gray-200 mb-4">
      <p className="text-sm font-bold mb-3">Mapeá las columnas</p>
      <div className="grid grid-cols-2 gap-3 mb-4">
        {FIELDS.map(f => (
          <div key={f.key}>
            <label className="block text-xs font-semibold mb-1 text-gray-600">{f.label}</label>
            <Sel value={colMap[f.key]} onChange={v => onChange(f.key, v)} options={cols} />
          </div>
        ))}
      </div>
      <button
        onClick={onDetect}
        disabled={!mapped}
        className={`rounded-lg px-5 py-2.5 text-sm font-semibold text-white transition-colors
          ${mapped ? "bg-green-800 hover:bg-green-700 cursor-pointer" : "bg-gray-400 cursor-not-allowed"}`}
      >
        Detectar duplicados
      </button>
    </div>
  );
}
