// Line-by-line diff (longest common subsequence). Songs are short, so O(n·m) is fine.

/** Returns [{ type: 'same' | 'add' | 'del', text }] turning `a` (old) into `b` (new). */
export function diffLines(a, b) {
  // An empty field has no lines (not one blank line).
  const A = a ? String(a).split('\n') : [];
  const B = b ? String(b).split('\n') : [];
  const n = A.length;
  const m = B.length;
  // lcs[i][j] = LCS length of A[i..] and B[j..]
  const lcs = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i][j] = A[i] === B[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }
  const out = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (A[i] === B[j]) {
      out.push({ type: 'same', text: A[i] });
      i++;
      j++;
    } else if (lcs[i + 1][j] >= lcs[i][j + 1]) {
      out.push({ type: 'del', text: A[i++] });
    } else {
      out.push({ type: 'add', text: B[j++] });
    }
  }
  while (i < n) out.push({ type: 'del', text: A[i++] });
  while (j < m) out.push({ type: 'add', text: B[j++] });
  return out;
}

export function diffStats(diff) {
  return {
    added: diff.filter((d) => d.type === 'add').length,
    removed: diff.filter((d) => d.type === 'del').length,
  };
}
