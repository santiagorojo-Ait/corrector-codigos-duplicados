export function normCode(v) {
  if (v == null || v === "") return "";
  let s = String(v).trim().replace(/[.\-\/]/g, "").toUpperCase();
  s = s.replace(/^0+/, "") || "0";
  return s;
}

export function normDesc(v) {
  if (v == null || v === "") return "";
  return String(v)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function descSimilarity(a, b) {
  const wa = new Set(normDesc(a).split(" ").filter(w => w.length > 2));
  const wb = new Set(normDesc(b).split(" ").filter(w => w.length > 2));
  if (wa.size === 0 && wb.size === 0) return 1;
  if (wa.size === 0 || wb.size === 0) return 0;
  let common = 0;
  for (const w of wa) if (wb.has(w)) common++;
  return common / Math.max(wa.size, wb.size);
}

export function compareIds(a, b) {
  const na = parseFloat(a), nb = parseFloat(b);
  if (!isNaN(na) && !isNaN(nb)) return na - nb;
  return String(a ?? "").localeCompare(String(b ?? ""));
}

export function num(v) {
  const n = parseFloat(v);
  return isNaN(n) ? 0 : n;
}

export function autoMap(cols) {
  const m = { codInt: "", codArt: "", codOrig: "", desc: "", stock: "" };
  const n = s =>
    s.toLowerCase()
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9\s]/g, " ")
      .trim();
  for (const c of cols) {
    const l = n(c);
    if (!m.codInt && (l === "id" || l.includes("interno") || l === "nro" || l === "numero"))
      m.codInt = c;
    else if (!m.codOrig && (l === "original" || l.includes("original") || l === "nroori" || l === "cod orig"))
      m.codOrig = c;
    else if (!m.codArt && (l === "articulo" || l === "codigo" || l === "cod" || (l.includes("articulo") && !l.includes("original") && !l.includes("interno")) || (l.includes("proveedor") && !l.includes("nombre"))))
      m.codArt = c;
    else if (!m.desc && (l.includes("descrip") || l === "detalle" || l === "nombre"))
      m.desc = c;
    else if (!m.stock && (l.includes("stock") || l === "cantidad" || l === "cant" || l === "existencia"))
      m.stock = c;
  }
  return m;
}
