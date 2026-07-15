export default function SummaryCards({ cards }) {
  return (
    <div className={`grid gap-2 mb-4`} style={{ gridTemplateColumns: `repeat(${cards.length}, 1fr)` }}>
      {cards.map(s => (
        <div key={s.label} className="rounded-lg p-3 bg-white border border-gray-200">
          <div className="text-2xl font-bold" style={{ color: s.color }}>{s.value}</div>
          <div className="text-xs text-gray-400 mt-0.5">{s.label}</div>
        </div>
      ))}
    </div>
  );
}
