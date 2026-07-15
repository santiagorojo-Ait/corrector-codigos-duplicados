import { normCode, descSimilarity } from "./normalize";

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

export function detectDuplicates(rows, colMap, useDesc, descThreshold) {
  const enriched = rows.map((row, i) => ({
    ...row,
    _i: i,
    _nArt: normCode(row[colMap.codArt]),
    _nOrig: normCode(row[colMap.codOrig]),
    _desc: row[colMap.desc] ?? "",
  }));

  const uf = new UnionFind(enriched.length);

  const byArt = {};
  for (let i = 0; i < enriched.length; i++) {
    const k = enriched[i]._nArt;
    if (!k) continue;
    if (!byArt[k]) byArt[k] = [];
    byArt[k].push(i);
  }
  for (const idxs of Object.values(byArt)) {
    if (idxs.length < 2) continue;
    for (let j = 1; j < idxs.length; j++) {
      const a = idxs[0], b = idxs[j];
      if (!useDesc || descSimilarity(enriched[a]._desc, enriched[b]._desc) >= descThreshold)
        uf.union(a, b);
    }
  }

  const byOrig = {};
  for (let i = 0; i < enriched.length; i++) {
    const k = enriched[i]._nOrig;
    if (!k || k === "0") continue;
    if (!byOrig[k]) byOrig[k] = [];
    byOrig[k].push(i);
  }
  for (const idxs of Object.values(byOrig)) {
    if (idxs.length < 2) continue;
    for (let j = 1; j < idxs.length; j++) {
      const a = idxs[0], b = idxs[j];
      if (!useDesc || descSimilarity(enriched[a]._desc, enriched[b]._desc) >= descThreshold)
        uf.union(a, b);
    }
  }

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
