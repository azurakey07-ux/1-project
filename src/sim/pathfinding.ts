import { STRUCTURE_DEFS } from './catalog';
import type { WorldState } from '../types/game';

export interface GridPoint {
  x: number;
  y: number;
}

export function tileIndex(x: number, y: number, width: number): number {
  return y * width + x;
}

export function inBounds(x: number, y: number, width: number, height: number): boolean {
  return x >= 0 && y >= 0 && x < width && y < height;
}

export function isTileWalkable(world: WorldState, x: number, y: number): boolean {
  if (!inBounds(x, y, world.width, world.height)) return false;
  const tile = world.tiles[tileIndex(x, y, world.width)];
  if (!tile) return false;
  if (tile.terrain === 'water_deep') return false;
  if (
    tile.prop === 'vein_coal' ||
    tile.prop === 'vein_iron' ||
    tile.prop === 'vein_aether' ||
    tile.prop === 'ruin_pillar' ||
    tile.prop === 'ruin_monolith'
  ) {
    return false;
  }
  if (tile.structureId) {
    const s = world.structures[tile.structureId];
    if (s && s.built && STRUCTURE_DEFS[s.type].blocksMovement) {
      return false;
    }
  }
  return true;
}

export function getTileMoveCost(world: WorldState, x: number, y: number): number {
  const tile = world.tiles[tileIndex(x, y, world.width)];
  if (!tile) return 10;
  if (tile.floor === 'stone_floor') return 0.78;
  if (tile.floor === 'wood_floor') return 0.85;
  if (tile.terrain === 'water_shallow') return 2.1;
  if (tile.terrain === 'ruin_stone') return 0.9;
  if (tile.prop === 'tree_pine' || tile.prop === 'tree_oak') return 1.45;
  if (tile.structureId) {
    const s = world.structures[tile.structureId];
    if (s && s.type === 'barricade') return 1.8;
    if (s && s.type === 'gate_door') return 1.15;
  }
  return 1.0;
}

const DIRS = [
  { dx: 1, dy: 0, cost: 1 },
  { dx: -1, dy: 0, cost: 1 },
  { dx: 0, dy: 1, cost: 1 },
  { dx: 0, dy: -1, cost: 1 },
  { dx: 1, dy: 1, cost: 1.414 },
  { dx: -1, dy: 1, cost: 1.414 },
  { dx: 1, dy: -1, cost: 1.414 },
  { dx: -1, dy: -1, cost: 1.414 },
];

/**
 * Finds a path from (startX, startY) to (goalX, goalY) using A*.
 * If allowAdjacent is true (e.g. chopping a tree, mining a vein, building a wall),
 * stops at any tile within Chebyshev distance <= 1 of the goal.
 */
export function findPath(
  world: WorldState,
  startX: number,
  startY: number,
  goalX: number,
  goalY: number,
  allowAdjacent = false,
  maxExpansions = 900
): GridPoint[] {
  const sx = Math.round(startX);
  const sy = Math.round(startY);
  const gx = Math.round(goalX);
  const gy = Math.round(goalY);

  if (!inBounds(sx, sy, world.width, world.height) || !inBounds(gx, gy, world.width, world.height)) {
    return [];
  }

  if (sx === gx && sy === gy) return [];
  if (allowAdjacent && Math.max(Math.abs(sx - gx), Math.abs(sy - gy)) <= 1 && isTileWalkable(world, sx, sy)) {
    return [];
  }

  if (!allowAdjacent && !isTileWalkable(world, gx, gy)) {
    const fallback = findNearestWalkable(world, gx, gy, 3);
    if (!fallback) return [];
    return findPath(world, sx, sy, fallback.x, fallback.y, false, maxExpansions);
  }

  const total = world.width * world.height;
  const gScore = new Float32Array(total);
  gScore.fill(1e9);
  const fScore = new Float32Array(total);
  fScore.fill(1e9);
  const cameFrom = new Int32Array(total);
  cameFrom.fill(-1);
  const closed = new Uint8Array(total);
  const inOpen = new Uint8Array(total);

  const startIdx = tileIndex(sx, sy, world.width);
  const goalIdx = tileIndex(gx, gy, world.width);

  gScore[startIdx] = 0;
  fScore[startIdx] = Math.hypot(gx - sx, gy - sy);

  // Min-heap of indices keyed by fScore
  const heap: number[] = [startIdx];
  inOpen[startIdx] = 1;

  const pushHeap = (node: number) => {
    heap.push(node);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (fScore[heap[p]] <= fScore[heap[i]]) break;
      const tmp = heap[p];
      heap[p] = heap[i];
      heap[i] = tmp;
      i = p;
    }
  };

  const popHeap = (): number => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length > 0) {
      heap[0] = last;
      let i = 0;
      const len = heap.length;
      while (true) {
        let smallest = i;
        const l = i * 2 + 1;
        const r = i * 2 + 2;
        if (l < len && fScore[heap[l]] < fScore[heap[smallest]]) smallest = l;
        if (r < len && fScore[heap[r]] < fScore[heap[smallest]]) smallest = r;
        if (smallest === i) break;
        const tmp = heap[i];
        heap[i] = heap[smallest];
        heap[smallest] = tmp;
        i = smallest;
      }
    }
    return top;
  };

  let expansions = 0;
  let reachedIdx = -1;

  while (heap.length > 0 && expansions < maxExpansions) {
    const current = popHeap();
    if (closed[current]) continue;
    closed[current] = 1;
    expansions++;

    const cx = current % world.width;
    const cy = Math.floor(current / world.width);

    if (current === goalIdx || (allowAdjacent && Math.max(Math.abs(cx - gx), Math.abs(cy - gy)) <= 1)) {
      reachedIdx = current;
      break;
    }

    for (let i = 0; i < DIRS.length; i++) {
      const { dx, dy, cost } = DIRS[i];
      const nx = cx + dx;
      const ny = cy + dy;
      if (!inBounds(nx, ny, world.width, world.height)) continue;
      const nIdx = tileIndex(nx, ny, world.width);
      if (closed[nIdx]) continue;

      if (!isTileWalkable(world, nx, ny)) continue;

      // Prevent diagonal corner cutting through walls
      if (dx !== 0 && dy !== 0) {
        if (!isTileWalkable(world, cx + dx, cy) || !isTileWalkable(world, cx, cy + dy)) {
          continue;
        }
      }

      const moveMult = getTileMoveCost(world, nx, ny);
      const tentativeG = gScore[current] + cost * moveMult;
      if (tentativeG < gScore[nIdx]) {
        cameFrom[nIdx] = current;
        gScore[nIdx] = tentativeG;
        fScore[nIdx] = tentativeG + Math.hypot(gx - nx, gy - ny);
        if (!inOpen[nIdx]) {
          inOpen[nIdx] = 1;
          pushHeap(nIdx);
        } else {
          // Push duplicate entry; closed[] skips stale pops
          pushHeap(nIdx);
        }
      }
    }
  }

  if (reachedIdx === -1) return [];

  const path: GridPoint[] = [];
  let cur = reachedIdx;
  while (cur !== -1 && cur !== startIdx) {
    path.push({ x: cur % world.width, y: Math.floor(cur / world.width) });
    cur = cameFrom[cur];
  }
  path.reverse();
  return path;
}

export function findNearestWalkable(
  world: WorldState,
  cx: number,
  cy: number,
  maxRadius = 4
): GridPoint | null {
  if (isTileWalkable(world, cx, cy)) return { x: cx, y: cy };
  for (let r = 1; r <= maxRadius; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
        const x = cx + dx;
        const y = cy + dy;
        if (isTileWalkable(world, x, y)) return { x, y };
      }
    }
  }
  return null;
}
