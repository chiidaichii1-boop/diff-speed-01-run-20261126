# Diff Speed

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/chiidaichii1-boop/diff-speed-01-run-20261126/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/chiidaichii1-boop/diff-speed-01-run-20261126/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)

A faster drop-in for make.fun's own makefun-diff 1.0.0: for each case's input
`{ old, new }`, two texts, it returns exactly makefun-diff's own patch as one
JSON string, and it does it faster.

## How it works

Lines are interned to small integers (both texts share one table, so equal
lines share one id), the common prefix and then the common suffix of lines
are kept, and between them Myers's greedy search runs with the reference's
exact rule: on each diagonal the path reaching furthest into the old text,
the deletion when a deletion and an insertion reach the same point, never
past either text's end, following every run of equal lines as far as it goes,
the first path to reach both ends being the script. The search keeps one flat
table of furthest old positions per (depth, diagonal) and the script is
recovered by walking that table back, so no path object is built per step.
The patch is then written from the recovered runs with 3 kept lines of
context around each change run, runs at most 6 kept lines apart sharing a
hunk, deletions before insertions, and a `%` line after a line that ends its
text with no newline.

## Layout

- `solve.js` — the entrypoint: an ES module whose `run(input)` returns
  makefun-diff's answer for one case's input.
- `main.ts` — the program the harness runs: reads every case from
  `/input/cases.json` (or `MAKEFUN_INPUT_DIR`), answers each with `run`, and
  writes `/output/answers.json` (or `MAKEFUN_OUTPUT_DIR`).
- `package.json` — `{"type": "module"}`, so the driver runs as a module.

## Run it

```sh
MAKEFUN_INPUT_DIR=./in MAKEFUN_OUTPUT_DIR=./out node main.ts
```

Node 22, no dependencies, nothing installed before the program runs.
