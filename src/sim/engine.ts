import {
  ALL_RESOURCE_KEYS,
  ALL_TRAITS,
  ARMORS,
  COLONIST_NAMES,
  CRAFT_RECIPES,
  DAYS_PER_SEASON,
  FLOOR_COSTS,
  SIM_SECONDS_PER_HOUR,
  STRUCTURE_DEFS,
  TECH_TREE,
  WEAPONS,
} from './catalog';
import { recomputePowerNetworks, recomputeRoomsAndTemperature } from './networks';
import { findNearestWalkable, findPath, inBounds, isTileWalkable, tileIndex } from './pathfinding';
import { SeededRng } from './rng';
import { createColonistEntity } from './worldGen';
import type {
  AudioEvent,
  Colonist,
  ColonistJob,
  ColonistRole,
  Enemy,
  EnemyKind,
  EnemyPolicy,
  EventLetter,
  FactionId,
  FloorType,
  OrderType,
  ResourceKey,
  ResourceMap,
  Season,
  Structure,
  StructureType,
  ThoughtModifier,
  WeatherType,
  WorkPriority,
  WorkType,
  WorldState,
  ZoneType,
} from '../types/game';

const SEASONS: Season[] = ['Spring', 'Summer', 'Autumn', 'Winter'];

export function hasResources(res: ResourceMap, cost: Partial<ResourceMap>): boolean {
  for (const [k, v] of Object.entries(cost)) {
    if (!v) continue;
    if ((res[k as ResourceKey] ?? 0) < v) return false;
  }
  return true;
}

export function spendResources(res: ResourceMap, cost: Partial<ResourceMap>): boolean {
  if (!hasResources(res, cost)) return false;
  for (const [k, v] of Object.entries(cost)) {
    if (!v) continue;
    res[k as ResourceKey] = Math.max(0, (res[k as ResourceKey] ?? 0) - v);
  }
  return true;
}

export function isTechUnlocked(world: WorldState, techId?: string): boolean {
  if (!techId) return true;
  return world.unlockedTechs.includes(techId);
}

export function pushLetter(
  world: WorldState,
  letter: Omit<EventLetter, 'id' | 'day' | 'read'>,
  emit?: (ev: AudioEvent) => void
): EventLetter {
  const created: EventLetter = {
    ...letter,
    id: `let_${world.day}_${world.tickCount}_${world.letters.length}`,
    day: world.day,
    read: false,
  };
  world.letters.unshift(created);
  if (world.letters.length > 24) world.letters.pop();
  emit?.({ type: letter.kind === 'threat' || letter.kind === 'critical' ? 'raid_horn' : 'letter' });
  return created;
}

// =========================================================================
// PLAYER COMMANDS
// =========================================================================

export function placeStructureBlueprint(
  world: WorldState,
  type: StructureType,
  x: number,
  y: number,
  emit?: (ev: AudioEvent) => void
): { ok: boolean; reason?: string } {
  if (!inBounds(x, y, world.width, world.height)) return { ok: false, reason: 'out_of_bounds' };
  const def = STRUCTURE_DEFS[type];
  if (!def || !def.buildable) return { ok: false, reason: 'not_buildable' };
  if (!isTechUnlocked(world, def.techRequired)) return { ok: false, reason: 'tech_locked' };

  const tile = world.tiles[tileIndex(x, y, world.width)];
  if (tile.terrain === 'water_deep') return { ok: false, reason: 'blocked_water' };
  if (tile.structureId) return { ok: false, reason: 'occupied' };
  if (
    tile.prop === 'vein_coal' ||
    tile.prop === 'vein_iron' ||
    tile.prop === 'vein_aether' ||
    tile.prop === 'ruin_pillar' ||
    tile.prop === 'ruin_monolith'
  ) {
    return { ok: false, reason: 'blocked_prop' };
  }

  if (!spendResources(world.resources, def.cost)) {
    return { ok: false, reason: 'insufficient_resources' };
  }

  // Clear light foliage/crops automatically
  if (tile.prop === 'tree_pine' || tile.prop === 'tree_oak') {
    world.resources.timber += 6;
    tile.prop = 'none';
  } else if (tile.prop === 'berry_bush' || tile.prop === 'crop_wheat' || tile.prop === 'crop_herbs') {
    tile.prop = 'none';
  }

  const id = `str_${world.tickCount}_${x}_${y}`;
  const s: Structure = {
    id,
    type,
    x,
    y,
    hp: Math.max(20, Math.round(def.maxHp * 0.25)),
    maxHp: def.maxHp,
    built: false,
    buildProgress: 0,
    buildWork: def.buildWork,
    fuel: def.maxFuel ? Math.round(def.maxFuel * 0.35) : 0,
    maxFuel: def.maxFuel ?? 0,
    powered: false,
    networkId: 0,
    fireCooldown: 0,
    hitFlash: 0,
  };
  world.structures[id] = s;
  tile.structureId = id;
  tile.order = 'none';
  emit?.({ type: 'click', x, y });
  return { ok: true };
}

export function placeFloorTile(
  world: WorldState,
  floorType: FloorType,
  x: number,
  y: number,
  emit?: (ev: AudioEvent) => void
): boolean {
  if (!inBounds(x, y, world.width, world.height)) return false;
  const tile = world.tiles[tileIndex(x, y, world.width)];
  if (tile.terrain === 'water_deep' || tile.terrain === 'water_shallow') return false;
  if (tile.floor === floorType) return false;
  if (floorType !== 'none') {
    const cost = FLOOR_COSTS[floorType];
    if (!spendResources(world.resources, cost)) return false;
  }
  tile.floor = floorType;
  emit?.({ type: 'build', x, y });
  return true;
}

export function applyTileOrder(
  world: WorldState,
  orderType: OrderType,
  x: number,
  y: number
): boolean {
  if (!inBounds(x, y, world.width, world.height)) return false;
  const tile = world.tiles[tileIndex(x, y, world.width)];
  if (orderType === 'none') {
    tile.order = 'none';
    return true;
  }
  if (orderType === 'chop') {
    if (tile.prop === 'tree_pine' || tile.prop === 'tree_oak') {
      tile.order = 'chop';
      return true;
    }
    return false;
  }
  if (orderType === 'mine') {
    if (
      tile.prop === 'vein_coal' ||
      tile.prop === 'vein_iron' ||
      tile.prop === 'vein_aether' ||
      tile.prop === 'ruin_pillar' ||
      tile.prop === 'ruin_monolith'
    ) {
      tile.order = 'mine';
      return true;
    }
    return false;
  }
  if (orderType === 'harvest') {
    if (tile.prop === 'berry_bush' || tile.prop === 'crop_wheat' || tile.prop === 'crop_herbs') {
      tile.order = 'harvest';
      return true;
    }
    return false;
  }
  if (orderType === 'deconstruct') {
    if (tile.structureId) {
      const s = world.structures[tile.structureId];
      if (s && s.type !== 'royal_boiler') {
        tile.order = 'deconstruct';
        return true;
      }
    }
    return false;
  }
  return false;
}

export function applyZoneTile(world: WorldState, zoneType: ZoneType, x: number, y: number): boolean {
  if (!inBounds(x, y, world.width, world.height)) return false;
  const tile = world.tiles[tileIndex(x, y, world.width)];
  if (tile.terrain === 'water_deep' || tile.terrain === 'water_shallow') return false;
  if (zoneType === 'grow_wheat' || zoneType === 'grow_herbs') {
    if (tile.terrain === 'stone' || tile.terrain === 'ruin_stone') return false;
  }
  tile.zone = zoneType;
  return true;
}

export function cycleWorkPriority(world: WorldState, colonistId: string, work: WorkType): void {
  const c = world.colonists.find((col) => col.id === colonistId);
  if (!c) return;
  const cur = c.priorities[work];
  const next: WorkPriority = cur === 0 ? 1 : cur === 4 ? 0 : ((cur + 1) as WorkPriority);
  c.priorities[work] = next;
  world.objectives.workAdjusted = true;
}

export function selectActiveTech(world: WorldState, techId: string): boolean {
  const tech = TECH_TREE.find((t) => t.id === techId);
  if (!tech) return false;
  if (world.unlockedTechs.includes(techId)) return false;
  if (!tech.prereqs.every((p) => world.unlockedTechs.includes(p))) return false;
  world.activeTechId = techId;
  world.objectives.researchStarted = true;
  return true;
}

export function addCraftBill(world: WorldState, recipeId: string, delta = 1): boolean {
  const recipe = CRAFT_RECIPES.find((r) => r.id === recipeId);
  if (!recipe || !isTechUnlocked(world, recipe.techRequired)) return false;
  const existing = world.craftBills.find((b) => b.recipeId === recipeId);
  if (existing) {
    existing.remaining = Math.max(0, existing.remaining + delta);
    if (existing.remaining === 0) {
      world.craftBills = world.craftBills.filter((b) => b.id !== existing.id);
    }
  } else if (delta > 0) {
    world.craftBills.push({
      id: `bill_${recipeId}_${world.tickCount}`,
      recipeId,
      remaining: delta,
      progress: 0,
    });
  }
  return true;
}

export function toggleDraftColonists(world: WorldState, colonistIds: string[]): void {
  const selected = world.colonists.filter((c) => colonistIds.includes(c.id) && c.alive && !c.onExpedition);
  if (selected.length === 0) return;
  const anyUndrafted = selected.some((c) => !c.drafted);
  for (const c of selected) {
    c.drafted = anyUndrafted;
    c.draftTarget = null;
    c.attackTargetId = null;
    if (anyUndrafted) {
      c.job = null;
      c.path = [];
    }
  }
}

export function issueDraftMove(world: WorldState, colonistIds: string[], tx: number, ty: number): void {
  const drafted = world.colonists.filter((c) => colonistIds.includes(c.id) && c.alive && c.drafted && !c.onExpedition);
  drafted.forEach((c, idx) => {
    const ox = idx === 0 ? 0 : idx === 1 ? 1 : idx === 2 ? -1 : 0;
    const oy = idx === 3 ? 1 : 0;
    const dest = findNearestWalkable(world, tx + ox, ty + oy, 3) ?? { x: tx, y: ty };
    c.draftTarget = dest;
    c.attackTargetId = null;
    c.path = findPath(world, c.x, c.y, dest.x, dest.y, false);
  });
}

export function issueDraftAttack(world: WorldState, colonistIds: string[], enemyId: string): void {
  const drafted = world.colonists.filter((c) => colonistIds.includes(c.id) && c.alive && c.drafted && !c.onExpedition);
  for (const c of drafted) {
    c.attackTargetId = enemyId;
    c.draftTarget = null;
  }
}

export function launchRuinExpedition(
  world: WorldState,
  siteId: string,
  colonistIds: string[],
  emit?: (ev: AudioEvent) => void
): { ok: boolean; reason?: string } {
  if (world.activeExpedition) return { ok: false, reason: 'already_active' };
  const site = world.ruinSites.find((s) => s.id === siteId);
  if (!site) return { ok: false, reason: 'missing_site' };
  const squad = world.colonists.filter((c) => colonistIds.includes(c.id) && c.alive && !c.onExpedition);
  if (squad.length === 0) return { ok: false, reason: 'no_squad' };
  const rationCost = squad.length * 4;
  if (world.resources.rations < rationCost) return { ok: false, reason: 'need_rations' };

  world.resources.rations -= rationCost;
  for (const c of squad) {
    c.onExpedition = true;
    c.drafted = false;
    c.job = null;
    c.path = [];
  }

  const rng = new SeededRng(world.seed + world.tickCount + site.distanceDays * 31);
  const events: Array<'vault_lock' | 'rune_altar' | 'ambush'> = ['vault_lock', 'rune_altar', 'ambush'];

  world.activeExpedition = {
    id: `exp_${world.day}_${world.tickCount}`,
    siteId,
    colonistIds: squad.map((s) => s.id),
    phase: 'traveling',
    progress: 0,
    durationHours: Math.max(8, site.distanceDays * 10),
    eventKind: rng.pick(events),
  };
  world.objectives.expeditionLaunched = true;
  emit?.({ type: 'letter' });
  return { ok: true };
}

export function resolveExpeditionChoice(
  world: WorldState,
  choice: 'careful' | 'bold' | 'arcane',
  emit?: (ev: AudioEvent) => void
): void {
  const exp = world.activeExpedition;
  if (!exp || exp.phase !== 'event') return;
  const site = world.ruinSites.find((s) => s.id === exp.siteId);
  if (!site) return;

  const squad = world.colonists.filter((c) => exp.colonistIds.includes(c.id));
  const bestSkill = squad.reduce(
    (acc, c) =>
      Math.max(
        acc,
        choice === 'arcane' ? c.skills.alchemy : choice === 'bold' ? c.skills.combat : c.skills.construction
      ),
    4
  );

  const bonusMult = choice === 'bold' ? 1.35 : choice === 'arcane' ? 1.25 : 0.95;
  const riskChance = choice === 'bold' ? 0.35 : choice === 'arcane' ? 0.2 : 0.08;
  const rng = new SeededRng(world.seed + world.tickCount + bestSkill * 17);
  const hurt = rng.next() < Math.max(0.05, riskChance - bestSkill * 0.015);

  if (hurt && squad.length > 0) {
    const unlucky = rng.pick(squad);
    unlucky.hp = Math.max(25, unlucky.hp - rng.int(12, 26));
  }

  const silverGain = Math.round(site.silverReward * bonusMult);
  const aetherGain = Math.round(site.aetherReward * bonusMult);
  world.resources.silver += silverGain;
  world.resources.aether += aetherGain;
  world.resources.iron += rng.int(8, 18);

  if (site.hasRelic && !site.explored) {
    world.resources.relics += 1;
    site.hasRelic = false;
  }
  site.explored = true;

  // Ancient blueprint boosts active research!
  if (world.activeTechId) {
    world.techProgress[world.activeTechId] = (world.techProgress[world.activeTechId] ?? 0) + 35;
  }

  // Pale Rune notices ruin excavation
  if (choice === 'bold') {
    world.factions.pale_rune.relation = Math.max(-100, world.factions.pale_rune.relation - 8);
  } else if (choice === 'arcane') {
    world.factions.pale_rune.relation = Math.min(100, world.factions.pale_rune.relation + 6);
  }

  exp.phase = 'returning';
  exp.progress = 0;
  exp.resolvedOutcome = `+${silverGain} Ag, +${aetherGain} Ae`;
  emit?.({ type: 'trade_chime' });
}

export function tradeWithMerchant(
  world: WorldState,
  resource: ResourceKey,
  action: 'buy' | 'sell',
  amount = 5,
  emit?: (ev: AudioEvent) => void
): boolean {
  if (!world.merchant.active) return false;
  const offer = world.merchant.offers.find((o) => o.resource === resource);
  if (!offer) return false;

  if (action === 'buy') {
    const qty = Math.min(amount, offer.stock);
    if (qty <= 0) return false;
    const totalCost = qty * offer.buyPrice;
    if (world.resources.silver < totalCost) return false;
    world.resources.silver -= totalCost;
    world.resources[resource] += qty;
    offer.stock -= qty;
    emit?.({ type: 'trade_chime' });
    return true;
  } else {
    const qty = Math.min(amount, Math.floor(world.resources[resource]));
    if (qty <= 0) return false;
    world.resources[resource] -= qty;
    world.resources.silver += qty * offer.sellPrice;
    offer.stock += qty;
    emit?.({ type: 'trade_chime' });
    return true;
  }
}

export function sendFactionGift(
  world: WorldState,
  factionId: FactionId,
  resource: 'silver' | 'aether',
  emit?: (ev: AudioEvent) => void
): boolean {
  const cost = resource === 'silver' ? 60 : 12;
  if (world.resources[resource] < cost) return false;
  world.resources[resource] -= cost;
  const f = world.factions[factionId];
  f.relation = Math.min(100, f.relation + (resource === 'aether' && factionId === 'pale_rune' ? 24 : 18));
  if (f.relation >= -10) f.hostile = false;
  emit?.({ type: 'trade_chime' });
  return true;
}

export function callFactionAirship(
  world: WorldState,
  factionId: FactionId,
  emit?: (ev: AudioEvent) => void
): boolean {
  const f = world.factions[factionId];
  if (!f || f.hostile || f.relation < 20 || world.merchant.active) return false;
  if (world.resources.silver < 25) return false;
  world.resources.silver -= 25;
  spawnMerchantAirship(world, factionId, emit);
  return true;
}

export function acceptWandererFromLetter(world: WorldState, letterId: string, emit?: (ev: AudioEvent) => void): boolean {
  const letter = world.letters.find((l) => l.id === letterId);
  if (!letter || letter.actionResolved || letter.actionType !== 'accept_wanderer') return false;
  letter.actionResolved = true;
  letter.read = true;

  const rng = new SeededRng(world.seed + world.tickCount + world.colonists.length * 41);
  const roles: Array<Exclude<ColonistRole, 'Golem'>> = ['Artificer', 'Knight', 'Alchemist', 'Pioneer'];
  const role = rng.pick(roles);
  const used = new Set(world.colonists.map((c) => c.name));
  let name = rng.pick(COLONIST_NAMES);
  for (let i = 0; i < 20 && used.has(name); i++) name = rng.pick(COLONIST_NAMES);
  const t1 = rng.pick(ALL_TRAITS);
  const t2 = rng.pick(ALL_TRAITS.filter((t) => t !== t1));

  const cx = Math.floor(world.width / 2);
  const cy = Math.floor(world.height / 2);
  const spot = findNearestWalkable(world, cx, cy + 3, 6) ?? { x: cx, y: cy + 2 };

  const newCol = createColonistEntity(
    `col_${world.colonists.length + 1}_${world.tickCount}`,
    name,
    role,
    spot.x,
    spot.y,
    [t1, t2],
    rng
  );
  world.colonists.push(newCol);
  emit?.({ type: 'trade_chime' });
  return true;
}

export function triggerEndgameActivation(
  world: WorldState,
  kind: 'skyship' | 'beacon',
  emit?: (ev: AudioEvent) => void
): boolean {
  if (world.endgameState !== 'none') return false;
  const targetType: StructureType = kind === 'skyship' ? 'skyship_drydock' : 'citadel_beacon';
  const struct = Object.values(world.structures).find((s) => s.type === targetType && s.built && s.powered);
  if (!struct) return false;

  world.endgameState = kind === 'skyship' ? 'skyship_charging' : 'beacon_charging';
  world.endgameCountdownHours = 72; // 3 full days of siege defense
  pushLetter(
    world,
    {
      kind: 'critical',
      titleKey: kind === 'skyship' ? 'letter.skyship_ignition.title' : 'letter.beacon_ignition.title',
      bodyKey: kind === 'skyship' ? 'letter.skyship_ignition.body' : 'letter.beacon_ignition.body',
      jumpTo: { x: struct.x, y: struct.y },
    },
    emit
  );
  spawnRaidWave(world, kind === 'skyship' ? 'sky_corsair' : 'pale_rune', 1.25, emit);
  return true;
}

export function continueEndlessSandbox(world: WorldState): void {
  world.endlessMode = true;
  world.endgameState = 'none';
  world.endgameCountdownHours = 0;
}

// =========================================================================
// SPAWNERS (MERCHANTS, RAIDS, GOLEMS)
// =========================================================================

export function spawnMerchantAirship(
  world: WorldState,
  factionId: FactionId,
  emit?: (ev: AudioEvent) => void
): void {
  const rng = new SeededRng(world.seed + world.day * 73 + world.tickCount);
  const cx = Math.floor(world.width / 2);
  const cy = Math.floor(world.height / 2);

  world.merchant = {
    active: true,
    factionId,
    hoursRemaining: 16,
    x: cx - 18,
    y: cy - 6,
    offers: [
      { resource: 'timber', stock: rng.int(35, 65), buyPrice: 3, sellPrice: 1 },
      { resource: 'stone', stock: rng.int(30, 55), buyPrice: 3, sellPrice: 1 },
      { resource: 'coal', stock: rng.int(25, 45), buyPrice: 4, sellPrice: 2 },
      { resource: 'iron', stock: rng.int(25, 50), buyPrice: 6, sellPrice: 3 },
      { resource: 'aether', stock: rng.int(12, 26), buyPrice: 12, sellPrice: 7 },
      { resource: 'rations', stock: rng.int(20, 40), buyPrice: 5, sellPrice: 2 },
      { resource: 'herbs', stock: rng.int(14, 28), buyPrice: 6, sellPrice: 3 },
      { resource: 'elixirs', stock: rng.int(3, 7), buyPrice: 22, sellPrice: 11 },
      { resource: 'relics', stock: factionId === 'pale_rune' ? 1 : 0, buyPrice: 180, sellPrice: 90 },
    ],
  };

  pushLetter(
    world,
    {
      kind: 'trade',
      titleKey: 'letter.merchant.title',
      bodyKey: 'letter.merchant.body',
      params: { faction: factionId },
      jumpTo: { x: cx, y: cy - 6 },
      actionType: 'open_trade',
    },
    emit
  );
  emit?.({ type: 'trade_chime' });
}

export function spawnRaidWave(
  world: WorldState,
  source: FactionId | 'wild',
  scale = 1.0,
  emit?: (ev: AudioEvent) => void
): void {
  const rng = new SeededRng(world.seed + world.tickCount * 13 + world.day * 29);
  const diffMult = world.difficulty === 'frontier' ? 0.75 : world.difficulty === 'ironclad' ? 1.35 : 1.0;
  const count = Math.max(2, Math.min(8, Math.round((2 + world.day * 0.28) * scale * diffMult)));

  // Pick a walkable border entry cluster
  const edge = rng.int(0, 3);
  let baseX = 2;
  let baseY = Math.floor(world.height / 2);
  if (edge === 0) {
    baseX = rng.int(6, world.width - 7);
    baseY = 2;
  } else if (edge === 1) {
    baseX = rng.int(6, world.width - 7);
    baseY = world.height - 3;
  } else if (edge === 2) {
    baseX = 2;
    baseY = rng.int(6, world.height - 7);
  } else {
    baseX = world.width - 3;
    baseY = rng.int(6, world.height - 7);
  }

  const spawnAnchor = findNearestWalkable(world, baseX, baseY, 6) ?? { x: 3, y: 3 };

  const rosterForSource: Array<{ kind: EnemyKind; policy: EnemyPolicy; hp: number; dmg: number; range: number; speed: number }> =
    source === 'sky_corsair'
      ? [
          { kind: 'sky_corsair', policy: 'ranged_kiter', hp: 72, dmg: 11, range: 6.5, speed: 2.35 },
          { kind: 'iron_merc', policy: 'shield_charger', hp: 105, dmg: 14, range: 1.5, speed: 2.1 },
        ]
      : source === 'pale_rune'
      ? [
          { kind: 'pale_cultist', policy: 'arcane_caster', hp: 68, dmg: 13, range: 7.0, speed: 2.2 },
          { kind: 'ruin_guardian', policy: 'heavy_juggernaut', hp: 155, dmg: 18, range: 1.7, speed: 1.55 },
        ]
      : source === 'iron_cog'
      ? [
          { kind: 'iron_merc', policy: 'shield_charger', hp: 110, dmg: 14, range: 1.6, speed: 2.1 },
          { kind: 'sky_corsair', policy: 'ranged_kiter', hp: 75, dmg: 12, range: 6.5, speed: 2.3 },
        ]
      : [
          { kind: 'arcane_wolf', policy: 'pack_flanker', hp: 62, dmg: 11, range: 1.4, speed: 3.15 },
          { kind: 'ruin_guardian', policy: 'heavy_juggernaut', hp: 140, dmg: 16, range: 1.6, speed: 1.55 },
        ];

  for (let i = 0; i < count; i++) {
    const spec = rosterForSource[i % rosterForSource.length];
    const spot = findNearestWalkable(world, spawnAnchor.x + (i % 3) - 1, spawnAnchor.y + Math.floor(i / 3) - 1, 4) ?? spawnAnchor;
    world.enemies.push({
      id: `en_${world.tickCount}_${i}_${rng.int(10, 999)}`,
      kind: spec.kind,
      policy: spec.policy,
      factionId: source,
      x: spot.x,
      y: spot.y,
      facing: 's',
      path: [],
      hp: spec.hp,
      maxHp: spec.hp,
      damage: spec.dmg,
      range: spec.range,
      speed: spec.speed,
      attackCooldown: rng.range(0.2, 0.8),
      windupTimer: 0,
      windupMax: spec.policy === 'heavy_juggernaut' || spec.policy === 'arcane_caster' ? 0.55 : 0.35,
      targetId: null,
      targetPos: null,
      animTime: rng.range(0, 5),
      hitFlash: 0,
      koTimer: 0,
      alive: true,
    });
  }

  pushLetter(
    world,
    {
      kind: 'threat',
      titleKey: 'letter.raid.title',
      bodyKey: 'letter.raid.body',
      params: { count, source },
      jumpTo: { x: spawnAnchor.x, y: spawnAnchor.y },
    },
    emit
  );
}

// =========================================================================
// MAIN FIXED-TIMESTEP SIMULATION LOOP
// =========================================================================

export function stepSimulation(world: WorldState, dt: number, emit?: (ev: AudioEvent) => void): void {
  if (world.endgameState === 'victory_skyship' || world.endgameState === 'victory_beacon' || world.endgameState === 'defeat') {
    return;
  }

  const clampedDt = Math.min(0.1, Math.max(0, dt));
  world.tickCount += 1;

  const deltaHours = clampedDt / SIM_SECONDS_PER_HOUR;
  const prevDay = world.day;
  world.hour += deltaHours;

  if (world.hour >= 24) {
    world.hour -= 24;
    world.day += 1;
    world.chronicle.daysSurvived = world.day;
    world.dayInSeason += 1;
    if (world.dayInSeason > DAYS_PER_SEASON) {
      world.dayInSeason = 1;
      const idx = SEASONS.indexOf(world.season);
      world.season = SEASONS[(idx + 1) % SEASONS.length];
    }
  }

  updateWeatherAndTemp(world, deltaHours, emit);
  updateBoilerFuelAndPower(world, deltaHours);
  updateCrops(world, deltaHours);
  updateMerchantAirship(world, deltaHours, clampedDt, emit);
  updateExpedition(world, deltaHours, emit);
  updateStoryteller(world, deltaHours, prevDay !== world.day, emit);
  updateEndgameSiege(world, deltaHours, emit);

  // Recompute networks & room temps periodically (every 15 ticks or on day change)
  if (world.tickCount % 15 === 0) {
    recomputePowerNetworks(world);
    recomputeRoomsAndTemperature(world);
    checkStarterObjectives(world);
  }

  updateColonists(world, clampedDt, deltaHours, emit);
  updateEnemies(world, clampedDt, emit);
  updateTurretsAndTraps(world, clampedDt, emit);
  updateProjectiles(world, clampedDt, emit);

  // Check defeat condition (all human colonists dead)
  const livingHumans = world.colonists.filter((c) => !c.isGolem && c.alive);
  if (livingHumans.length === 0 && world.colonists.some((c) => !c.isGolem)) {
    world.endgameState = 'defeat';
  }
}

function updateWeatherAndTemp(world: WorldState, deltaHours: number, emit?: (ev: AudioEvent) => void): void {
  world.weatherTimerHours -= deltaHours;
  if (world.weatherTimerHours <= 0) {
    const rng = new SeededRng(world.seed + world.day * 19 + Math.floor(world.hour) * 7);
    world.weatherTimerHours = rng.range(10, 22);
    const r = rng.next();
    let nextWeather: WeatherType = 'Clear';
    if (world.season === 'Winter') {
      nextWeather = r < 0.42 ? 'Snowstorm' : r < 0.68 ? 'ColdSnap' : r < 0.8 ? 'AetherStorm' : 'Clear';
    } else if (world.season === 'Autumn') {
      nextWeather = r < 0.35 ? 'Rain' : r < 0.5 ? 'ColdSnap' : r < 0.62 ? 'AetherStorm' : 'Clear';
    } else if (world.season === 'Spring') {
      nextWeather = r < 0.3 ? 'Rain' : r < 0.4 ? 'AetherStorm' : 'Clear';
    } else {
      nextWeather = r < 0.16 ? 'AetherStorm' : r < 0.28 ? 'Rain' : 'Clear';
    }
    if (nextWeather !== world.weather) {
      world.weather = nextWeather;
      if (nextWeather === 'AetherStorm' || nextWeather === 'ColdSnap' || nextWeather === 'Snowstorm') {
        pushLetter(
          world,
          {
            kind: 'info',
            titleKey: `letter.weather_${nextWeather}.title`,
            bodyKey: `letter.weather_${nextWeather}.body`,
          },
          emit
        );
      }
    }
  }

  const seasonBase: Record<Season, number> = {
    Spring: 14,
    Summer: 23,
    Autumn: 10,
    Winter: -6,
  };
  const diurnal = Math.sin(((world.hour - 8) / 24) * Math.PI * 2) * 5;
  const weatherMod =
    world.weather === 'ColdSnap'
      ? -10
      : world.weather === 'Snowstorm'
      ? -8
      : world.weather === 'Rain'
      ? -3
      : world.weather === 'AetherStorm'
      ? -2
      : 0;
  world.outdoorTempC = Math.round((seasonBase[world.season] + diurnal + weatherMod) * 10) / 10;
}

function updateBoilerFuelAndPower(world: WorldState, deltaHours: number): void {
  let changed = false;
  for (const s of Object.values(world.structures)) {
    if (s.hitFlash > 0) s.hitFlash = Math.max(0, s.hitFlash - 0.08);
    if (!s.built || s.maxFuel <= 0) continue;
    const burnRate = s.type === 'campfire' ? 2.4 : s.type === 'royal_boiler' ? 2.6 : 2.2;
    const prevEmpty = s.fuel <= 0.1;
    s.fuel = Math.max(0, s.fuel - burnRate * deltaHours);
    if (!prevEmpty && s.fuel <= 0.1) {
      changed = true;
    }
  }
  if (changed) {
    recomputePowerNetworks(world);
    recomputeRoomsAndTemperature(world);
  }
}

function updateCrops(world: WorldState, deltaHours: number): void {
  if (world.outdoorTempC < 1) return; // Frozen crops pause growth
  const lightBoost = world.hour >= 6 && world.hour <= 19 ? 1 : 0.25;
  const growthDelta = deltaHours * 0.045 * lightBoost;
  for (let i = 0; i < world.tiles.length; i++) {
    const t = world.tiles[i];
    if (t.prop === 'crop_wheat' || t.prop === 'crop_herbs' || t.prop === 'berry_bush') {
      if (t.propGrowth < 1) {
        const fert = t.terrain === 'fertile' ? 1.45 : 1.0;
        t.propGrowth = Math.min(1, t.propGrowth + growthDelta * fert);
      }
    }
  }
}

function updateMerchantAirship(
  world: WorldState,
  deltaHours: number,
  dt: number,
  emit?: (ev: AudioEvent) => void
): void {
  if (world.merchant.active) {
    world.merchant.hoursRemaining -= deltaHours;
    const cx = Math.floor(world.width / 2);
    const targetX = world.merchant.hoursRemaining < 1.5 ? world.width + 6 : cx;
    world.merchant.x += (targetX - world.merchant.x) * Math.min(1, dt * 0.65);
    if (world.merchant.hoursRemaining <= 0) {
      world.merchant.active = false;
      world.merchantCooldownHours = 36;
    }
  } else {
    world.merchantCooldownHours -= deltaHours;
    if (world.merchantCooldownHours <= 0) {
      const friendlyFaction: FactionId =
        !world.factions.iron_cog.hostile
          ? 'iron_cog'
          : !world.factions.pale_rune.hostile
          ? 'pale_rune'
          : 'iron_cog';
      spawnMerchantAirship(world, friendlyFaction, emit);
    }
  }
}

function updateExpedition(world: WorldState, deltaHours: number, emit?: (ev: AudioEvent) => void): void {
  const exp = world.activeExpedition;
  if (!exp) return;

  if (exp.phase === 'traveling') {
    exp.progress = Math.min(1, exp.progress + deltaHours / exp.durationHours);
    if (exp.progress >= 1) {
      exp.phase = 'event';
      pushLetter(
        world,
        {
          kind: 'opportunity',
          titleKey: 'letter.expedition_arrived.title',
          bodyKey: 'letter.expedition_arrived.body',
          actionType: 'open_map',
        },
        emit
      );
    }
  } else if (exp.phase === 'returning') {
    exp.progress = Math.min(1, exp.progress + deltaHours / Math.max(4, exp.durationHours * 0.75));
    if (exp.progress >= 1) {
      const cx = Math.floor(world.width / 2);
      const cy = Math.floor(world.height / 2);
      for (const cid of exp.colonistIds) {
        const c = world.colonists.find((col) => col.id === cid);
        if (c) {
          c.onExpedition = false;
          const spot = findNearestWalkable(world, cx, cy + 2, 5) ?? { x: cx, y: cy + 2 };
          c.x = spot.x;
          c.y = spot.y;
          c.hunger = Math.max(c.hunger, 65);
          c.rest = Math.max(c.rest, 65);
        }
      }
      world.chronicle.expeditionsCompleted += 1;
      pushLetter(
        world,
        {
          kind: 'info',
          titleKey: 'letter.expedition_returned.title',
          bodyKey: 'letter.expedition_returned.body',
          params: { loot: exp.resolvedOutcome ?? '' },
          jumpTo: { x: cx, y: cy },
        },
        emit
      );
      world.activeExpedition = null;
    }
  }
}

function updateStoryteller(
  world: WorldState,
  deltaHours: number,
  isNewDay: boolean,
  emit?: (ev: AudioEvent) => void
): void {
  world.nextRaidHours -= deltaHours;
  world.storytellerCooldownHours -= deltaHours;

  const rng = new SeededRng(world.seed + world.day * 97 + world.tickCount);

  if (world.nextRaidHours <= 0 && world.enemies.filter((e) => e.alive).length === 0) {
    const sourcePool: Array<FactionId | 'wild'> = ['wild'];
    if (world.factions.sky_corsair.hostile) sourcePool.push('sky_corsair');
    if (world.factions.pale_rune.hostile) sourcePool.push('pale_rune');
    if (world.factions.iron_cog.hostile) sourcePool.push('iron_cog');

    spawnRaidWave(world, rng.pick(sourcePool), 1.0, emit);
    world.nextRaidHours =
      world.storyteller === 'rowan'
        ? rng.range(52, 74)
        : world.storyteller === 'vex'
        ? rng.range(16, 56)
        : rng.range(32, 48);
  }

  if (world.storytellerCooldownHours <= 0) {
    world.storytellerCooldownHours =
      world.storyteller === 'rowan'
        ? rng.range(24, 38)
        : world.storyteller === 'vex'
        ? rng.range(10, 26)
        : rng.range(18, 30);

    const roll = rng.next();
    const humanCount = world.colonists.filter((c) => !c.isGolem && c.alive).length;
    if (roll < 0.34 && humanCount < 8) {
      pushLetter(
        world,
        {
          kind: 'opportunity',
          titleKey: 'letter.wanderer.title',
          bodyKey: 'letter.wanderer.body',
          actionType: 'accept_wanderer',
        },
        emit
      );
    } else if (roll < 0.65) {
      // Windfall salvage crate / aether meteor
      const bonusAether = rng.int(6, 14);
      const bonusSilver = rng.int(35, 75);
      world.resources.aether += bonusAether;
      world.resources.silver += bonusSilver;
      pushLetter(
        world,
        {
          kind: 'info',
          titleKey: 'letter.aether_fall.title',
          bodyKey: 'letter.aether_fall.body',
          params: { aether: bonusAether, silver: bonusSilver },
        },
        emit
      );
    } else if (roll < 0.84) {
      // Faction envoy goodwill
      world.factions.iron_cog.relation = Math.min(100, world.factions.iron_cog.relation + 5);
      pushLetter(
        world,
        {
          kind: 'info',
          titleKey: 'letter.envoy.title',
          bodyKey: 'letter.envoy.body',
        },
        emit
      );
    } else if (world.storyteller === 'vex') {
      // Vex chaotic surprise: bonus supplies + wild wolves
      world.resources.coal += 15;
      spawnRaidWave(world, 'wild', 0.85, emit);
    }
  }

  if (isNewDay && world.day > 1) {
    // Track best combatant/worker as hero
    const living = world.colonists.filter((c) => c.alive);
    if (living.length > 0) {
      world.chronicle.heroColonist = living[0].name;
    }
  }
}

function updateEndgameSiege(world: WorldState, deltaHours: number, emit?: (ev: AudioEvent) => void): void {
  if (world.endgameState !== 'skyship_charging' && world.endgameState !== 'beacon_charging') return;

  const targetType: StructureType = world.endgameState === 'skyship_charging' ? 'skyship_drydock' : 'citadel_beacon';
  const struct = Object.values(world.structures).find((s) => s.type === targetType && s.built);
  if (!struct) {
    world.endgameState = 'none';
    return;
  }

  if (struct.powered) {
    const prevStep = Math.floor(world.endgameCountdownHours / 24);
    world.endgameCountdownHours = Math.max(0, world.endgameCountdownHours - deltaHours);
    const nextStep = Math.floor(world.endgameCountdownHours / 24);
    if (nextStep < prevStep && world.endgameCountdownHours > 1) {
      spawnRaidWave(world, world.endgameState === 'skyship_charging' ? 'sky_corsair' : 'pale_rune', 1.35, emit);
    }

    if (world.endgameCountdownHours <= 0) {
      world.endgameState = world.endgameState === 'skyship_charging' ? 'victory_skyship' : 'victory_beacon';
      emit?.({ type: 'victory' });
    }
  }
}

function checkStarterObjectives(world: WorldState): void {
  const structures = Object.values(world.structures);
  const builtPipes = structures.filter((s) => s.type === 'copper_pipe' && s.built && s.powered).length;
  if (builtPipes >= 3) world.objectives.pipeConnected = true;

  const hasRoom = Object.keys(world.rooms).length > 0;
  const hasBed = structures.some((s) => s.type === 'bed' && s.built);
  if (hasRoom && hasBed) world.objectives.roomAndBedBuilt = true;
}

// =========================================================================
// COLONIST NEEDS, MOOD, MENTAL BREAKS & AUTONOMOUS AI
// =========================================================================

function updateColonists(
  world: WorldState,
  dt: number,
  deltaHours: number,
  emit?: (ev: AudioEvent) => void
): void {
  const livingEnemies = world.enemies.filter((e) => e.alive);

  for (const c of world.colonists) {
    if (!c.alive || c.onExpedition) continue;

    if (c.hitFlash > 0) c.hitFlash = Math.max(0, c.hitFlash - dt * 4);
    if (c.swingTimer > 0) c.swingTimer = Math.max(0, c.swingTimer - dt * 3);
    if (c.attackCooldown > 0) c.attackCooldown = Math.max(0, c.attackCooldown - dt);

    // Auto-equip better weapon/armor from colony stock
    if (!c.isGolem && world.tickCount % 30 === 0) {
      autoEquipUpgrades(world, c);
    }

    const tx = Math.max(0, Math.min(world.width - 1, Math.round(c.x)));
    const ty = Math.max(0, Math.min(world.height - 1, Math.round(c.y)));
    const curTile = world.tiles[tileIndex(tx, ty, world.width)];

    // Bleeding & health regen
    if (c.bleeding > 0) {
      c.hp -= c.bleeding * deltaHours * 2.2;
      c.bleeding = Math.max(0, c.bleeding - deltaHours * 0.25);
    } else if (c.hp < c.maxHp && (c.isGolem || c.hunger > 30)) {
      c.hp = Math.min(c.maxHp, c.hp + deltaHours * (c.isGolem ? 2.5 : 1.6));
    }

    if (c.hp <= 0) {
      c.alive = false;
      c.hp = 0;
      c.drafted = false;
      world.chronicle.fallenColonists.push(c.name);
      pushLetter(
        world,
        {
          kind: 'critical',
          titleKey: 'letter.colonist_fallen.title',
          bodyKey: 'letter.colonist_fallen.body',
          params: { name: c.name },
          jumpTo: { x: tx, y: ty },
        },
        emit
      );
      continue;
    }

    if (c.isGolem) {
      c.aetherCharge = Math.max(0, c.aetherCharge - deltaHours * 2.2);
      c.hunger = 100;
      c.rest = 100;
      c.warmth = 100;
      c.mood = 100;
    } else {
      const hungerRate = c.traits.includes('Gourmand') ? 4.4 : 3.2;
      c.hunger = Math.max(0, c.hunger - deltaHours * hungerRate);
      const isNight = world.hour < 6 || world.hour >= 21;
      const restRate = c.traits.includes('NightOwl') && isNight ? 2.1 : 3.0;
      if (c.job?.type !== 'sleep') {
        c.rest = Math.max(0, c.rest - deltaHours * restRate);
      }

      const armorWarmth = ARMORS[c.armorId]?.warmthBonus ?? 0;
      const effectiveTemp = curTile.tempC + armorWarmth;
      if (effectiveTemp < 8) {
        c.warmth = Math.max(0, c.warmth - deltaHours * (10 - effectiveTemp) * 1.1);
      } else {
        c.warmth = Math.min(100, c.warmth + deltaHours * 14);
      }

      if (c.warmth <= 5) {
        c.hp = Math.max(10, c.hp - deltaHours * 3.5);
      }

      // Compute Mood & Thought Modifiers every 10 ticks
      if (world.tickCount % 10 === 0) {
        recomputeColonistMood(world, c, curTile);
      }

      // Handle Mental Break trigger / decay
      if (c.mentalBreak !== 'none') {
        c.mentalBreakTimer -= deltaHours;
        if (c.mentalBreakTimer <= 0 || c.mood >= 42) {
          c.mentalBreak = 'none';
          c.mentalBreakTimer = 0;
          c.job = null;
        }
      } else if (c.mood < 20 && !c.traits.includes('IronWill') && world.tickCount % 25 === 0) {
        const rng = new SeededRng(world.seed + world.tickCount + c.name.length * 17);
        if (rng.next() < 0.25) {
          c.mentalBreak = c.traits.includes('Pyromaniac')
            ? 'tantrum'
            : c.traits.includes('ArcaneSensitive')
            ? 'aether_frenzy'
            : rng.pick(['sad_wander', 'hide_room', 'tantrum']);
          c.mentalBreakTimer = 6.5;
          c.drafted = false;
          c.job = null;
          c.path = [];
          pushLetter(
            world,
            {
              kind: 'critical',
              titleKey: 'letter.mental_break.title',
              bodyKey: 'letter.mental_break.body',
              params: { name: c.name, breakType: c.mentalBreak },
              jumpTo: { x: tx, y: ty },
            },
            emit
          );
        }
      }
    }

    // 1. Mental Break Behavior
    if (c.mentalBreak !== 'none') {
      runMentalBreakBehavior(world, c, dt, emit);
      continue;
    }

    // 2. Drafted Tactical Combat
    if (c.drafted) {
      runDraftedBehavior(world, c, livingEnemies, dt, emit);
      continue;
    }

    // 3. Autonomous AI (Survival -> Priority Jobs)
    runAutonomousBehavior(world, c, livingEnemies, dt, deltaHours, emit);
  }
}

function autoEquipUpgrades(world: WorldState, c: Colonist): void {
  const curW = WEAPONS[c.weaponId];
  for (const [wid, count] of Object.entries(world.weaponStock)) {
    if (!count || count <= 0) continue;
    const cand = WEAPONS[wid];
    if (!cand) continue;
    const roleMatch =
      (c.role === 'Knight' && cand.kind === 'melee') ||
      (c.role === 'Alchemist' && cand.kind === 'arcane') ||
      ((c.role === 'Artificer' || c.role === 'Pioneer') && cand.kind !== 'melee');
    if (roleMatch && (!curW || cand.damage > curW.damage)) {
      world.weaponStock[wid] = count - 1;
      c.weaponId = wid;
      break;
    }
  }

  const curA = ARMORS[c.armorId];
  for (const [aid, count] of Object.entries(world.armorStock)) {
    if (!count || count <= 0) continue;
    const cand = ARMORS[aid];
    if (cand && (!curA || cand.defense > curA.defense)) {
      world.armorStock[aid] = count - 1;
      c.armorId = aid;
      break;
    }
  }
}

function recomputeColonistMood(world: WorldState, c: Colonist, curTile: { roomId: number; tempC: number }): void {
  const thoughts: ThoughtModifier[] = [];
  let targetMood = 62;

  if (c.traits.includes('Optimist')) {
    thoughts.push({ id: 'trait_optimist', value: 10 });
  }
  if (c.traits.includes('Stoic')) {
    thoughts.push({ id: 'trait_stoic', value: 6 });
  }
  if (curTile.tempC >= 14 && curTile.tempC <= 26) {
    thoughts.push({ id: 'warm_hearth', value: 8 });
  } else if (c.warmth < 35) {
    thoughts.push({ id: 'freezing', value: -14 });
  }
  if (c.hunger < 25) {
    thoughts.push({ id: 'hungry', value: -12 });
  } else if (c.hunger > 75 && world.resources.stew > 0) {
    thoughts.push({ id: 'fine_stew', value: 6 });
  }
  if (c.rest < 25) {
    thoughts.push({ id: 'exhausted', value: -10 });
  }
  const hasTable = Object.values(world.structures).some((s) => s.type === 'dining_table' && s.built);
  if (!hasTable) {
    thoughts.push({ id: 'no_table', value: -4 });
  }
  const isDark = (world.hour < 6 || world.hour >= 20) && (curTile.roomId === 0 || !world.rooms[curTile.roomId]?.lit);
  if (isDark && !c.traits.includes('NightOwl')) {
    thoughts.push({ id: 'darkness', value: -5 });
  }
  if (world.weather === 'AetherStorm') {
    thoughts.push({ id: 'aether_storm', value: c.traits.includes('ArcaneSensitive') ? -12 : -7 });
  }
  if (world.chronicle.raidsRepelled > 0) {
    thoughts.push({ id: 'defended_colony', value: 8 });
  }

  for (const t of thoughts) targetMood += t.value;
  targetMood = Math.max(0, Math.min(100, targetMood));
  c.thoughts = thoughts;
  c.mood += (targetMood - c.mood) * 0.25;
}

function runMentalBreakBehavior(
  world: WorldState,
  c: Colonist,
  dt: number,
  emit?: (ev: AudioEvent) => void
): void {
  if (c.path.length === 0) {
    if (c.mentalBreak === 'tantrum') {
      const targets = Object.values(world.structures).filter((s) => s.built && s.type !== 'royal_boiler');
      if (targets.length > 0) {
        const target = targets[Math.floor(world.tickCount) % targets.length];
        if (Math.hypot(c.x - target.x, c.y - target.y) <= 1.6) {
          c.swingTimer = 0.5;
          target.hp = Math.max(10, target.hp - 12 * dt);
          target.hitFlash = 0.6;
          return;
        }
        c.path = findPath(world, c.x, c.y, target.x, target.y, true);
        return;
      }
    }
    const rx = Math.max(2, Math.min(world.width - 3, Math.round(c.x + ((world.tickCount % 7) - 3))));
    const ry = Math.max(2, Math.min(world.height - 3, Math.round(c.y + (((world.tickCount * 3) % 7) - 3))));
    c.path = findPath(world, c.x, c.y, rx, ry, false);
  }
  moveEntityAlongPath(c, dt, 2.0);
  if (c.mentalBreak === 'aether_frenzy' && world.tickCount % 40 === 0) {
    emit?.({ type: 'arcane', x: c.x, y: c.y });
  }
}

function runDraftedBehavior(
  world: WorldState,
  c: Colonist,
  enemies: Enemy[],
  dt: number,
  emit?: (ev: AudioEvent) => void
): void {
  const weapon = WEAPONS[c.weaponId] ?? WEAPONS.iron_wrench;

  if (c.draftTarget) {
    const dist = Math.hypot(c.x - c.draftTarget.x, c.y - c.draftTarget.y);
    if (dist > 0.25) {
      moveEntityAlongPath(c, dt, c.isGolem ? 2.5 : 3.2);
      return;
    }
    c.draftTarget = null;
  }

  let target = enemies.find((e) => e.id === c.attackTargetId && e.alive);
  if (!target && enemies.length > 0) {
    let bestD = Infinity;
    for (const e of enemies) {
      const d = Math.hypot(e.x - c.x, e.y - c.y);
      if (d < bestD && d <= Math.max(weapon.range + 2.5, 9)) {
        bestD = d;
        target = e;
      }
    }
  }

  if (target) {
    const dist = Math.hypot(target.x - c.x, target.y - c.y);
    if (dist <= weapon.range) {
      c.path = [];
      faceToward(c, target.x, target.y);
      if (c.attackCooldown <= 0) {
        fireColonistWeapon(world, c, target, weapon, emit);
      }
    } else if (c.attackTargetId === target.id || weapon.kind === 'melee') {
      if (c.path.length === 0 || world.tickCount % 20 === 0) {
        c.path = findPath(world, c.x, c.y, Math.round(target.x), Math.round(target.y), true);
      }
      moveEntityAlongPath(c, dt, c.isGolem ? 2.5 : 3.1);
    }
  }
}

function fireColonistWeapon(
  world: WorldState,
  c: Colonist,
  target: Enemy,
  weapon: { damage: number; cooldown: number; kind: 'melee' | 'crossbow' | 'musket' | 'arcane' },
  emit?: (ev: AudioEvent) => void
): void {
  c.attackCooldown = weapon.cooldown;
  c.swingTimer = 0.45;
  const skillMult = 1 + c.skills.combat * 0.04;
  const dmg = Math.round(weapon.damage * skillMult);

  if (weapon.kind === 'melee') {
    applyDamageToEnemy(world, target, dmg, emit);
    world.projectiles.push({
      id: `p_${world.tickCount}_${c.id}`,
      kind: 'slash',
      x: target.x,
      y: target.y,
      startX: c.x,
      startY: c.y,
      targetX: target.x,
      targetY: target.y,
      progress: 0,
      speed: 7,
      damage: 0,
      fromEnemy: false,
    });
    emit?.({ type: 'slash', x: c.x, y: c.y });
  } else {
    const projKind = weapon.kind === 'musket' ? 'musket' : weapon.kind === 'arcane' ? 'arcane' : 'bolt';
    world.projectiles.push({
      id: `p_${world.tickCount}_${c.id}`,
      kind: projKind,
      x: c.x,
      y: c.y,
      startX: c.x,
      startY: c.y,
      targetX: target.x,
      targetY: target.y,
      progress: 0,
      speed: projKind === 'musket' ? 16 : 11,
      damage: dmg,
      fromEnemy: false,
      targetId: target.id,
    });
    emit?.({ type: projKind === 'arcane' ? 'arcane' : 'musket', x: c.x, y: c.y });
  }
}

function runAutonomousBehavior(
  world: WorldState,
  c: Colonist,
  enemies: Enemy[],
  dt: number,
  deltaHours: number,
  emit?: (ev: AudioEvent) => void
): void {
  // Self-defense / Guard engagement if enemy is very close
  if (enemies.length > 0 && c.priorities.guard > 0) {
    const weapon = WEAPONS[c.weaponId] ?? WEAPONS.iron_wrench;
    const engageRange = c.priorities.guard === 1 ? 10 : 5.5;
    let nearest: Enemy | null = null;
    let bestD = engageRange;
    for (const e of enemies) {
      const d = Math.hypot(e.x - c.x, e.y - c.y);
      if (d < bestD) {
        bestD = d;
        nearest = e;
      }
    }
    if (nearest) {
      if (bestD <= weapon.range) {
        faceToward(c, nearest.x, nearest.y);
        if (c.attackCooldown <= 0) {
          fireColonistWeapon(world, c, nearest, weapon, emit);
        }
      } else {
        if (c.path.length === 0 || world.tickCount % 18 === 0) {
          c.path = findPath(world, c.x, c.y, Math.round(nearest.x), Math.round(nearest.y), true);
        }
        moveEntityAlongPath(c, dt, c.isGolem ? 2.5 : 3.0);
      }
      return;
    }
  }

  // Pick a new job if idle
  if (!c.job) {
    c.job = pickBestJobForColonist(world, c);
    if (c.job) {
      const needsAdjacent =
        c.job.type === 'chop' ||
        c.job.type === 'mine' ||
        c.job.type === 'construct' ||
        c.job.type === 'deconstruct' ||
        c.job.type === 'fuel' ||
        c.job.type === 'recharge';
      c.path = findPath(world, c.x, c.y, c.job.targetX, c.job.targetY, needsAdjacent);
    }
  }

  const job = c.job;
  if (!job) {
    // Gentle camp idle wander
    if (c.path.length === 0 && world.tickCount % 90 === 0) {
      const cx = Math.floor(world.width / 2);
      const cy = Math.floor(world.height / 2);
      const rx = cx + ((world.tickCount + c.name.length) % 7) - 3;
      const ry = cy + (((world.tickCount * 3) + c.name.length) % 7) - 3;
      if (isTileWalkable(world, rx, ry)) {
        c.path = findPath(world, c.x, c.y, rx, ry, false);
      }
    }
    moveEntityAlongPath(c, dt, 1.8);
    return;
  }

  // Check arrival at job target
  const distToTarget = Math.hypot(c.x - job.targetX, c.y - job.targetY);
  const workRange =
    job.type === 'sleep' || job.type === 'eat' || job.type === 'warm' || job.type === 'farm'
      ? 1.15
      : 1.65;

  if (distToTarget > workRange) {
    if (c.path.length === 0) {
      // Unreachable — drop job cleanly
      c.job = null;
      return;
    }
    moveEntityAlongPath(c, dt, c.isGolem ? 2.4 : 2.85);
    return;
  }

  // Perform the job!
  c.path = [];
  faceToward(c, job.targetX, job.targetY);
  performActiveJob(world, c, job, dt, deltaHours, emit);
}

function pickBestJobForColonist(world: WorldState, c: Colonist): ColonistJob | null {
  // Golem recharge check
  if (c.isGolem) {
    if (c.aetherCharge < 28) {
      const source = Object.values(world.structures).find(
        (s) => (s.type === 'royal_boiler' || s.type === 'aether_condenser') && s.built && s.powered
      );
      if (source) {
        return { type: 'recharge', targetX: source.x, targetY: source.y, targetId: source.id, progress: 0, duration: 3 };
      }
    }
  } else {
    // Survival needs first!
    if (c.hunger < 30 && (world.resources.stew > 0 || world.resources.rations > 0)) {
      const table = Object.values(world.structures).find((s) => s.type === 'dining_table' && s.built);
      const tx = table ? table.x : Math.round(c.x);
      const ty = table ? table.y : Math.round(c.y);
      return { type: 'eat', targetX: tx, targetY: ty, progress: 0, duration: 2.2 };
    }
    if (c.warmth < 32) {
      if (world.resources.tonics > 0) {
        world.resources.tonics -= 1;
        c.warmth = Math.min(100, c.warmth + 55);
      } else {
        const heater = findNearestStructure(world, c, (s) => s.built && s.powered && (STRUCTURE_DEFS[s.type].heatOutput ?? 0) > 0);
        if (heater) {
          return { type: 'warm', targetX: heater.x, targetY: heater.y, targetId: heater.id, progress: 0, duration: 3.5 };
        }
      }
    }
    const isSleepy = c.rest < 26 || (c.rest < 55 && (world.hour >= 22 || world.hour < 5) && !c.traits.includes('NightOwl'));
    if (isSleepy) {
      const bed = findNearestStructure(world, c, (s) => s.type === 'bed' && s.built);
      return {
        type: 'sleep',
        targetX: bed ? bed.x : Math.round(c.x),
        targetY: bed ? bed.y : Math.round(c.y),
        targetId: bed?.id,
        progress: 0,
        duration: 6,
      };
    }
  }

  // Evaluate priority levels 1..4 in RimWorld order
  const workOrder: WorkType[] = [
    'tend',
    'fuel',
    'construct',
    'mine',
    'chop',
    'farm',
    'cook',
    'craft',
    'research',
    'haul',
  ];

  for (let prio = 1 as WorkPriority; prio <= 4; prio = (prio + 1) as WorkPriority) {
    for (const work of workOrder) {
      if (c.priorities[work] !== prio) continue;
      const found = findJobForWorkType(world, c, work);
      if (found) return found;
    }
  }

  return null;
}

function findJobForWorkType(world: WorldState, c: Colonist, work: WorkType): ColonistJob | null {
  if (work === 'tend') {
    const injured = world.colonists.find(
      (other) => other.alive && !other.onExpedition && !other.isGolem && (other.hp < other.maxHp * 0.78 || other.bleeding > 0)
    );
    if (injured) {
      return {
        type: 'tend',
        targetX: Math.round(injured.x),
        targetY: Math.round(injured.y),
        targetId: injured.id,
        progress: 0,
        duration: 2.5,
      };
    }
  }

  if (work === 'fuel') {
    if (world.resources.coal >= 2 || world.resources.timber >= 3) {
      const needFuel = findNearestStructure(world, c, (s) => s.built && s.maxFuel > 0 && s.fuel < s.maxFuel * 0.55);
      if (needFuel) {
        return {
          type: 'fuel',
          targetX: needFuel.x,
          targetY: needFuel.y,
          targetId: needFuel.id,
          progress: 0,
          duration: 1.8,
        };
      }
    }
  }

  if (work === 'construct') {
    const bp = findNearestStructure(world, c, (s) => !s.built || s.hp < s.maxHp * 0.85);
    if (bp) {
      return {
        type: 'construct',
        targetX: bp.x,
        targetY: bp.y,
        targetId: bp.id,
        progress: 0,
        duration: bp.built ? 2.5 : bp.buildWork,
      };
    }
    const deconTile = findNearestTile(world, c, (t) => t.order === 'deconstruct' && !!t.structureId);
    if (deconTile && deconTile.structureId) {
      return {
        type: 'deconstruct',
        targetX: deconTile.x,
        targetY: deconTile.y,
        targetId: deconTile.structureId,
        progress: 0,
        duration: 2.5,
      };
    }
  }

  if (work === 'mine') {
    const mineTile = findNearestTile(
      world,
      c,
      (t) =>
        t.order === 'mine' &&
        (t.prop === 'vein_coal' ||
          t.prop === 'vein_iron' ||
          t.prop === 'vein_aether' ||
          t.prop === 'ruin_pillar' ||
          t.prop === 'ruin_monolith')
    );
    if (mineTile) {
      return { type: 'mine', targetX: mineTile.x, targetY: mineTile.y, progress: 0, duration: 3.4 };
    }
  }

  if (work === 'chop') {
    const chopTile = findNearestTile(
      world,
      c,
      (t) => t.order === 'chop' && (t.prop === 'tree_pine' || t.prop === 'tree_oak')
    );
    if (chopTile) {
      return { type: 'chop', targetX: chopTile.x, targetY: chopTile.y, progress: 0, duration: 2.6 };
    }
  }

  if (work === 'farm') {
    // Harvest ripe crops or ordered bushes first, then sow empty growing zones
    const ripe = findNearestTile(
      world,
      c,
      (t) =>
        (t.order === 'harvest' && (t.prop === 'berry_bush' || t.prop === 'crop_wheat' || t.prop === 'crop_herbs')) ||
        ((t.prop === 'crop_wheat' || t.prop === 'crop_herbs') && t.propGrowth >= 0.99)
    );
    if (ripe) {
      return { type: 'farm', targetX: ripe.x, targetY: ripe.y, progress: 0, duration: 2.0 };
    }
    const sow = findNearestTile(
      world,
      c,
      (t) => (t.zone === 'grow_wheat' || t.zone === 'grow_herbs') && t.prop === 'none' && !t.structureId
    );
    if (sow) {
      return { type: 'farm', targetX: sow.x, targetY: sow.y, progress: 0, duration: 1.8 };
    }
  }

  if (work === 'cook') {
    const kitchen = findNearestStructure(
      world,
      c,
      (s) => (s.type === 'hearth_kitchen' || s.type === 'campfire') && s.built && s.powered
    );
    if (kitchen) {
      const bill = world.craftBills.find((b) => {
        if (b.remaining <= 0) return false;
        const r = CRAFT_RECIPES.find((rec) => rec.id === b.recipeId);
        return r && r.station === 'hearth_kitchen' && hasResources(world.resources, r.cost);
      });
      if (bill) {
        const rec = CRAFT_RECIPES.find((r) => r.id === bill.recipeId)!;
        return {
          type: 'cook',
          targetX: kitchen.x,
          targetY: kitchen.y,
          targetId: bill.id,
          recipeId: rec.id,
          progress: 0,
          duration: rec.work,
        };
      }
    }
  }

  if (work === 'craft') {
    for (const bill of world.craftBills) {
      if (bill.remaining <= 0) continue;
      const rec = CRAFT_RECIPES.find((r) => r.id === bill.recipeId);
      if (!rec || rec.station === 'hearth_kitchen') continue;
      if (!isTechUnlocked(world, rec.techRequired)) continue;
      if (!hasResources(world.resources, rec.cost)) continue;
      const station = findNearestStructure(world, c, (s) => s.type === rec.station && s.built && s.powered);
      if (station) {
        return {
          type: 'craft',
          targetX: station.x,
          targetY: station.y,
          targetId: bill.id,
          recipeId: rec.id,
          progress: 0,
          duration: rec.work,
        };
      }
    }
  }

  if (work === 'research' && world.activeTechId) {
    const desk = findNearestStructure(world, c, (s) => s.type === 'research_desk' && s.built);
    if (desk) {
      return { type: 'research', targetX: desk.x, targetY: desk.y, targetId: desk.id, progress: 0, duration: 4.5 };
    }
  }

  if (work === 'haul') {
    // Hauling automatically salvages ripe wild berries near camp or tends stockpile tidying
    const berry = findNearestTile(world, c, (t) => t.prop === 'berry_bush' && t.propGrowth >= 0.99);
    if (berry && Math.hypot(berry.x - c.x, berry.y - c.y) < 14) {
      return { type: 'haul', targetX: berry.x, targetY: berry.y, progress: 0, duration: 1.8 };
    }
  }

  return null;
}

function performActiveJob(
  world: WorldState,
  c: Colonist,
  job: ColonistJob,
  dt: number,
  deltaHours: number,
  emit?: (ev: AudioEvent) => void
): void {
  const skillBoost = (skill: keyof Colonist['skills']) => 0.8 + c.skills[skill] * 0.08;
  const tile = world.tiles[tileIndex(job.targetX, job.targetY, world.width)];
  const indoorBonus = tile && tile.roomId > 0 ? 1.18 : 1.0;

  if (job.type === 'eat') {
    job.progress += dt;
    if (job.progress >= job.duration) {
      if (world.resources.stew > 0) {
        world.resources.stew -= 1;
        c.hunger = 100;
        c.mood = Math.min(100, c.mood + 8);
      } else if (world.resources.rations > 0) {
        world.resources.rations -= 1;
        c.hunger = Math.min(100, c.hunger + 78);
      }
      c.job = null;
    }
    return;
  }

  if (job.type === 'sleep') {
    const bedBonus = job.targetId ? 1.45 : 0.9;
    c.rest = Math.min(100, c.rest + deltaHours * 22 * bedBonus);
    if (c.rest >= 96) {
      c.job = null;
    }
    return;
  }

  if (job.type === 'warm') {
    c.warmth = Math.min(100, c.warmth + deltaHours * 38);
    job.progress += dt;
    if (c.warmth >= 92 || job.progress >= job.duration) {
      c.job = null;
    }
    return;
  }

  if (job.type === 'recharge') {
    c.aetherCharge = Math.min(100, c.aetherCharge + dt * 28);
    if (c.aetherCharge >= 98) c.job = null;
    return;
  }

  if (job.type === 'tend') {
    const patient = world.colonists.find((col) => col.id === job.targetId && col.alive);
    if (!patient) {
      c.job = null;
      return;
    }
    job.progress += dt * skillBoost('medical');
    if (job.progress >= job.duration) {
      const useElixir = world.resources.elixirs > 0;
      if (useElixir) world.resources.elixirs -= 1;
      patient.hp = Math.min(patient.maxHp, patient.hp + (useElixir ? 55 : 28));
      patient.bleeding = 0;
      c.job = null;
    }
    return;
  }

  if (job.type === 'fuel') {
    const s = job.targetId ? world.structures[job.targetId] : undefined;
    if (!s || s.fuel >= s.maxFuel * 0.9) {
      c.job = null;
      return;
    }
    job.progress += dt;
    if (job.progress >= job.duration) {
      if (world.resources.coal >= 2) {
        world.resources.coal -= 2;
        s.fuel = Math.min(s.maxFuel, s.fuel + 45);
      } else if (world.resources.timber >= 3) {
        world.resources.timber -= 3;
        s.fuel = Math.min(s.maxFuel, s.fuel + 30);
      }
      recomputePowerNetworks(world);
      recomputeRoomsAndTemperature(world);
      emit?.({ type: 'steam', x: s.x, y: s.y });
      c.job = null;
    }
    return;
  }

  if (job.type === 'construct') {
    const s = job.targetId ? world.structures[job.targetId] : undefined;
    if (!s) {
      c.job = null;
      return;
    }
    c.swingTimer = 0.25;
    const rate = dt * skillBoost('construction') * (c.traits.includes('BrassHanded') ? 1.2 : 1.0);
    if (!s.built) {
      s.buildProgress += rate;
      s.hp = Math.min(s.maxHp, Math.round(s.maxHp * (0.25 + 0.75 * Math.min(1, s.buildProgress / s.buildWork))));
      if (s.buildProgress >= s.buildWork) {
        s.built = true;
        s.hp = s.maxHp;
        world.chronicle.structuresBuilt += 1;
        recomputePowerNetworks(world);
        recomputeRoomsAndTemperature(world);
        checkStarterObjectives(world);
        emit?.({ type: 'build', x: s.x, y: s.y });
        c.job = null;
      }
    } else {
      s.hp = Math.min(s.maxHp, s.hp + rate * 24);
      if (s.hp >= s.maxHp) {
        emit?.({ type: 'build', x: s.x, y: s.y });
        c.job = null;
      }
    }
    return;
  }

  if (job.type === 'deconstruct') {
    const s = job.targetId ? world.structures[job.targetId] : undefined;
    if (!s) {
      if (tile) tile.order = 'none';
      c.job = null;
      return;
    }
    c.swingTimer = 0.25;
    job.progress += dt * skillBoost('construction');
    if (job.progress >= job.duration) {
      const def = STRUCTURE_DEFS[s.type];
      for (const [k, v] of Object.entries(def.cost)) {
        if (v) world.resources[k as ResourceKey] += Math.max(1, Math.floor(v * 0.5));
      }
      delete world.structures[s.id];
      if (tile) {
        tile.structureId = null;
        tile.order = 'none';
      }
      recomputePowerNetworks(world);
      recomputeRoomsAndTemperature(world);
      emit?.({ type: 'build', x: job.targetX, y: job.targetY });
      c.job = null;
    }
    return;
  }

  if (job.type === 'chop') {
    if (!tile || (tile.prop !== 'tree_pine' && tile.prop !== 'tree_oak')) {
      c.job = null;
      return;
    }
    c.swingTimer = 0.28;
    job.progress += dt * skillBoost('farming');
    if (world.tickCount % 22 === 0) emit?.({ type: 'chop', x: tile.x, y: tile.y });
    if (job.progress >= job.duration) {
      world.resources.timber += tile.prop === 'tree_oak' ? 16 : 12;
      tile.prop = 'none';
      tile.order = 'none';
      c.job = null;
    }
    return;
  }

  if (job.type === 'mine') {
    if (!tile || tile.prop === 'none') {
      c.job = null;
      return;
    }
    c.swingTimer = 0.28;
    job.progress += dt * skillBoost('mining');
    if (world.tickCount % 22 === 0) emit?.({ type: 'mine', x: tile.x, y: tile.y });
    if (job.progress >= job.duration) {
      if (tile.prop === 'vein_coal') {
        world.resources.coal += 14;
        world.resources.stone += 5;
      } else if (tile.prop === 'vein_iron') {
        world.resources.iron += 14;
        world.resources.stone += 6;
      } else if (tile.prop === 'vein_aether') {
        world.resources.aether += 10;
        world.resources.stone += 4;
      } else if (tile.prop === 'ruin_pillar' || tile.prop === 'ruin_monolith') {
        world.resources.stone += 18;
        world.resources.aether += tile.prop === 'ruin_monolith' ? 12 : 4;
        world.resources.silver += 20;
      }
      tile.prop = 'none';
      tile.order = 'none';
      c.job = null;
    }
    return;
  }

  if (job.type === 'farm' || job.type === 'haul') {
    if (!tile) {
      c.job = null;
      return;
    }
    job.progress += dt * skillBoost('farming');
    if (job.progress >= job.duration) {
      if (tile.prop === 'crop_wheat') {
        world.resources.rations += 6;
        tile.propGrowth = 0;
        tile.order = 'none';
      } else if (tile.prop === 'crop_herbs') {
        world.resources.herbs += 5;
        tile.propGrowth = 0;
        tile.order = 'none';
      } else if (tile.prop === 'berry_bush') {
        world.resources.rations += 5;
        tile.propGrowth = 0;
        tile.order = 'none';
      } else if (tile.prop === 'none' && tile.zone === 'grow_wheat') {
        tile.prop = 'crop_wheat';
        tile.propGrowth = 0.05;
      } else if (tile.prop === 'none' && tile.zone === 'grow_herbs') {
        tile.prop = 'crop_herbs';
        tile.propGrowth = 0.05;
      }
      c.job = null;
    }
    return;
  }

  if (job.type === 'cook' || job.type === 'craft') {
    const bill = world.craftBills.find((b) => b.id === job.targetId);
    const rec = CRAFT_RECIPES.find((r) => r.id === job.recipeId);
    if (!bill || !rec || bill.remaining <= 0 || !hasResources(world.resources, rec.cost)) {
      c.job = null;
      return;
    }
    c.swingTimer = 0.25;
    const skill: keyof Colonist['skills'] =
      rec.station === 'hearth_kitchen' ? 'cooking' : rec.station === 'alchemy_lab' ? 'alchemy' : 'crafting';
    bill.progress += dt * skillBoost(skill) * indoorBonus;
    if (bill.progress >= rec.work) {
      if (spendResources(world.resources, rec.cost)) {
        bill.progress = 0;
        bill.remaining -= 1;
        if (rec.outputResource && rec.outputAmount) {
          world.resources[rec.outputResource] += rec.outputAmount;
        }
        if (rec.outputWeaponId) {
          world.weaponStock[rec.outputWeaponId] = (world.weaponStock[rec.outputWeaponId] ?? 0) + 1;
        }
        if (rec.outputArmorId) {
          world.armorStock[rec.outputArmorId] = (world.armorStock[rec.outputArmorId] ?? 0) + 1;
        }
        if (rec.spawnGolem) {
          const rng = new SeededRng(world.seed + world.tickCount + world.colonists.length);
          const spot = findNearestWalkable(world, job.targetX, job.targetY + 1, 3) ?? { x: job.targetX, y: job.targetY };
          const golemNum = world.chronicle.golemsCrafted + 1;
          const golem = createColonistEntity(
            `golem_${golemNum}_${world.tickCount}`,
            `Automaton Mk-${golemNum}`,
            'Golem',
            spot.x,
            spot.y,
            ['IronWill'],
            rng
          );
          world.colonists.push(golem);
          world.chronicle.golemsCrafted += 1;
        }
        emit?.({ type: 'build', x: job.targetX, y: job.targetY });
      }
      if (bill.remaining <= 0) {
        world.craftBills = world.craftBills.filter((b) => b.id !== bill.id);
      }
      c.job = null;
    }
    return;
  }

  if (job.type === 'research') {
    const techId = world.activeTechId;
    if (!techId) {
      c.job = null;
      return;
    }
    const tech = TECH_TREE.find((t) => t.id === techId);
    if (!tech) {
      c.job = null;
      return;
    }
    const boost = skillBoost('alchemy') * indoorBonus * (c.traits.includes('ArcaneSensitive') ? 1.2 : 1.0);
    world.techProgress[techId] = (world.techProgress[techId] ?? 0) + dt * 3.8 * boost;
    job.progress += dt;

    if (world.techProgress[techId] >= tech.cost) {
      world.unlockedTechs.push(techId);
      world.activeTechId = null;
      pushLetter(
        world,
        {
          kind: 'info',
          titleKey: 'letter.research_done.title',
          bodyKey: 'letter.research_done.body',
          params: { tech: techId },
        },
        emit
      );
      c.job = null;
      return;
    }
    if (job.progress >= job.duration) {
      c.job = null;
    }
  }
}

// =========================================================================
// ENEMY AI (5 DISTINCT POLICIES + ATTACK TELEGRAPHS + KO DISSOLVE)
// =========================================================================

function updateEnemies(world: WorldState, dt: number, emit?: (ev: AudioEvent) => void): void {
  const livingColonists = world.colonists.filter((c) => c.alive && !c.onExpedition);
  let activeAttackers = 0;

  for (let i = world.enemies.length - 1; i >= 0; i--) {
    const e = world.enemies[i];
    if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - dt * 4);

    if (!e.alive) {
      e.koTimer -= dt;
      if (e.koTimer <= 0) {
        world.enemies.splice(i, 1);
      }
      continue;
    }

    if (e.attackCooldown > 0) e.attackCooldown = Math.max(0, e.attackCooldown - dt);

    // Choose target based on policy
    let targetCol: Colonist | null = null;
    let bestDist = Infinity;
    for (const c of livingColonists) {
      let d = Math.hypot(c.x - e.x, c.y - e.y);
      if (e.policy === 'pack_flanker') {
        // Prefer isolated / low-armor targets
        d -= (1 - (ARMORS[c.armorId]?.defense ?? 0)) * 3;
      }
      if (d < bestDist) {
        bestDist = d;
        targetCol = c;
      }
    }

    // Fallback: attack colony structures if no colonists nearby
    const fallbackStruct =
      Object.values(world.structures).find((s) => s.type === 'royal_boiler' && s.built) ??
      Object.values(world.structures).find((s) => s.built);

    const tx = targetCol ? targetCol.x : fallbackStruct ? fallbackStruct.x : world.width / 2;
    const ty = targetCol ? targetCol.y : fallbackStruct ? fallbackStruct.y : world.height / 2;
    const dist = Math.hypot(tx - e.x, ty - e.y);

    // Policy: Ranged kiter backs away slightly if melee gets too close
    if ((e.policy === 'ranged_kiter' || e.policy === 'arcane_caster') && dist < 2.2 && e.windupTimer <= 0) {
      const dx = Math.sign(e.x - tx);
      const dy = Math.sign(e.y - ty);
      const kiteX = Math.round(e.x + dx * 2);
      const kiteY = Math.round(e.y + dy * 2);
      if (isTileWalkable(world, kiteX, kiteY)) {
        e.path = [{ x: kiteX, y: kiteY }];
        moveEntityAlongPath(e, dt, e.speed * 0.9);
        continue;
      }
    }

    // Windup telegraph & attack (token cap of 4 simultaneous attackers)
    if (dist <= e.range) {
      e.path = [];
      faceToward(e, tx, ty);
      if (e.windupTimer > 0) {
        e.windupTimer -= dt;
        if (e.windupTimer <= 0) {
          executeEnemyAttack(world, e, targetCol, fallbackStruct, emit);
        }
      } else if (e.attackCooldown <= 0 && activeAttackers < 4) {
        e.windupTimer = e.windupMax;
        activeAttackers++;
      }
      continue;
    }

    // Approach target via A*
    if (e.path.length === 0 || world.tickCount % 24 === 0) {
      e.path = findPath(world, e.x, e.y, Math.round(tx), Math.round(ty), true);
    }
    const speedMult = e.policy === 'shield_charger' && dist < 6 ? 1.25 : 1.0;
    moveEntityAlongPath(e, dt, e.speed * speedMult);
  }
}

function executeEnemyAttack(
  world: WorldState,
  e: Enemy,
  targetCol: Colonist | null,
  fallbackStruct: Structure | undefined,
  emit?: (ev: AudioEvent) => void
): void {
  e.attackCooldown = e.policy === 'heavy_juggernaut' ? 1.85 : e.policy === 'pack_flanker' ? 1.05 : 1.45;
  if (targetCol && Math.hypot(targetCol.x - e.x, targetCol.y - e.y) <= e.range + 0.8) {
    if (e.range > 2.2) {
      const projKind = e.policy === 'arcane_caster' ? 'arcane' : 'musket';
      world.projectiles.push({
        id: `ep_${world.tickCount}_${e.id}`,
        kind: projKind,
        x: e.x,
        y: e.y,
        startX: e.x,
        startY: e.y,
        targetX: targetCol.x,
        targetY: targetCol.y,
        progress: 0,
        speed: projKind === 'arcane' ? 10 : 14,
        damage: e.damage,
        fromEnemy: true,
        targetId: targetCol.id,
      });
      emit?.({ type: projKind === 'arcane' ? 'arcane' : 'musket', x: e.x, y: e.y });
    } else {
      applyDamageToColonist(world, targetCol, e.damage);
      emit?.({ type: 'slash', x: e.x, y: e.y });
    }
  } else if (fallbackStruct && Math.hypot(fallbackStruct.x - e.x, fallbackStruct.y - e.y) <= e.range + 1) {
    fallbackStruct.hp = Math.max(0, fallbackStruct.hp - e.damage);
    fallbackStruct.hitFlash = 0.7;
    if (fallbackStruct.hp <= 0 && fallbackStruct.type !== 'royal_boiler') {
      const t = world.tiles[tileIndex(fallbackStruct.x, fallbackStruct.y, world.width)];
      if (t) t.structureId = null;
      delete world.structures[fallbackStruct.id];
      recomputePowerNetworks(world);
      recomputeRoomsAndTemperature(world);
    }
  }
}

function getCoverReduction(world: WorldState, x: number, y: number): number {
  let best = 0;
  const rx = Math.round(x);
  const ry = Math.round(y);
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (!inBounds(rx + dx, ry + dy, world.width, world.height)) continue;
      const t = world.tiles[tileIndex(rx + dx, ry + dy, world.width)];
      if (!t.structureId) continue;
      const s = world.structures[t.structureId];
      if (s && s.built) {
        best = Math.max(best, STRUCTURE_DEFS[s.type].coverBonus ?? 0);
      }
    }
  }
  return best;
}

function applyDamageToColonist(world: WorldState, c: Colonist, rawDamage: number): void {
  const armor = ARMORS[c.armorId]?.defense ?? 0;
  const cover = getCoverReduction(world, c.x, c.y);
  const finalDmg = Math.max(2, Math.round(rawDamage * (1 - armor) * (1 - cover * 0.5)));
  c.hp = Math.max(0, c.hp - finalDmg);
  c.hitFlash = 0.8;
  if (!c.isGolem && finalDmg >= 8) {
    c.bleeding = Math.min(4, c.bleeding + 0.6);
  }
}

function applyDamageToEnemy(world: WorldState, e: Enemy, dmg: number, emit?: (ev: AudioEvent) => void): void {
  if (!e.alive) return;
  e.hp -= dmg;
  e.hitFlash = 0.85;
  if (e.hp <= 0) {
    e.hp = 0;
    e.alive = false;
    e.koTimer = 0.45; // Visible KO topple/dissolve transition
    world.chronicle.enemiesDefeated += 1;
    // Loot drop
    world.resources.silver += e.kind === 'ruin_guardian' ? 25 : 10;
    if (e.kind === 'pale_cultist' || e.kind === 'arcane_wolf' || e.kind === 'ruin_guardian') {
      world.resources.aether += 3;
    }
    const stillAlive = world.enemies.some((other) => other.alive);
    if (!stillAlive) {
      world.chronicle.raidsRepelled += 1;
      emit?.({ type: 'trade_chime' });
    }
  }
}

// =========================================================================
// TURRETS, TRAPS & PROJECTILES
// =========================================================================

function updateTurretsAndTraps(world: WorldState, dt: number, emit?: (ev: AudioEvent) => void): void {
  const livingEnemies = world.enemies.filter((e) => e.alive);
  if (livingEnemies.length === 0) return;

  for (const s of Object.values(world.structures)) {
    if (!s.built) continue;

    if (s.type === 'steam_turret' && s.powered) {
      const def = STRUCTURE_DEFS.steam_turret;
      if (s.fireCooldown > 0) {
        s.fireCooldown = Math.max(0, s.fireCooldown - dt);
        continue;
      }
      let target: Enemy | null = null;
      let bestD = def.turretRange ?? 8.5;
      for (const e of livingEnemies) {
        const d = Math.hypot(e.x - s.x, e.y - s.y);
        if (d <= bestD) {
          bestD = d;
          target = e;
        }
      }
      if (target) {
        s.fireCooldown = def.turretCooldown ?? 1.4;
        world.projectiles.push({
          id: `tp_${world.tickCount}_${s.id}`,
          kind: 'turret',
          x: s.x,
          y: s.y,
          startX: s.x,
          startY: s.y,
          targetX: target.x,
          targetY: target.y,
          progress: 0,
          speed: 15,
          damage: def.turretDamage ?? 18,
          fromEnemy: false,
          targetId: target.id,
        });
        emit?.({ type: 'musket', x: s.x, y: s.y });
      }
    }

    if (s.type === 'spike_trap' || (s.type === 'aether_trap' && s.powered)) {
      for (const e of livingEnemies) {
        if (Math.hypot(e.x - s.x, e.y - s.y) < 0.72) {
          applyDamageToEnemy(world, e, s.type === 'aether_trap' ? 42 : 28, emit);
          emit?.({ type: s.type === 'aether_trap' ? 'arcane' : 'slash', x: s.x, y: s.y });
          // Consume trap
          const tile = world.tiles[tileIndex(s.x, s.y, world.width)];
          if (tile) tile.structureId = null;
          delete world.structures[s.id];
          recomputePowerNetworks(world);
          break;
        }
      }
    }
  }
}

function updateProjectiles(world: WorldState, dt: number, emit?: (ev: AudioEvent) => void): void {
  for (let i = world.projectiles.length - 1; i >= 0; i--) {
    const p = world.projectiles[i];
    const dist = Math.max(0.4, Math.hypot(p.targetX - p.startX, p.targetY - p.startY));
    p.progress += (p.speed * dt) / dist;
    p.x = p.startX + (p.targetX - p.startX) * Math.min(1, p.progress);
    p.y = p.startY + (p.targetY - p.startY) * Math.min(1, p.progress);

    if (p.progress >= 1) {
      if (p.damage > 0) {
        if (p.fromEnemy) {
          const col = world.colonists.find((c) => c.id === p.targetId && c.alive);
          if (col) applyDamageToColonist(world, col, p.damage);
        } else {
          const en = world.enemies.find((e) => e.id === p.targetId && e.alive);
          if (en) applyDamageToEnemy(world, en, p.damage, emit);
        }
      }
      world.projectiles.splice(i, 1);
    }
  }
}

// =========================================================================
// MOVEMENT & SPATIAL HELPERS
// =========================================================================

function moveEntityAlongPath(
  entity: { x: number; y: number; path: Array<{ x: number; y: number }>; facing: 'n' | 's' | 'e' | 'w'; animTime: number },
  dt: number,
  speed: number
): void {
  if (entity.path.length === 0) return;
  const next = entity.path[0];
  const dx = next.x - entity.x;
  const dy = next.y - entity.y;
  const dist = Math.hypot(dx, dy);
  const step = speed * dt;

  faceToward(entity, next.x, next.y);
  entity.animTime += step * 3.8; // Sync gait bob directly to distance traveled

  if (dist <= step) {
    entity.x = next.x;
    entity.y = next.y;
    entity.path.shift();
  } else {
    entity.x += (dx / dist) * step;
    entity.y += (dy / dist) * step;
  }
}

function faceToward(entity: { x: number; y: number; facing: 'n' | 's' | 'e' | 'w' }, tx: number, ty: number): void {
  const dx = tx - entity.x;
  const dy = ty - entity.y;
  if (Math.abs(dx) > Math.abs(dy)) {
    entity.facing = dx >= 0 ? 'e' : 'w';
  } else if (Math.abs(dy) > 0.01) {
    entity.facing = dy >= 0 ? 's' : 'n';
  }
}

function findNearestStructure(
  world: WorldState,
  from: { x: number; y: number },
  predicate: (s: Structure) => boolean
): Structure | null {
  let best: Structure | null = null;
  let bestD = Infinity;
  for (const s of Object.values(world.structures)) {
    if (!predicate(s)) continue;
    const d = Math.hypot(s.x - from.x, s.y - from.y);
    if (d < bestD) {
      bestD = d;
      best = s;
    }
  }
  return best;
}

function findNearestTile(
  world: WorldState,
  from: { x: number; y: number },
  predicate: (t: WorldState['tiles'][number]) => boolean
): WorldState['tiles'][number] | null {
  let best: WorldState['tiles'][number] | null = null;
  let bestD = Infinity;
  for (let i = 0; i < world.tiles.length; i++) {
    const t = world.tiles[i];
    if (!predicate(t)) continue;
    const d = Math.hypot(t.x - from.x, t.y - from.y);
    if (d < bestD) {
      bestD = d;
      best = t;
    }
  }
  return best;
}

// =========================================================================
// SAVE / LOAD SERIALIZATION
// =========================================================================

const SAVE_PREFIX = 'aetherstead_save_v1_';

export interface SaveSlotMeta {
  slotId: string;
  colonyName: string;
  day: number;
  season: Season;
  colonistCount: number;
  savedAt: string;
}

export function saveWorldToSlot(world: WorldState, slotId: string): boolean {
  try {
    const payload = JSON.stringify(world);
    localStorage.setItem(SAVE_PREFIX + slotId, payload);
    const meta: SaveSlotMeta = {
      slotId,
      colonyName: world.colonyName,
      day: world.day,
      season: world.season,
      colonistCount: world.colonists.filter((c) => c.alive).length,
      savedAt: new Date().toISOString(),
    };
    localStorage.setItem(SAVE_PREFIX + 'meta_' + slotId, JSON.stringify(meta));
    return true;
  } catch {
    return false;
  }
}

export function loadWorldFromSlot(slotId: string): WorldState | null {
  try {
    const raw = localStorage.getItem(SAVE_PREFIX + slotId);
    if (!raw) return null;
    return parseImportedWorld(raw);
  } catch {
    return null;
  }
}

export function listSaveSlots(): Array<{ slotId: string; meta: SaveSlotMeta | null }> {
  const slots = ['auto', 'slot1', 'slot2', 'slot3'];
  return slots.map((slotId) => {
    try {
      const raw = localStorage.getItem(SAVE_PREFIX + 'meta_' + slotId);
      return { slotId, meta: raw ? (JSON.parse(raw) as SaveSlotMeta) : null };
    } catch {
      return { slotId, meta: null };
    }
  });
}

export function exportWorldJson(world: WorldState): string {
  return JSON.stringify(world, null, 2);
}

export function parseImportedWorld(jsonText: string): WorldState | null {
  try {
    const parsed = JSON.parse(jsonText) as WorldState;
    if (
      !parsed ||
      typeof parsed.width !== 'number' ||
      typeof parsed.height !== 'number' ||
      !Array.isArray(parsed.tiles) ||
      !Array.isArray(parsed.colonists) ||
      !parsed.resources
    ) {
      return null;
    }
    for (const k of ALL_RESOURCE_KEYS) {
      if (typeof parsed.resources[k] !== 'number') parsed.resources[k] = 0;
    }
    recomputePowerNetworks(parsed);
    recomputeRoomsAndTemperature(parsed);
    return parsed;
  } catch {
    return null;
  }
}
