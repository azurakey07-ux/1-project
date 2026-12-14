import test from 'node:test';
import assert from 'node:assert/strict';
import { createNewWorld, generateDefaultCrew } from './worldGen';
import { findPath, isTileWalkable, tileIndex } from './pathfinding';
import { recomputePowerNetworks, recomputeRoomsAndTemperature } from './networks';
import {
  addCraftBill,
  cycleWorkPriority,
  launchRuinExpedition,
  placeStructureBlueprint,
  resolveExpeditionChoice,
  selectActiveTech,
  spawnMerchantAirship,
  spawnRaidWave,
  stepSimulation,
  toggleDraftColonists,
  tradeWithMerchant,
} from './engine';

function makeTestWorld(seed = 4242) {
  return createNewWorld({
    colonyName: 'Ironhaven',
    storyteller: 'aurelia',
    seed,
    difficulty: 'standard',
    crew: generateDefaultCrew(seed),
  });
}

test('world generation creates valid walkable camp with Royal Boiler, 4 colonists, river, and ruins', () => {
  const world = makeTestWorld(1001);
  assert.equal(world.colonists.length, 4);
  const boiler = world.structures['s_royal_boiler'];
  assert.ok(boiler, 'Royal Boiler exists on Day 1');
  assert.equal(boiler.built, true);
  assert.equal(boiler.powered, true);
  assert.ok(world.power.steamSupply >= 30, 'Boiler generates live steam pressure');
  assert.ok(world.power.aetherSupply >= 10, 'Boiler generates starter Aether flux');

  for (const col of world.colonists) {
    assert.equal(isTileWalkable(world, col.x, col.y), true, `Colonist ${col.name} spawns on walkable tile`);
  }

  const hasWater = world.tiles.some((t) => t.terrain === 'water_deep' || t.terrain === 'water_shallow');
  const hasRuins = world.tiles.some((t) => t.terrain === 'ruin_stone');
  assert.equal(hasWater, true, 'Map contains a river');
  assert.equal(hasRuins, true, 'Map contains ancient stone ruins');
});

test('A* pathfinding routes around solid walls cleanly', () => {
  const world = makeTestWorld(2002);
  const cx = Math.floor(world.width / 2);
  const cy = Math.floor(world.height / 2) + 5;

  // Build a vertical wall barrier of 3 tiles
  for (let dy = -1; dy <= 1; dy++) {
    const res = placeStructureBlueprint(world, 'wall_timber', cx, cy + dy);
    assert.equal(res.ok, true);
    const tile = world.tiles[tileIndex(cx, cy + dy, world.width)];
    const wall = world.structures[tile.structureId!];
    wall.built = true;
  }

  const path = findPath(world, cx - 2, cy, cx + 2, cy, false);
  assert.ok(path.length >= 4, 'Path found around wall barrier');
  for (const step of path) {
    assert.equal(isTileWalkable(world, step.x, step.y), true, 'Every path step is walkable');
  }
});

test('BFS Steam & Aether conduit grid propagates power and shuts down when boiler fuel depletes', () => {
  const world = makeTestWorld(3003);
  const forge = world.structures['s_forge_1'];
  assert.ok(forge);
  assert.equal(forge.powered, true, 'Starter Steam Forge connected via copper pipes is powered');

  // Empty Royal Boiler fuel
  const boiler = world.structures['s_royal_boiler'];
  boiler.fuel = 0;
  recomputePowerNetworks(world);

  assert.equal(boiler.powered, false, 'Empty boiler turns off');
  assert.equal(forge.powered, false, 'Connected Steam Forge loses power when boiler is out of fuel');
  assert.equal(world.power.steamSupply, 0);
});

test('enclosed room flood-fill detects indoor room and radiator heats interior', () => {
  const world = makeTestWorld(4004);
  world.outdoorTempC = -5; // Freezing winter day
  world.unlockedTechs.push('steam_heating');

  const ox = 16;
  const oy = 16;

  // Build 5x5 enclosed cabin with a door on the south wall
  for (let dy = 0; dy < 5; dy++) {
    for (let dx = 0; dx < 5; dx++) {
      const isEdge = dx === 0 || dx === 4 || dy === 0 || dy === 4;
      const t = world.tiles[tileIndex(ox + dx, oy + dy, world.width)];
      t.terrain = 'grass';
      t.prop = 'none';
      if (isEdge) {
        const isDoor = dx === 2 && dy === 4;
        const placed = placeStructureBlueprint(world, isDoor ? 'gate_door' : 'wall_timber', ox + dx, oy + dy);
        assert.equal(placed.ok, true);
        const s = world.structures[t.structureId!];
        s.built = true;
      }
    }
  }

  // Place a fueled campfire inside the room
  const firePlaced = placeStructureBlueprint(world, 'campfire', ox + 2, oy + 2);
  assert.equal(firePlaced.ok, true);
  const fireTile = world.tiles[tileIndex(ox + 2, oy + 2, world.width)];
  const fireStruct = world.structures[fireTile.structureId!];
  fireStruct.built = true;
  fireStruct.fuel = 50;

  recomputePowerNetworks(world);
  recomputeRoomsAndTemperature(world);

  const interiorTile = world.tiles[tileIndex(ox + 1, oy + 1, world.width)];
  assert.ok(interiorTile.roomId > 0, 'Interior tile is detected as enclosed room');
  assert.ok(interiorTile.tempC > world.outdoorTempC + 6, 'Indoor room is warmer than freezing outdoors');
});

test('colonists run autonomous work, research, crafting, expeditions, trading, and drafted combat without errors', () => {
  const world = makeTestWorld(5005);

  // Adjust work priority & select tech
  cycleWorkPriority(world, world.colonists[0].id, 'construct');
  assert.equal(world.objectives.workAdjusted, true);

  assert.equal(selectActiveTech(world, 'reinforced_masonry'), true);
  assert.equal(world.activeTechId, 'reinforced_masonry');

  // Queue crafting bill
  assert.equal(addCraftBill(world, 'cook_rations', 2), true);

  // Merchant airship trade
  spawnMerchantAirship(world, 'iron_cog');
  const silverBefore = world.resources.silver;
  assert.equal(tradeWithMerchant(world, 'coal', 'buy', 5), true);
  assert.ok(world.resources.silver < silverBefore);

  // Launch & resolve an expedition
  const expRes = launchRuinExpedition(world, 'ruin_sunken_watch', [world.colonists[3].id]);
  assert.equal(expRes.ok, true);
  assert.ok(world.activeExpedition);
  world.activeExpedition.phase = 'event';
  resolveExpeditionChoice(world, 'careful');
  assert.equal(world.activeExpedition.phase, 'returning');
  assert.equal(world.resources.relics, 1, 'Expedition recovered a Citadel Relic');

  // Spawn raid & toggle tactical draft
  spawnRaidWave(world, 'sky_corsair', 1.0);
  assert.ok(world.enemies.length >= 2);
  toggleDraftColonists(world, [world.colonists[1].id]);
  assert.equal(world.colonists[1].drafted, true);

  // Step simulation forward 100 fixed frames cleanly
  for (let i = 0; i < 100; i++) {
    stepSimulation(world, 0.05);
  }
  assert.ok(world.tickCount === 100);
});
