import { memo } from "react";
import { compareIds } from "../utils/normalize";

const thCls = "text-left px-2 py-1.5 border-b border-gray-200 text-xs font-semibold whitespace-nowrap bg-gray-50";
const tdCls = "px-2 py-1.5 border-b border-gray-100 text-xs";

function DupGroupCard({ groupKey, arr, colMap, picked, onPick, num }) {
  const totalStock = arr.reduce((s, x) => s + num(x[colMap.stock]), 0);

  return (
    <div className="rounded-lg overflow-hidden mb-3.5 border border-gray-300">
      <div className="flex justify-between items-center px-3 py-2 bg-gray-100 flex-wrap gap-1.5">
        <span className="text-xs font-bold text-gray-700">{groupKey}</span>
        <span className="text-xs text-gray-500">{arr.length} reg. · Stock total: {totalStock}</span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse">
          <thead>
            <tr>
              <th className={thCls} style={{ width: 48 }}>Conservar</th>
              <th className={thCls}>ID</th>
              <th className={thCls}>Cód. Artículo</th>
              <th className={thCls}>Cód. Original</th>
              <th className={`${thCls} max-w-[260px]`}>Descripción</th>
              <th className={thCls}>Stock</th>
            </tr>
          </thead>
          <tbody>
            {arr.map(it => {
              const sel = picked === it._i;
              const isNewest = !arr.some(x => x._i !== it._i && compareIds(x[colMap.codInt], it[colMap.codInt]) > 0);
              return (
                <tr
                  key={it._i}
                  onClick={() => onPick(groupKey, it._i)}
                  className={`cursor-pointer transition-colors ${sel ? "bg-green-50" : "hover:bg-gray-50"}`}
                >
                  <td className={tdCls}>
                    <input type="radio" checked={sel} readOnly className="accent-green-800" />
                  </td>
                  <td className={`${tdCls} font-bold`}>
                    {it[colMap.codInt]}
                    {isNewest && (
                      <span className="ml-1 text-[10px] px-1.5 py-0.5 rounded-md bg-green-100 text-green-800 font-bold">nuevo</span>
                    )}
                  </td>
                  <td className={`${tdCls} font-mono`}>{it[colMap.codArt]}</td>
                  <td className={`${tdCls} font-mono`}>{it[colMap.codOrig]}</td>
                  <td className={`${tdCls} max-w-[260px] overflow-hidden text-ellipsis whitespace-nowrap`} title={it[colMap.desc]}>
                    {it[colMap.desc]}
                  </td>
                  <td className={tdCls}>{it[colMap.stock]}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function areEqual(prev, next) {
  return prev.picked === next.picked && prev.groupKey === next.groupKey;
}

export default memo(DupGroupCard, areEqual);
