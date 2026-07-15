const STEPS = ["upload", "review", "verify", "download"];
const STEP_LABELS = ["1. Cargar", "2. Revisar", "3. Verificar", "4. Descargar"];

export default function StepBar({ current }) {
  const ci = STEPS.indexOf(current);
  return (
    <div className="flex gap-1 mb-6">
      {STEP_LABELS.map((l, i) => (
        <div
          key={i}
          className={`flex-1 text-center py-2 rounded-md text-xs font-semibold
            ${i === ci ? "bg-green-800 text-white" : i < ci ? "bg-green-100 text-green-800" : "bg-gray-100 text-gray-400"}`}
        >
          {l}
        </div>
      ))}
    </div>
  );
}
