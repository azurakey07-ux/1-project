import { STRUCTURE_DEFS } from './catalog';
import { inBounds, tileIndex } from './pathfinding';
import type { RoomInfo, Structure, WorldState } from '../types/game';

const CARDINAL = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

/**
 * Recomputes Steam & Aether conduit networks via BFS across connected built structures.
 * Updates each structure's `networkId` and `powered` flag and writes `world.power`.
 */
export function recomputePowerNetworks(world: WorldState): void {
  const structures = Object.values(world.structures);
  for (const s of structures) {
    s.networkId = 0;
    s.powered = false;
  }

  const visited = new Set<string>();
  let nextNetId = 1;

  let totalSteamSupply = 0;
  let totalSteamDemand = 0;
  let totalAetherSupply = 0;
  let totalAetherDemand = 0;

  let fuelSum = 0;
  let fuelCap = 0;

  for (const s of structures) {
    if (!s.built) continue;
    const def = STRUCTURE_DEFS[s.type];
    if (s.type === 'royal_boiler' || s.type === 'brass_boiler') {
      fuelSum += s.fuel;
      fuelCap += s.maxFuel;
    }

    // Standalone fueled structures (campfires) are powered if they have fuel
    if (!def.conductsGrid) {
      if (def.maxFuel && def.maxFuel > 0) {
        s.powered = s.fuel > 0;
      } else {
        s.powered = true;
      }
      continue;
    }

    if (visited.has(s.id)) continue;

    // BFS this connected component
    const netId = nextNetId++;
    const component: Structure[] = [];
    const queue: Structure[] = [s];
    visited.add(s.id);

    while (queue.length > 0) {
      const cur = queue.shift()!;
      cur.networkId = netId;
      component.push(cur);

      for (const [dx, dy] of CARDINAL) {
        const nx = cur.x + dx;
        const ny = cur.y + dy;
        if (!inBounds(nx, ny, world.width, world.height)) continue;
        const nTile = world.tiles[tileIndex(nx, ny, world.width)];
        if (!nTile.structureId) continue;
        if (visited.has(nTile.structureId)) continue;
        const ns = world.structures[nTile.structureId];
        if (!ns || !ns.built) continue;
        if (!STRUCTURE_DEFS[ns.type].conductsGrid) continue;
        visited.add(ns.id);
        queue.push(ns);
      }
    }

    // Compute supply & demand for this component
    let netSteamSupply = 0;
    let netSteamDemand = 0;
    let netAetherSupply = 0;
    let netAetherDemand = 0;

    for (const node of component) {
      const d = STRUCTURE_DEFS[node.type];
      const needsFuel = (d.maxFuel ?? 0) > 0;
      const activeFuel = !needsFuel || node.fuel > 0.1;

      if (activeFuel && d.steamProduce) {
        netSteamSupply += d.steamProduce;
      }
      if (d.steamConsume) {
        netSteamDemand += d.steamConsume;
      }
      if (d.aetherConsume) {
        netAetherDemand += d.aetherConsume;
      }
    }

    const steamAvailable = netSteamSupply > 0 && netSteamSupply >= netSteamDemand * 0.5;
    // Condensers produce Aether if they receive steam (or royal boiler produces directly when fueled)
    for (const node of component) {
      const d = STRUCTURE_DEFS[node.type];
      if (!d.aetherProduce) continue;
      if (node.type === 'royal_boiler') {
        if (node.fuel > 0.1) netAetherSupply += d.aetherProduce;
      } else if (steamAvailable) {
        netAetherSupply += d.aetherProduce;
      }
    }

    const steamOk = netSteamDemand === 0 || (netSteamSupply > 0 && netSteamSupply >= netSteamDemand);
    const aetherOk = netAetherDemand === 0 || (netAetherSupply > 0 && netAetherSupply >= netAetherDemand);

    for (const node of component) {
      const d = STRUCTURE_DEFS[node.type];
      if (node.type === 'royal_boiler' || node.type === 'brass_boiler') {
        node.powered = node.fuel > 0.1;
      } else if (node.type === 'copper_pipe') {
        node.powered = netSteamSupply > 0 || netAetherSupply > 0;
      } else {
        const needsSteam = (d.steamConsume ?? 0) > 0;
        const needsAether = (d.aetherConsume ?? 0) > 0;
        node.powered = (!needsSteam || steamOk) && (!needsAether || aetherOk);
      }
    }

    totalSteamSupply += netSteamSupply;
    totalSteamDemand += netSteamDemand;
    totalAetherSupply += netAetherSupply;
    totalAetherDemand += netAetherDemand;
  }

  world.power = {
    steamSupply: totalSteamSupply,
    steamDemand: totalSteamDemand,
    steamRatio: totalSteamDemand <= 0 ? (totalSteamSupply > 0 ? 1 : 0) : Math.min(1, totalSteamSupply / totalSteamDemand),
    aetherSupply: totalAetherSupply,
    aetherDemand: totalAetherDemand,
    aetherRatio: totalAetherDemand <= 0 ? (totalAetherSupply > 0 ? 1 : 0) : Math.min(1, totalAetherSupply / totalAetherDemand),
    boilerFuelPct: fuelCap > 0 ? Math.round((fuelSum / fuelCap) * 100) : 0,
  };
}

/**
 * Flood-fills enclosed spaces bounded by built walls/doors (`blocksRoom`)
 * and calculates room temperatures and indoor lighting.
 */
export function recomputeRoomsAndTemperature(world: WorldState): void {
  const { width, height, tiles } = world;
  const total = width * height;
  const visited = new Uint8Array(total);
  const rooms: Record<number, RoomInfo> = {};

  const isWallOrDoor = (idx: number): boolean => {
    const sId = tiles[idx].structureId;
    if (!sId) return false;
    const s = world.structures[sId];
    return !!(s && s.built && STRUCTURE_DEFS[s.type].blocksRoom);
  };

  // Step 1: BFS from all map border tiles -> Outdoors (roomId = 0)
  const queue = new Int32Array(total);
  let qHead = 0;
  let qTail = 0;

  for (let x = 0; x < width; x++) {
    const top = tileIndex(x, 0, width);
    const bot = tileIndex(x, height - 1, width);
    if (!visited[top] && !isWallOrDoor(top)) {
      visited[top] = 1;
      tiles[top].roomId = 0;
      queue[qTail++] = top;
    }
    if (!visited[bot] && !isWallOrDoor(bot)) {
      visited[bot] = 1;
      tiles[bot].roomId = 0;
      queue[qTail++] = bot;
    }
  }
  for (let y = 1; y < height - 1; y++) {
    const left = tileIndex(0, y, width);
    const right = tileIndex(width - 1, y, width);
    if (!visited[left] && !isWallOrDoor(left)) {
      visited[left] = 1;
      tiles[left].roomId = 0;
      queue[qTail++] = left;
    }
    if (!visited[right] && !isWallOrDoor(right)) {
      visited[right] = 1;
      tiles[right].roomId = 0;
      queue[qTail++] = right;
    }
  }

  while (qHead < qTail) {
    const cur = queue[qHead++];
    const cx = cur % width;
    const cy = Math.floor(cur / width);
    for (const [dx, dy] of CARDINAL) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (!inBounds(nx, ny, width, height)) continue;
      const nIdx = tileIndex(nx, ny, width);
      if (visited[nIdx] || isWallOrDoor(nIdx)) continue;
      visited[nIdx] = 1;
      tiles[nIdx].roomId = 0;
      queue[qTail++] = nIdx;
    }
  }

  // Step 2: Label remaining unvisited non-wall tiles as indoor rooms
  let nextRoomId = 1;
  for (let i = 0; i < total; i++) {
    if (isWallOrDoor(i)) {
      tiles[i].roomId = 0;
      tiles[i].tempC = world.outdoorTempC;
      continue;
    }
    if (visited[i]) continue;

    const roomId = nextRoomId++;
    qHead = 0;
    qTail = 0;
    visited[i] = 1;
    queue[qTail++] = i;
    const roomTileIndices: number[] = [];

    let heatBonus = 0;
    let lit = false;

    while (qHead < qTail) {
      const cur = queue[qHead++];
      tiles[cur].roomId = roomId;
      roomTileIndices.push(cur);

      const sId = tiles[cur].structureId;
      if (sId) {
        const s = world.structures[sId];
        if (s && s.built && s.powered) {
          const def = STRUCTURE_DEFS[s.type];
          if (def.heatOutput) heatBonus += def.heatOutput;
          if (def.lightColor) lit = true;
        }
      }

      const cx = cur % width;
      const cy = Math.floor(cur / width);
      for (const [dx, dy] of CARDINAL) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (!inBounds(nx, ny, width, height)) continue;
        const nIdx = tileIndex(nx, ny, width);
        if (visited[nIdx] || isWallOrDoor(nIdx)) continue;
        visited[nIdx] = 1;
        queue[qTail++] = nIdx;
      }
    }

    // Enclosed insulation lifts cold outdoor temperatures slightly, plus active heaters
    const tileCount = Math.max(1, roomTileIndices.length);
    const insulationBoost = world.outdoorTempC < 16 ? Math.min(6, (16 - world.outdoorTempC) * 0.35) : 0;
    const scaledHeat = heatBonus * Math.min(1.4, 24 / Math.max(10, tileCount));
    const roomTemp = Math.min(28, Math.round((world.outdoorTempC + insulationBoost + scaledHeat) * 10) / 10);

    rooms[roomId] = {
      id: roomId,
      tileCount,
      tempC: roomTemp,
      lit,
    };

    for (const idx of roomTileIndices) {
      tiles[idx].tempC = roomTemp;
    }
  }

  // Outdoor tiles get outdoor temp + local warmth near boilers/campfires
  for (let i = 0; i < total; i++) {
    if (tiles[i].roomId === 0) {
      tiles[i].tempC = world.outdoorTempC;
    }
  }

  for (const s of Object.values(world.structures)) {
    if (!s.built || !s.powered) continue;
    const def = STRUCTURE_DEFS[s.type];
    if (!def.heatOutput) continue;
    const centerTile = tiles[tileIndex(s.x, s.y, width)];
    if (centerTile.roomId !== 0) continue; // indoor already handled
    const radius = 4;
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const tx = s.x + dx;
        const ty = s.y + dy;
        if (!inBounds(tx, ty, width, height)) continue;
        const dist = Math.hypot(dx, dy);
        if (dist > radius) continue;
        const idx = tileIndex(tx, ty, width);
        if (tiles[idx].roomId === 0) {
          const boost = def.heatOutput * 0.55 * (1 - dist / (radius + 0.5));
          tiles[idx].tempC = Math.min(24, Math.max(tiles[idx].tempC, world.outdoorTempC + boost));
        }
      }
    }
  }

  world.rooms = rooms;
}
