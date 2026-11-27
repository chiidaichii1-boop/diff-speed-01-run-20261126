// Diff Speed: a faster drop-in for makefun-diff 1.0.0.
//
// The answer for one case is make.fun's own patch of { old, new }: the lines
// both texts share at the start are kept, then the lines both share at the
// end, of the lines left; between them Myers's greedy search runs from the
// first lines, keeping on each diagonal the path reaching furthest into the
// old text and taking the deletion when a deletion and an insertion reach the
// same point, never moving past either text's end and following every run of
// lines equal in both as far as it goes; the first path to reach both ends is
// the script. The patch then writes the header line, and each hunk with 3
// kept lines before and after each change run, runs at most 6 kept lines
// apart sharing a hunk, deletions before insertions, and a "%" line after a
// line that ends its text with no newline.
//
// This module returns exactly that patch, but without the reference's
// per-step path objects: lines are interned to small integers, the greedy
// search keeps one flat table of furthest old positions per (depth,
// diagonal) for the walk back, and the patch is built from the runs the walk
// back recovers. Nothing is cached from one case to the next.

/** The kind of a run of the edit script: a kept, a deleted, an inserted line. */
const KEEP = 0;
const DEL = 1;
const INS = 2;

/** The kept lines a hunk shows before and after each change run. */
const CONTEXT = 3;

// Ids that can never equal a real line: the middle arrays carry one past
// each end, so a snake stops by comparison alone, with no bounds test.
const END_OLD = -2;
const END_NEW = -3;

/** No path reaches a diagonal yet. */
const NONE = -1;

/**
 * A text's lines as interned ids, each with its "\n" except a last line
 * without one. The empty text has no lines; "\n" has one, an empty line.
 * Both texts of a case share one table, so equal lines share one id.
 */
function tokenize(text, map, dict) {
  const parts = text.split('\n');
  const last = parts.length - 1;
  const out = new Int32Array(last + (parts[last] !== '' ? 1 : 0));
  for (let i = 0; i < last; i++) {
    const line = parts[i] + '\n';
    let id = map.get(line);
    if (id === undefined) {
      id = dict.length;
      map.set(line, id);
      dict.push(line);
    }
    out[i] = id;
  }
  if (parts[last] !== '') {
    const line = parts[last];
    let id = map.get(line);
    if (id === undefined) {
      id = dict.length;
      map.set(line, id);
      dict.push(line);
    }
    out[last] = id;
  }
  return out;
}

/**
 * The runs of the edit script of the two middle slices, [{ kind, count }] in
 * order: the greedy search forward, then the walk back over its table.
 */
function middleRuns(a, b) {
  const N = a.length;
  const M = b.length;
  // Padded copies: the snake is one comparison per step, the sentinels
  // stopping it at either end (they differ, so reaching both ends stops too).
  const A = new Int32Array(N + 1);
  A.set(a);
  A[N] = END_OLD;
  const B = new Int32Array(M + 1);
  B.set(b);
  B[M] = END_NEW;
  const kf = N - M;

  // hist[d * d + (k + d)]: the furthest old position, lines consumed, the
  // search reaches on diagonal k at depth d after following its snake, or
  // NONE when no path of d edits reaches that diagonal. The table grows by
  // doubling; an entry's index depends only on its depth and diagonal, so a
  // grown table keeps every entry it held. It starts sized for the depths
  // this task's cases reach, so it is not grown mid-search.
  let capD = 4096;
  let hist = new Int32Array((capD + 1) * (capD + 1));
  const grow = (d) => {
    let next = capD;
    while (d > next) next *= 2;
    const grown = new Int32Array((next + 1) * (next + 1));
    grown.set(hist);
    hist = grown;
    capD = next;
  };

  // Depth 0: the snake from the start, on diagonal 0.
  let x = 0;
  let y = 0;
  while (A[x] === B[y]) {
    x++;
    y++;
  }
  hist[0] = x;
  if (x === N && kf === 0) return [];
  let D = 0;
  let kFinal = 0;
  let found = false;

  for (let d = 1; !found && d <= N + M; d++) {
    if (d > capD) grow(d);
    const basePrev = (d - 1) * (d - 1);
    const baseCur = d * d;
    // The previous row's diagonal k + 1 sits at basePrev + (k + d); it starts
    // at basePrev for k = -d and steps by 2, as does this row's k + d.
    let idxIns = basePrev;
    let idxCur = baseCur;
    // The previous row's diagonal k - 1, raw: the last step's k + 1 is this
    // step's k - 1, so it carries over; NONE before the first diagonal.
    let rawPrev = NONE;
    for (let k = -d; k <= d; k += 2, idxIns += 2, idxCur += 2) {
      const rawIns = k === d ? NONE : hist[idxIns];
      // A deletion is a candidate only while an old line is left, an
      // insertion only while a new line is left; past either end is no
      // candidate at all. The deletion wins the tie, as the rule states.
      const delVal = rawPrev >= 0 && rawPrev < N ? rawPrev + 1 : NONE;
      const insVal = rawIns >= 0 && rawIns - (k + 1) < M ? rawIns : NONE;
      let xx;
      if (delVal === NONE) {
        if (insVal === NONE) {
          hist[idxCur] = NONE;
          rawPrev = rawIns;
          continue;
        }
        xx = insVal;
      } else if (insVal === NONE || delVal >= insVal) {
        xx = delVal;
      } else {
        xx = insVal;
      }
      y = xx - k;
      while (A[xx] === B[y]) {
        xx++;
        y++;
      }
      hist[idxCur] = xx;
      if (xx === N && k === kf) {
        D = d;
        kFinal = k;
        found = true;
        break;
      }
      rawPrev = rawIns;
    }
  }
  if (!found) throw new Error('diff: the search ended without reaching both ends');

  // The walk back from (D, kFinal): at each depth the step into this
  // diagonal is found again from the previous row by the same rule, the
  // snake between the step's landing and this diagonal's furthest point is
  // kept lines, and the step itself is one deletion or insertion.
  const rev = [];
  const pushRev = (kind, count) => {
    const last = rev[rev.length - 1];
    if (last !== undefined && last.kind === kind) last.count += count;
    else rev.push({ kind, count });
  };
  let d = D;
  let k = kFinal;
  x = hist[D * D + (kFinal + D)];
  while (d > 0) {
    const basePrev = (d - 1) * (d - 1);
    const delPrev =
      k - 1 >= -(d - 1) && k - 1 <= d - 1 ? hist[basePrev + (k - 1 + (d - 1))] : NONE;
    const insPrev =
      k + 1 >= -(d - 1) && k + 1 <= d - 1 ? hist[basePrev + (k + 1 + (d - 1))] : NONE;
    const canDel = delPrev >= 0 && delPrev < N;
    const canIns = insPrev >= 0 && insPrev - (k + 1) < M;
    let isDel;
    if (canDel && (!canIns || delPrev + 1 >= insPrev)) isDel = true;
    else if (canIns) isDel = false;
    else throw new Error('diff: the walk back found no step');
    const xe = isDel ? delPrev + 1 : insPrev;
    const keep = x - xe;
    if (keep > 0) pushRev(KEEP, keep);
    pushRev(isDel ? DEL : INS, 1);
    if (isDel) {
      x = delPrev;
      k -= 1;
    } else {
      x = insPrev;
      k += 1;
    }
    d -= 1;
  }
  if (x > 0) pushRev(KEEP, x);
  rev.reverse();
  return rev;
}

/** make.fun's own patch of input { old, new }, as one string. */
export function diffPatch(input) {
  if (
    input === null ||
    typeof input !== 'object' ||
    typeof input.old !== 'string' ||
    typeof input.new !== 'string'
  ) {
    throw new TypeError('diff: the input is { old, new }, two strings');
  }
  const map = new Map();
  const dict = [];
  const a = tokenize(input.old, map, dict);
  const b = tokenize(input.new, map, dict);
  const n = a.length;
  const m = b.length;
  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;
  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  runs.push(...middleRuns(a.subarray(prefix, n - suffix), b.subarray(prefix, m - suffix)));
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  // The change runs: each a stretch of deletions and insertions between two
  // kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DEL) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }

  // A line as the patch writes it: its op, the line, a newline, and "%" on a
  // line of its own when it had none.
  const written = (op, id) => {
    const line = dict[id];
    return line.endsWith('\n') ? `${op}${line}` : `${op}${line}\n%\n`;
  };

  const out = [
    `makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`,
  ];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written('=', a[at]));
      for (let i = 0; i < c.dels; i++) out.push(written('-', a[c.o + i]));
      for (let i = 0; i < c.ins; i++) out.push(written('+', b[c.p + i]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', a[at]));
  }
  return out.join('');
}

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  return diffPatch(input);
}
