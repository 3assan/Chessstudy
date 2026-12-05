// Page text from pdf.js text items: lines in reading order, with ⟦Dn⟧ markers where diagrams stand.

/** Group pdf.js text items into lines with positions (PDF points, y upwards). */
export function linesFromItems(items) {
  const lines = [];
  let cur = null;
  for (const it of items) {
    if (!('str' in it)) continue;
    const [, , , d, x, y] = it.transform;
    const h = Math.abs(d) || it.height || 10;
    const w = it.width || 0;
    if (!cur || Math.abs(y - cur.y) > h * 0.6) {
      if (cur && cur.text.trim()) lines.push(cur);
      cur = { text: '', x0: x, x1: x + w, y, h, lastX: null };
    } else if (cur.lastX !== null && x - cur.lastX > h * 0.12 && !/\s$/.test(cur.text) && !/^\s/.test(it.str)) cur.text += ' ';
    cur.text += it.str;
    cur.x0 = Math.min(cur.x0, x);
    cur.x1 = Math.max(cur.x1, x + w);
    cur.lastX = x + w;
    if (it.hasEOL) { if (cur.text.trim()) lines.push(cur); cur = null; }
  }
  if (cur && cur.text.trim()) lines.push(cur);
  return lines;
}

/**
 * Join lines into text, putting each diagram's marker before the first line below it in the same
 * column, or after that column's last line. diagrams: [{ id, x0, x1, y0, y1 }] in PDF points.
 */
export function textWithDiagrams(lines, diagrams = []) {
  // drop the running head ("14  Family One – d4 and ...d5", "Chapter 1 – The Isolani  15"): the top line with a page number
  if (lines.length > 3) {
    const top = lines.reduce((a, l) => (l.y > a.y ? l : a), lines[0]);
    if (/^\s*\d(?: ?\d){0,2}\s+\D|\D\s+\d(?: ?\d){0,2}\s*$/.test(top.text) && top.text.length < 90) lines = lines.filter((l) => l !== top);
  }
  const marks = new Map();
  for (const d of diagrams) {
    const inCol = (l) => l.x1 > d.x0 && l.x0 < d.x1;
    let at = lines.findIndex((l) => inCol(l) && l.y < d.y0);
    if (at < 0) { const last = lines.map((l, i) => [l, i]).filter(([l]) => inCol(l)).pop(); at = last ? last[1] + 1 : lines.length; }
    if (!marks.has(at)) marks.set(at, []);
    marks.get(at).push(`⟦D${d.id}⟧`);
  }
  let out = '';
  for (let i = 0; i <= lines.length; i++) {
    if (marks.has(i)) out += marks.get(i).join(' ') + '\n';
    if (i < lines.length) out += lines[i].text + '\n';
  }
  return out;
}
