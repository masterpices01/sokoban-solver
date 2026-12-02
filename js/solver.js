(function (global) {
  'use strict';

  class MinHeap {
    constructor() { this.data = []; }
    get size() { return this.data.length; }
    push(item) {
      this.data.push(item);
      let i = this.data.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (this.data[p].f <= this.data[i].f) break;
        const tmp = this.data[p];
        this.data[p] = this.data[i];
        this.data[i] = tmp;
        i = p;
      }
    }
    pop() {
      const top = this.data[0];
      const last = this.data.pop();
      if (this.data.length > 0) {
        this.data[0] = last;
        let i = 0;
        const n = this.data.length;
        while (true) {
          const l = (i << 1) + 1;
          const r = l + 1;
          let smallest = i;
          if (l < n && this.data[l].f < this.data[smallest].f) smallest = l;
          if (r < n && this.data[r].f < this.data[smallest].f) smallest = r;
          if (smallest === i) break;
          const tmp = this.data[i];
          this.data[i] = this.data[smallest];
          this.data[smallest] = tmp;
          i = smallest;
        }
      }
      return top;
    }
  }

  const DIRS = [
    { dx: 0, dy: -1, code: 'U' },
    { dx: 0, dy: 1,  code: 'D' },
    { dx: -1, dy: 0, code: 'L' },
    { dx: 1, dy: 0,  code: 'R' }
  ];

  function solveSokoban(width, height, grid) {
    const startTime = performance.now();
    const total = width * height;

    const walkable = new Uint8Array(total);
    const isTarget = new Uint8Array(total);
    const targets = [];
    const initBoxes = [];
    let playerIdx = -1;
    let playerCount = 0;

    for (let y = 0; y < height; y++) {
      const row = grid[y];
      if (!row) continue;
      for (let x = 0; x < width; x++) {
        const idx = y * width + x;
        const val = row[x];
        if (val === 2 || val === 3 || val === 4 || val === 5) {
          walkable[idx] = 1;
        }
        if (val === 4) {
          isTarget[idx] = 1;
          targets.push(idx);
        } else if (val === 3) {
          initBoxes.push(idx);
        } else if (val === 5) {
          playerIdx = idx;
          playerCount++;
        }
      }
    }

    if (playerCount === 0) {
      return { solvable: false, reasonCode: 'NO_PLAYER', timeMs: performance.now() - startTime };
    }
    if (playerCount > 1) {
      return { solvable: false, reasonCode: 'MULTI_PLAYER', timeMs: performance.now() - startTime };
    }
    if (initBoxes.length === 0) {
      return { solvable: false, reasonCode: 'NO_BOXES', timeMs: performance.now() - startTime };
    }
    if (targets.length === 0) {
      return { solvable: false, reasonCode: 'NO_TARGETS', timeMs: performance.now() - startTime };
    }
    if (initBoxes.length !== targets.length) {
      return {
        solvable: false,
        reasonCode: 'COUNT_MISMATCH',
        boxes: initBoxes.length,
        targets: targets.length,
        timeMs: performance.now() - startTime
      };
    }

    // Reverse-pull BFS from targets to detect simple deadlock squares
    const alive = new Uint8Array(total);
    const q = [];
    for (const t of targets) {
      alive[t] = 1;
      q.push(t);
    }
    let head = 0;
    while (head < q.length) {
      const cur = q[head++];
      const cx = cur % width;
      const cy = (cur - cx) / width;
      for (let d = 0; d < 4; d++) {
        const bx = cx + DIRS[d].dx;
        const by = cy + DIRS[d].dy;
        const px = bx + DIRS[d].dx;
        const py = by + DIRS[d].dy;
        if (bx >= 0 && bx < width && by >= 0 && by < height &&
            px >= 0 && px < width && py >= 0 && py < height) {
          const bIdx = by * width + bx;
          const pIdx = py * width + px;
          if (!alive[bIdx] && walkable[bIdx] && walkable[pIdx]) {
            alive[bIdx] = 1;
            q.push(bIdx);
          }
        }
      }
    }

    for (const b of initBoxes) {
      if (!alive[b]) {
        return {
          solvable: false,
          reasonCode: 'DEADLOCK',
          timeMs: performance.now() - startTime
        };
      }
    }

    // Manhattan distance heuristic table
    const minDistToTarget = new Int32Array(total);
    for (let i = 0; i < total; i++) {
      if (!walkable[i]) { minDistToTarget[i] = 9999; continue; }
      const x = i % width;
      const y = (i - x) / width;
      let best = 9999;
      for (const t of targets) {
        const tx = t % width;
        const ty = (t - tx) / width;
        const dist = Math.abs(x - tx) + Math.abs(y - ty);
        if (dist < best) best = dist;
      }
      minDistToTarget[i] = best;
    }

    initBoxes.sort((a, b) => a - b);

    function heuristic(boxes) {
      let h = 0;
      for (let i = 0; i < boxes.length; i++) {
        h += minDistToTarget[boxes[i]];
      }
      return h;
    }

    function isGoal(boxes) {
      for (let i = 0; i < boxes.length; i++) {
        if (!isTarget[boxes[i]]) return false;
      }
      return true;
    }

    if (isGoal(initBoxes)) {
      return { solvable: true, moves: [], pushes: 0, statesExplored: 1, timeMs: performance.now() - startTime };
    }

    const MAX_STATES = 150000;
    const MAX_TIME_MS = 3000;

    const open = new MinHeap();
    const visited = new Set();

    const startKey = playerIdx + '|' + initBoxes.join(',');
    visited.add(startKey);

    open.push({
      p: playerIdx,
      boxes: initBoxes,
      g: 0,
      f: heuristic(initBoxes),
      pushes: 0,
      parent: null,
      move: ''
    });

    let explored = 0;

    while (open.size > 0) {
      explored++;
      if (explored > MAX_STATES) {
        return {
          solvable: false,
          reasonCode: 'MAX_STATES',
          maxStates: MAX_STATES,
          timeMs: performance.now() - startTime
        };
      }
      if ((explored & 1023) === 0 && (performance.now() - startTime) > MAX_TIME_MS) {
        return {
          solvable: false,
          reasonCode: 'TIMEOUT',
          timeMs: performance.now() - startTime
        };
      }

      const curr = open.pop();
      const px = curr.p % width;
      const py = (curr.p - px) / width;

      for (let d = 0; d < 4; d++) {
        const nx = px + DIRS[d].dx;
        const ny = py + DIRS[d].dy;
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
        const nIdx = ny * width + nx;
        if (!walkable[nIdx]) continue;

        let boxPos = -1;
        for (let i = 0; i < curr.boxes.length; i++) {
          if (curr.boxes[i] === nIdx) {
            boxPos = i;
            break;
          }
        }

        if (boxPos !== -1) {
          const bx = nx + DIRS[d].dx;
          const by = ny + DIRS[d].dy;
          if (bx < 0 || bx >= width || by < 0 || by >= height) continue;
          const bIdx = by * width + bx;
          if (!walkable[bIdx] || !alive[bIdx]) continue;

          let blocked = false;
          for (let i = 0; i < curr.boxes.length; i++) {
            if (curr.boxes[i] === bIdx) {
              blocked = true;
              break;
            }
          }
          if (blocked) continue;

          const nextBoxes = curr.boxes.slice();
          nextBoxes[boxPos] = bIdx;
          nextBoxes.sort((a, b) => a - b);

          // 2x2 freeze deadlock check
          if (!isTarget[bIdx]) {
            let freeze = false;
            const bSet = new Set(nextBoxes);
            const isSolid = (cx, cy) => {
              if (cx < 0 || cx >= width || cy < 0 || cy >= height) return true;
              const idx = cy * width + cx;
              return !walkable[idx] || bSet.has(idx);
            };
            const hBlock = isSolid(bx - 1, by) || isSolid(bx + 1, by);
            const vBlock = isSolid(bx, by - 1) || isSolid(bx, by + 1);
            if (hBlock && vBlock) {
              const pairs = [
                [[-1, 0], [0, -1], [-1, -1]],
                [[1, 0],  [0, -1], [1, -1]],
                [[-1, 0], [0, 1],  [-1, 1]],
                [[1, 0],  [0, 1],  [1, 1]]
              ];
              for (const [[ax, ay], [cx, cy], [dx2, dy2]] of pairs) {
                if (isSolid(bx + ax, by + ay) && isSolid(bx + cx, by + cy) && isSolid(bx + dx2, by + dy2)) {
                  freeze = true;
                  break;
                }
              }
            }
            if (freeze) continue;
          }

          const key = nIdx + '|' + nextBoxes.join(',');
          if (visited.has(key)) continue;
          visited.add(key);

          const nextNode = {
            p: nIdx,
            boxes: nextBoxes,
            g: curr.g + 1,
            f: curr.g + 1 + heuristic(nextBoxes) * 1.15,
            pushes: curr.pushes + 1,
            parent: curr,
            move: DIRS[d].code
          };

          if (isGoal(nextBoxes)) {
            const moves = [];
            let trace = nextNode;
            while (trace.parent !== null) {
              moves.push(trace.move);
              trace = trace.parent;
            }
            moves.reverse();
            return {
              solvable: true,
              moves,
              pushes: nextNode.pushes,
              statesExplored: explored,
              timeMs: performance.now() - startTime
            };
          }

          open.push(nextNode);
        } else {
          const key = nIdx + '|' + curr.boxes.join(',');
          if (visited.has(key)) continue;
          visited.add(key);

          open.push({
            p: nIdx,
            boxes: curr.boxes,
            g: curr.g + 1,
            f: curr.g + 1 + heuristic(curr.boxes) * 1.15,
            pushes: curr.pushes,
            parent: curr,
            move: DIRS[d].code.toLowerCase()
          });
        }
      }
    }

    return {
      solvable: false,
      reasonCode: 'UNSOLVABLE',
      statesExplored: explored,
      timeMs: performance.now() - startTime
    };
  }

  global.SokobanSolver = { MinHeap, DIRS, solveSokoban };
})(window);
