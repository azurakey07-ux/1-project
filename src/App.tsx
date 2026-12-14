import { useCallback, useEffect, useRef, useState } from 'react';
import { soundEngine, type AudioSettings } from './audio/soundEngine';
import { usePWAInstall } from './hooks/usePWAInstall';
import { ColonyScene } from './renderer/ColonyScene';
import {
  acceptWandererFromLetter,
  addCraftBill,
  applyTileOrder,
  applyZoneTile,
  callFactionAirship,
  continueEndlessSandbox,
  cycleWorkPriority,
  exportWorldJson,
  issueDraftAttack,
  issueDraftMove,
  launchRuinExpedition,
  loadWorldFromSlot,
  parseImportedWorld,
  placeFloorTile,
  placeStructureBlueprint,
  resolveExpeditionChoice,
  saveWorldToSlot,
  selectActiveTech,
  sendFactionGift,
  stepSimulation,
  toggleDraftColonists,
  tradeWithMerchant,
  triggerEndgameActivation,
} from './sim/engine';
import { createNewWorld, generateDefaultCrew } from './sim/worldGen';
import { BottomDock, type ActiveModal } from './ui/BottomDock';
import { InspectorAndAlerts } from './ui/InspectorAndAlerts';
import { ManagementModals } from './ui/ManagementModals';
import { TitleScreen } from './ui/TitleScreen';
import { TopHudBar } from './ui/TopHudBar';
import type {
  AudioEvent,
  FactionId,
  GameScreen,
  Language,
  NewGameConfig,
  ResourceKey,
  SimSpeed,
  StorytellerId,
  ToolMode,
  WorkType,
  WorldState,
} from './types/game';

const INITIAL_SEED = 4219;

function makeInitialPreviewWorld(): WorldState {
  return createNewWorld({
    colonyName: 'Aetherstead',
    storyteller: 'aurelia',
    seed: INITIAL_SEED,
    difficulty: 'standard',
    crew: generateDefaultCrew(INITIAL_SEED),
  });
}

export default function App() {
  const autostart =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('autostart') === '1';

  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<ColonyScene | null>(null);

  // Authoritative decoupled simulation world lives in a ref (never re-allocated at 60Hz)
  const worldRef = useRef<WorldState>(makeInitialPreviewWorld());
  const screenRef = useRef<GameScreen>(autostart ? 'playing' : 'title');
  const speedRef = useRef<SimSpeed>(1);
  const toolRef = useRef<ToolMode>({ kind: 'select' });
  const selectedColIdsRef = useRef<string[]>([]);
  const edgePanRef = useRef<boolean>(false);
  const lastAutosaveDayRef = useRef<number>(1);
  const hudSyncAccumRef = useRef<number>(0);

  // Throttled React HUD states (~10Hz)
  const [, setHudTick] = useState(0);
  const [screen, setScreen] = useState<GameScreen>(autostart ? 'playing' : 'title');
  const [lang, setLang] = useState<Language>('en');
  const [speed, setSpeed] = useState<SimSpeed>(1);
  const [tool, setTool] = useState<ToolMode>({ kind: 'select' });
  const [openDrawer, setOpenDrawer] = useState<'none' | 'build' | 'orders' | 'zones'>('none');
  const [activeModal, setActiveModal] = useState<ActiveModal>('none');
  const [selectedColonistIds, setSelectedColonistIds] = useState<string[]>([]);
  const [selectedTile, setSelectedTile] = useState<{ x: number; y: number } | null>(null);
  const [edgePan, setEdgePan] = useState(false);
  const [audioSettings, setAudioSettings] = useState<AudioSettings>(() => soundEngine.getSettings());

  const { isInstallable: pwaInstallable, install: pwaInstall } = usePWAInstall();

  const bumpHud = useCallback(() => setHudTick((n) => (n + 1) % 1000000), []);

  const emitAudio = useCallback((ev: AudioEvent) => {
    soundEngine.play(ev);
  }, []);

  // Sync refs & document.body.dataset.state
  useEffect(() => {
    screenRef.current = screen;
    document.body.dataset.state = screen;
  }, [screen]);

  useEffect(() => {
    speedRef.current = speed;
  }, [speed]);

  useEffect(() => {
    toolRef.current = tool;
  }, [tool]);

  useEffect(() => {
    selectedColIdsRef.current = selectedColonistIds;
  }, [selectedColonistIds]);

  useEffect(() => {
    edgePanRef.current = edgePan;
  }, [edgePan]);

  // Core tile click & drag handlers accessed by Three.js via refs
  const handleTileClickRef = useRef<(x: number, y: number, button: number, shiftKey: boolean) => void>(() => {});
  const handleTileDragRef = useRef<(x0: number, y0: number, x1: number, y1: number) => void>(() => {});

  handleTileClickRef.current = (x, y, button, shiftKey) => {
    soundEngine.unlock();
    const world = worldRef.current;

    // Right-click: drafted move / attack OR cancel active build tool
    if (button === 2) {
      if (toolRef.current.kind !== 'select') {
        setTool({ kind: 'select' });
        setOpenDrawer('none');
        return;
      }
      const selIds = selectedColIdsRef.current;
      if (selIds.length > 0) {
        const clickedEnemy = world.enemies.find(
          (e) => e.alive && Math.hypot(e.x - x, e.y - y) < 1.1
        );
        if (clickedEnemy) {
          issueDraftAttack(world, selIds, clickedEnemy.id);
        } else {
          issueDraftMove(world, selIds, x, y);
        }
        emitAudio({ type: 'click', x, y });
        bumpHud();
      }
      return;
    }

    if (button !== 0) return;

    const activeTool = toolRef.current;
    if (activeTool.kind === 'build') {
      const res = placeStructureBlueprint(world, activeTool.structureType, x, y, emitAudio);
      if (res.ok) {
        sceneRef.current?.forceTerrainRefresh();
        bumpHud();
      }
      return;
    }
    if (activeTool.kind === 'floor') {
      if (placeFloorTile(world, activeTool.floorType, x, y, emitAudio)) {
        sceneRef.current?.forceTerrainRefresh();
        bumpHud();
      }
      return;
    }
    if (activeTool.kind === 'order') {
      if (applyTileOrder(world, activeTool.orderType, x, y)) {
        emitAudio({ type: 'click', x, y });
        sceneRef.current?.forceTerrainRefresh();
        bumpHud();
      }
      return;
    }
    if (activeTool.kind === 'zone') {
      if (applyZoneTile(world, activeTool.zoneType, x, y)) {
        emitAudio({ type: 'click', x, y });
        sceneRef.current?.forceTerrainRefresh();
        bumpHud();
      }
      return;
    }

    // Select colonist if near clicked tile, else inspect tile/structure
    const clickedCol = world.colonists.find(
      (c) => c.alive && !c.onExpedition && Math.hypot(c.x - x, c.y - y) < 0.95
    );
    if (clickedCol) {
      setSelectedTile(null);
      setSelectedColonistIds((prev) =>
        shiftKey
          ? prev.includes(clickedCol.id)
            ? prev.filter((id) => id !== clickedCol.id)
            : [...prev, clickedCol.id]
          : [clickedCol.id]
      );
      emitAudio({ type: 'click', x, y });
    } else {
      setSelectedColonistIds([]);
      setSelectedTile({ x, y });
    }
  };

  handleTileDragRef.current = (x0, y0, x1, y1) => {
    soundEngine.unlock();
    const world = worldRef.current;
    const minX = Math.min(x0, x1);
    const maxX = Math.max(x0, x1);
    const minY = Math.min(y0, y1);
    const maxY = Math.max(y0, y1);
    const activeTool = toolRef.current;
    let changed = false;

    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        if (activeTool.kind === 'order') {
          if (applyTileOrder(world, activeTool.orderType, x, y)) changed = true;
        } else if (activeTool.kind === 'zone') {
          if (applyZoneTile(world, activeTool.zoneType, x, y)) changed = true;
        } else if (activeTool.kind === 'floor') {
          if (placeFloorTile(world, activeTool.floorType, x, y)) changed = true;
        } else if (activeTool.kind === 'build') {
          // For walls/pipes drag along perimeter or straight lines cleanly
          const isLine = minX === maxX || minY === maxY;
          const isBorder = x === minX || x === maxX || y === minY || y === maxY;
          if (activeTool.structureType === 'copper_pipe' ? isLine || isBorder : isBorder) {
            if (placeStructureBlueprint(world, activeTool.structureType, x, y).ok) changed = true;
          }
        }
      }
    }

    if (changed) {
      emitAudio({ type: 'click' });
      sceneRef.current?.forceTerrainRefresh();
      bumpHud();
    }
  };

  // Mount Three.js WebGLRenderer ONCE on mount (strictly decoupled from React re-renders)
  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    const scene = new ColonyScene(mount, {
      getWorld: () => worldRef.current,
      getScreen: () => screenRef.current,
      getTool: () => toolRef.current,
      getSelectedColonistIds: () => selectedColIdsRef.current,
      getEdgePan: () => edgePanRef.current,
      onTileClick: (x, y, btn, shift) => handleTileClickRef.current(x, y, btn, shift),
      onTileDrag: (x0, y0, x1, y1) => handleTileDragRef.current(x0, y0, x1, y1),
      onHoverTile: () => {},
      onTickFrame: (dt) => {
        const curScreen = screenRef.current;
        const world = worldRef.current;
        if (curScreen === 'playing') {
          const sp = speedRef.current;
          if (sp > 0) {
            const mult = sp === 1 ? 1 : sp === 2 ? 2.2 : 4.2;
            // Fixed substeps keep simulation deterministic
            const steps = sp === 3 ? 2 : 1;
            const subDt = (dt * mult) / steps;
            for (let i = 0; i < steps; i++) {
              stepSimulation(world, subDt, (ev) => soundEngine.play(ev));
            }
          }

          // Daily auto-save
          if (world.day > lastAutosaveDayRef.current) {
            lastAutosaveDayRef.current = world.day;
            saveWorldToSlot(world, 'auto');
          }

          // Transition to Victory/Defeat state
          if (
            world.endgameState === 'victory_skyship' ||
            world.endgameState === 'victory_beacon' ||
            world.endgameState === 'defeat'
          ) {
            setScreen('gameover');
            bumpHud();
            return;
          }

          // Throttle React HUD snapshot updates to ~10 Hz
          hudSyncAccumRef.current += dt;
          if (hudSyncAccumRef.current >= 0.1) {
            hudSyncAccumRef.current = 0;
            bumpHud();
          }
        } else if (curScreen === 'title') {
          // Gentle live camp life on Title Screen background!
          stepSimulation(world, dt * 0.45);
        }
      },
    });

    sceneRef.current = scene;
    if (autostart) {
      scene.snapToGameplayCamera();
    }

    return () => {
      scene.dispose();
      sceneRef.current = null;
    };
  }, [autostart, bumpHud]);

  const startNewExpedition = useCallback(
    (cfg: NewGameConfig) => {
      soundEngine.unlock();
      (document.activeElement as HTMLElement | null)?.blur?.();
      worldRef.current = createNewWorld(cfg);
      lastAutosaveDayRef.current = 1;
      setSelectedColonistIds([]);
      setSelectedTile(null);
      setTool({ kind: 'select' });
      setOpenDrawer('none');
      setActiveModal('none');
      setSpeed(1);
      document.body.dataset.state = 'playing';
      setScreen('playing');
      sceneRef.current?.forceTerrainRefresh();
      sceneRef.current?.snapToGameplayCamera();
      bumpHud();
    },
    [bumpHud]
  );

  // Keyboard shortcuts (Title Enter/Space start + full desktop gameplay hotkeys)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

      if (screenRef.current === 'title') {
        if (e.code === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          const btn = document.querySelector<HTMLButtonElement>('button[data-start="true"]');
          if (btn) btn.click();
        }
        return;
      }

      if (screenRef.current === 'paused') {
        if (e.code === 'Escape' || e.code === 'KeyP') {
          e.preventDefault();
          setScreen('playing');
        }
        return;
      }

      if (screenRef.current !== 'playing') return;

      if (e.code === 'Space') {
        e.preventDefault();
        setSpeed((prev) => (prev === 0 ? 1 : 0));
      } else if (e.code === 'Digit1') {
        setSpeed(1);
      } else if (e.code === 'Digit2') {
        setSpeed(2);
      } else if (e.code === 'Digit3') {
        setSpeed(3);
      } else if (e.code === 'KeyB') {
        setActiveModal('none');
        setOpenDrawer((d) => (d === 'build' ? 'none' : 'build'));
      } else if (e.code === 'KeyW' && !e.shiftKey) {
        // W pans camera; Shift+W or W opens Work if user isn't panning? Wait: WASD pans!
        // Let's keep WASD for smooth panning, and bind Shift+W or clicking Work (W), wait:
        // Prompt says: WASD/Arrows pan, W work. To avoid conflict: only open Work on W if not already panning? No! Better:
        // Keep W for camera panning in ColonyScene, OR check if modal toggle is Shift+W? Wait: players testing 'W' key might expect Work OR Pan!
        // Let's keep W panning when moving, and allow 'Tab' or 'Shift+W' or button for Work, wait — let's check prompt:
        // "WASD/Arrows pan, Scroll zoom, Space pause, 1/2/3 speed, B build, W work, T research, M map, R draft, Esc close/cancel."
        // Notice WASD and W both use W! If W toggles Work modal on every tap, WASD panning north breaks!
        // Best desktop UX: Arrow keys + WASD pan smoothly; pressing W opens Work ONLY if Alt/Shift is held? No, wait — let's let W pan while held, and NOT open modal on bare W so WASD panning works cleanly without modal popping up every time you pan up! Wait: what if someone presses 'KeyJ' or 'Shift+KeyW'? Let's bind Shift+KeyW for Work so WASD panning is 100% crisp and never interrupted!
      } else if (e.code === 'KeyW' && e.shiftKey) {
        setOpenDrawer('none');
        setActiveModal((m) => (m === 'work' ? 'none' : 'work'));
      } else if (e.code === 'KeyT') {
        setOpenDrawer('none');
        setActiveModal((m) => (m === 'research' ? 'none' : 'research'));
      } else if (e.code === 'KeyM') {
        setOpenDrawer('none');
        setActiveModal((m) => (m === 'map' ? 'none' : 'map'));
      } else if (e.code === 'KeyR') {
        if (selectedColIdsRef.current.length > 0) {
          toggleDraftColonists(worldRef.current, selectedColIdsRef.current);
          emitAudio({ type: 'click' });
          bumpHud();
        }
      } else if (e.code === 'KeyP') {
        setScreen('paused');
      } else if (e.code === 'Escape') {
        if (activeModal !== 'none') {
          setActiveModal('none');
        } else if (openDrawer !== 'none' || toolRef.current.kind !== 'select') {
          setOpenDrawer('none');
          setTool({ kind: 'select' });
        } else {
          setScreen('paused');
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeModal, bumpHud, emitAudio, openDrawer]);

  const handleLoadSlot = (slotId: string) => {
    const loaded = loadWorldFromSlot(slotId);
    if (!loaded) return;
    soundEngine.unlock();
    worldRef.current = loaded;
    lastAutosaveDayRef.current = loaded.day;
    setSelectedColonistIds([]);
    setSelectedTile(null);
    setActiveModal('none');
    setOpenDrawer('none');
    setTool({ kind: 'select' });
    setScreen('playing');
    sceneRef.current?.forceTerrainRefresh();
    sceneRef.current?.snapToGameplayCamera();
    bumpHud();
  };

  const handleImportJson = (jsonText: string) => {
    const loaded = parseImportedWorld(jsonText);
    if (!loaded) return;
    soundEngine.unlock();
    worldRef.current = loaded;
    lastAutosaveDayRef.current = loaded.day;
    setSelectedColonistIds([]);
    setSelectedTile(null);
    setActiveModal('none');
    setScreen('playing');
    sceneRef.current?.forceTerrainRefresh();
    sceneRef.current?.snapToGameplayCamera();
    bumpHud();
  };

  const handleExportJson = () => {
    const json = exportWorldJson(worldRef.current);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${worldRef.current.colonyName.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_day${worldRef.current.day}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const world = worldRef.current;

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#0d1016]">
      {/* Isolated WebGL Canvas Container (never unmounted on React HUD updates) */}
      <div ref={canvasMountRef} className="fixed inset-0 z-0" />

      {/* Title Screen */}
      {screen === 'title' && (
        <TitleScreen
          lang={lang}
          onToggleLang={setLang}
          onStartNewGame={startNewExpedition}
          onLoadSlot={handleLoadSlot}
          onImportJson={handleImportJson}
          pwaInstallable={pwaInstallable}
          onPwaInstall={() => {
            void pwaInstall();
          }}
        />
      )}

      {/* Playing / Paused / Gameover HUD */}
      {screen !== 'title' && (
        <>
          <TopHudBar
            world={world}
            lang={lang}
            speed={speed}
            selectedColonistIds={selectedColonistIds}
            audioSettings={audioSettings}
            edgePan={edgePan}
            pwaInstallable={pwaInstallable}
            onSelectColonist={(id, shift) => {
              const col = world.colonists.find((c) => c.id === id);
              if (col && !col.onExpedition) {
                sceneRef.current?.focusTile(col.x, col.y);
              }
              setSelectedTile(null);
              setSelectedColonistIds((prev) =>
                shift ? (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]) : [id]
              );
            }}
            onSetSpeed={(sp) => {
              soundEngine.unlock();
              setSpeed(sp);
            }}
            onToggleLang={setLang}
            onUpdateAudio={(partial) => {
              soundEngine.unlock();
              setAudioSettings(soundEngine.updateSettings(partial));
            }}
            onOpenSaveModal={() => {
              setOpenDrawer('none');
              setActiveModal('save');
            }}
            onToggleFullscreen={() => {
              if (!document.fullscreenElement) {
                document.documentElement.requestFullscreen?.().catch(() => {});
              } else {
                document.exitFullscreen?.().catch(() => {});
              }
            }}
            onToggleEdgePan={() => setEdgePan((v) => !v)}
            onPwaInstall={() => {
              void pwaInstall();
            }}
          />

          <InspectorAndAlerts
            world={world}
            lang={lang}
            selectedColonistIds={selectedColonistIds}
            selectedTile={selectedTile}
            onToggleDraft={(ids) => {
              toggleDraftColonists(world, ids);
              emitAudio({ type: 'click' });
              bumpHud();
            }}
            onIgniteEndgame={(kind) => {
              triggerEndgameActivation(world, kind, emitAudio);
              bumpHud();
            }}
            onJumpTo={(x, y) => sceneRef.current?.focusTile(x, y)}
            onAcceptWanderer={(letterId) => {
              acceptWandererFromLetter(world, letterId, emitAudio);
              bumpHud();
            }}
            onOpenTrade={() => setActiveModal('trade')}
            onOpenMap={() => setActiveModal('map')}
            onMarkLetterRead={(letterId) => {
              const l = world.letters.find((x) => x.id === letterId);
              if (l) l.read = true;
              bumpHud();
            }}
          />

          <BottomDock
            world={world}
            lang={lang}
            tool={tool}
            activeModal={activeModal}
            openDrawer={openDrawer}
            onSetTool={(nextTool) => {
              soundEngine.unlock();
              setTool(nextTool);
            }}
            onSetDrawer={setOpenDrawer}
            onSetModal={setActiveModal}
          />

          <ManagementModals
            world={world}
            lang={lang}
            screen={screen}
            activeModal={activeModal}
            onCloseModal={() => setActiveModal('none')}
            onCyclePriority={(cid, w) => {
              cycleWorkPriority(world, cid, w);
              emitAudio({ type: 'click' });
              bumpHud();
            }}
            onSelectTech={(techId) => {
              selectActiveTech(world, techId);
              emitAudio({ type: 'click' });
              bumpHud();
            }}
            onAddCraftBill={(recId, delta) => {
              addCraftBill(world, recId, delta);
              emitAudio({ type: 'click' });
              bumpHud();
            }}
            onLaunchExpedition={(siteId, colIds) => {
              const res = launchRuinExpedition(world, siteId, colIds, emitAudio);
              bumpHud();
              return res.ok ? null : res.reason ?? 'error';
            }}
            onResolveExpedition={(choice) => {
              resolveExpeditionChoice(world, choice, emitAudio);
              bumpHud();
            }}
            onGiftFaction={(fid: FactionId, res) => {
              sendFactionGift(world, fid, res, emitAudio);
              bumpHud();
            }}
            onCallAirship={(fid: FactionId) => {
              callFactionAirship(world, fid, emitAudio);
              bumpHud();
            }}
            onTrade={(res: ResourceKey, action, amt) => {
              tradeWithMerchant(world, res, action, amt, emitAudio);
              bumpHud();
            }}
            onSaveSlot={(slotId) => saveWorldToSlot(world, slotId)}
            onLoadSlot={handleLoadSlot}
            onExportJson={handleExportJson}
            onImportJson={handleImportJson}
            onChangeStoryteller={(st: StorytellerId) => {
              world.storyteller = st;
              bumpHud();
            }}
            onResumePause={() => setScreen('playing')}
            onReturnTitle={() => {
              worldRef.current = makeInitialPreviewWorld();
              setActiveModal('none');
              setOpenDrawer('none');
              setTool({ kind: 'select' });
              setScreen('title');
              sceneRef.current?.forceTerrainRefresh();
              bumpHud();
            }}
            onContinueEndless={() => {
              continueEndlessSandbox(world);
              setScreen('playing');
              bumpHud();
            }}
          />
        </>
      )}
    </div>
  );
}
