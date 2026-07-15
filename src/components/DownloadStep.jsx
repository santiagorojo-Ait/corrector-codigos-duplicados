export default function DownloadStep({ corrected, stockData, onDownloadCorrected, onDownloadStock, onReset, onBack }) {
  return (
    <div className="text-center py-10">
      <div className="text-5xl mb-2">✅</div>
      <p className="text-base font-bold text-green-800 mb-6">Archivos listos</p>
      <div className="flex gap-4 justify-center flex-wrap">
        <button
          onClick={onDownloadCorrected}
          className="rounded-xl px-7 py-4 text-sm font-bold text-white bg-green-800 hover:bg-green-700 cursor-pointer min-w-[230px] transition-colors"
        >
          📄 Lista corregida<br />
          <span className="text-xs font-normal opacity-85">{corrected.length} artículos sin duplicados</span>
        </button>
        <button
          onClick={onDownloadStock}
          className="rounded-xl px-7 py-4 text-sm font-bold text-white bg-blue-700 hover:bg-blue-600 cursor-pointer min-w-[230px] transition-colors"
        >
          📦 Carga de stock<br />
          <span className="text-xs font-normal opacity-85">{stockData.length} entradas · formato plantilla Boxer</span>
        </button>
      </div>
      <div className="flex gap-3 justify-center mt-6">
        <button
          onClick={onBack}
          className="rounded-lg px-5 py-2.5 text-sm font-semibold text-gray-700 bg-white border border-gray-300 hover:bg-gray-50 cursor-pointer transition-colors"
        >
          ← Volver a verificar
        </button>
        <button
          onClick={onReset}
          className="rounded-lg px-5 py-2.5 text-sm font-semibold text-gray-700 bg-white border border-gray-300 hover:bg-gray-50 cursor-pointer transition-colors"
        >
          Procesar otro archivo
        </button>
      </div>
    </div>
  );
}
