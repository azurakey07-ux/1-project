import React, { useState } from 'react';
import {
  Anvil,
  BookOpen,
  ClipboardList,
  Compass,
  FlaskConical,
  Grid2x2,
  Hammer,
  MousePointer2,
  Pickaxe,
  ScrollText,
  Ship,
  Users,
} from 'lucide-react';
import { t } from '../i18n/translations';
import { FLOOR_COSTS, STRUCTURE_DEFS } from '../sim/catalog';
import { hasResources, isTechUnlocked } from '../sim/engine';
import type {
  FloorType,
  Language,
  OrderType,
  StructureType,
  ToolMode,
  WorldState,
  ZoneType,
} from '../types/game';

export type ActiveModal =
  | 'none'
  | 'work'
  | 'research'
  | 'craft'
  | 'map'
  | 'factions'
  | 'trade'
  | 'save'
  | 'chronicle';

interface BottomDockProps {
  world: WorldState;
  lang: Language;
  tool: ToolMode;
  activeModal: ActiveModal;
  openDrawer: 'none' | 'build' | 'orders' | 'zones';
  onSetTool: (tool: ToolMode) => void;
  onSetDrawer: (d: 'none' | 'build' | 'orders' | 'zones') => void;
  onSetModal: (m: ActiveModal) => void;
}

const BUILD_CATEGORIES = ['power', 'structure', 'living', 'production', 'defense', 'endgame'] as const;

export const BottomDock: React.FC<BottomDockProps> = ({
  world,
  lang,
  tool,
  activeModal,
  openDrawer,
  onSetTool,
  onSetDrawer,
  onSetModal,
}) => {
  const [buildCat, setBuildCat] = useState<(typeof BUILD_CATEGORIES)[number]>('power');

  const structuresInCat = Object.values(STRUCTURE_DEFS).filter(
    (d) => d.buildable && d.category === buildCat
  );

  const ordersList: OrderType[] = ['chop', 'mine', 'harvest', 'deconstruct', 'none'];
  const zonesList: ZoneType[] = ['stockpile', 'grow_wheat', 'grow_herbs', 'none'];

  const toggleDrawer = (d: 'build' | 'orders' | 'zones') => {
    onSetModal('none');
    onSetDrawer(openDrawer === d ? 'none' : d);
  };

  return (
    <div className="fixed bottom-2.5 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center gap-1.5 max-w-[96vw] pointer-events-none">
      {/* Contextual Compact Palette Drawer above bottom bar */}
      {openDrawer === 'build' && (
        <div className="brass-panel rounded p-2.5 w-[min(860px,94vw)] pointer-events-auto">
          <div className="flex items-center gap-1 mb-2 overflow-x-auto">
            {BUILD_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setBuildCat(cat)}
                className={`px-2.5 py-1 rounded text-xs whitespace-nowrap transition-colors ${
                  buildCat === cat
                    ? 'brass-btn-active border border-[#e5b869]'
                    : 'text-[#b6ab96] hover:text-[#efe6d5] bg-[#12161f]'
                }`}
              >
                {t(lang, `cat.${cat}`)}
              </button>
            ))}
          </div>
          <div className="flex items-stretch gap-1.5 overflow-x-auto pb-0.5">
            {structuresInCat.map((def) => {
              const unlocked = isTechUnlocked(world, def.techRequired);
              const affordable = hasResources(world.resources, def.cost);
              const active = tool.kind === 'build' && tool.structureType === def.type;
              const costText = Object.entries(def.cost)
                .map(([k, v]) => `${v} ${t(lang, `res.${k}`)}`)
                .join(' · ');

              return (
                <button
                  key={def.type}
                  type="button"
                  disabled={!unlocked}
                  onClick={() => onSetTool({ kind: 'build', structureType: def.type as StructureType })}
                  className={`px-2.5 py-1.5 rounded text-left min-w-[148px] max-w-[190px] shrink-0 border transition-colors ${
                    active
                      ? 'aether-btn-active border-[#58e1f0]'
                      : !unlocked
                      ? 'bg-[#12141a]/70 border-[#3a3f4a] opacity-55 cursor-not-allowed'
                      : 'bg-[#181c26] border-[#b9893d]/35 hover:border-[#e5b869]'
                  }`}
                >
                  <div className="text-xs font-semibold text-[#f4e7cb] truncate">
                    {t(lang, `struct.${def.type}`)}
                  </div>
                  <div className={`text-[11px] font-mono-num truncate mt-0.5 ${affordable ? 'text-[#b6ab96]' : 'text-[#eb7878]'}`}>
                    {unlocked ? costText : `${t(lang, 'tech.locked')}`}
                  </div>
                </button>
              );
            })}

            {buildCat === 'structure' &&
              (['wood_floor', 'stone_floor'] as const).map((fl) => {
                const cost = FLOOR_COSTS[fl];
                const affordable = hasResources(world.resources, cost);
                const active = tool.kind === 'floor' && tool.floorType === fl;
                const costText = Object.entries(cost)
                  .map(([k, v]) => `${v} ${t(lang, `res.${k}`)}`)
                  .join(' · ');
                return (
                  <button
                    key={fl}
                    type="button"
                    onClick={() => onSetTool({ kind: 'floor', floorType: fl as FloorType })}
                    className={`px-2.5 py-1.5 rounded text-left min-w-[140px] shrink-0 border transition-colors ${
                      active
                        ? 'aether-btn-active border-[#58e1f0]'
                        : 'bg-[#181c26] border-[#b9893d]/35 hover:border-[#e5b869]'
                    }`}
                  >
                    <div className="text-xs font-semibold text-[#f4e7cb]">{t(lang, `floor.${fl}`)}</div>
                    <div className={`text-[11px] font-mono-num mt-0.5 ${affordable ? 'text-[#b6ab96]' : 'text-[#eb7878]'}`}>
                      {costText}
                    </div>
                  </button>
                );
              })}
          </div>
        </div>
      )}

      {openDrawer === 'orders' && (
        <div className="brass-panel rounded p-2 flex items-center gap-1.5 pointer-events-auto">
          {ordersList.map((ord) => {
            const active = tool.kind === 'order' && tool.orderType === ord;
            return (
              <button
                key={ord}
                type="button"
                onClick={() => onSetTool({ kind: 'order', orderType: ord })}
                className={`px-3 py-1.5 rounded text-xs font-medium whitespace-nowrap ${
                  active ? 'aether-btn-active border border-[#58e1f0]' : 'brass-btn'
                }`}
              >
                {t(lang, `order.${ord}`)}
              </button>
            );
          })}
        </div>
      )}

      {openDrawer === 'zones' && (
        <div className="brass-panel rounded p-2 flex items-center gap-1.5 pointer-events-auto">
          {zonesList.map((z) => {
            const active = tool.kind === 'zone' && tool.zoneType === z;
            return (
              <button
                key={z}
                type="button"
                onClick={() => onSetTool({ kind: 'zone', zoneType: z })}
                className={`px-3 py-1.5 rounded text-xs font-medium whitespace-nowrap ${
                  active ? 'aether-btn-active border border-[#58e1f0]' : 'brass-btn'
                }`}
              >
                {t(lang, `zone.${z}`)}
              </button>
            );
          })}
        </div>
      )}

      {/* Compact Main Bottom Action Dock */}
      <nav aria-label="Colony Commands" className="brass-panel rounded px-2 py-1.5 flex items-center gap-1 overflow-x-auto max-w-[96vw] pointer-events-auto">
        <button
          type="button"
          onClick={() => {
            onSetTool({ kind: 'select' });
            onSetDrawer('none');
            onSetModal('none');
          }}
          className={`px-2.5 py-1.5 rounded text-xs font-medium flex items-center gap-1.5 whitespace-nowrap ${
            tool.kind === 'select' && openDrawer === 'none' && activeModal === 'none'
              ? 'brass-btn-active border border-[#e5b869]'
              : 'brass-btn'
          }`}
        >
          <MousePointer2 className="w-3.5 h-3.5" />
          {t(lang, 'nav.select')}
        </button>

        <button
          type="button"
          onClick={() => toggleDrawer('build')}
          className={`px-2.5 py-1.5 rounded text-xs font-medium flex items-center gap-1.5 whitespace-nowrap ${
            openDrawer === 'build' || tool.kind === 'build' || tool.kind === 'floor'
              ? 'brass-btn-active border border-[#e5b869]'
              : 'brass-btn'
          }`}
        >
          <Hammer className="w-3.5 h-3.5 text-[#e5b869]" />
          {t(lang, 'nav.build')}
        </button>

        <button
          type="button"
          onClick={() => toggleDrawer('orders')}
          className={`px-2.5 py-1.5 rounded text-xs font-medium flex items-center gap-1.5 whitespace-nowrap ${
            openDrawer === 'orders' || tool.kind === 'order'
              ? 'brass-btn-active border border-[#e5b869]'
              : 'brass-btn'
          }`}
        >
          <Pickaxe className="w-3.5 h-3.5 text-[#74d66b]" />
          {t(lang, 'nav.orders')}
        </button>

        <button
          type="button"
          onClick={() => toggleDrawer('zones')}
          className={`px-2.5 py-1.5 rounded text-xs font-medium flex items-center gap-1.5 whitespace-nowrap ${
            openDrawer === 'zones' || tool.kind === 'zone'
              ? 'brass-btn-active border border-[#e5b869]'
              : 'brass-btn'
          }`}
        >
          <Grid2x2 className="w-3.5 h-3.5 text-[#e5b869]" />
          {t(lang, 'nav.zones')}
        </button>

        <span className="text-[#b9893d]/35 px-0.5" aria-hidden="true">|</span>

        <button
          type="button"
          onClick={() => {
            onSetDrawer('none');
            onSetModal(activeModal === 'work' ? 'none' : 'work');
          }}
          className={`px-2.5 py-1.5 rounded text-xs font-medium flex items-center gap-1.5 whitespace-nowrap ${
            activeModal === 'work' ? 'brass-btn-active border border-[#e5b869]' : 'brass-btn'
          }`}
        >
          <ClipboardList className="w-3.5 h-3.5" />
          {t(lang, 'nav.work')}
        </button>

        <button
          type="button"
          onClick={() => {
            onSetDrawer('none');
            onSetModal(activeModal === 'research' ? 'none' : 'research');
          }}
          className={`px-2.5 py-1.5 rounded text-xs font-medium flex items-center gap-1.5 whitespace-nowrap ${
            activeModal === 'research' ? 'aether-btn-active border border-[#58e1f0]' : 'brass-btn'
          }`}
        >
          <FlaskConical className="w-3.5 h-3.5 text-[#58e1f0]" />
          {t(lang, 'nav.research')}
        </button>

        <button
          type="button"
          onClick={() => {
            onSetDrawer('none');
            onSetModal(activeModal === 'craft' ? 'none' : 'craft');
          }}
          className={`px-2.5 py-1.5 rounded text-xs font-medium flex items-center gap-1.5 whitespace-nowrap ${
            activeModal === 'craft' ? 'brass-btn-active border border-[#e5b869]' : 'brass-btn'
          }`}
        >
          <Anvil className="w-3.5 h-3.5 text-[#e5b869]" />
          {t(lang, 'nav.craft')}
        </button>

        <button
          type="button"
          onClick={() => {
            onSetDrawer('none');
            onSetModal(activeModal === 'map' ? 'none' : 'map');
          }}
          className={`px-2.5 py-1.5 rounded text-xs font-medium flex items-center gap-1.5 whitespace-nowrap ${
            activeModal === 'map' ? 'brass-btn-active border border-[#e5b869]' : 'brass-btn'
          }`}
        >
          <Compass className="w-3.5 h-3.5 text-[#e5b869]" />
          {t(lang, 'nav.map')}
          {world.activeExpedition?.phase === 'event' && (
            <span className="text-[10px] font-bold text-[#58e1f0]">!</span>
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            onSetDrawer('none');
            onSetModal(activeModal === 'factions' ? 'none' : 'factions');
          }}
          className={`px-2.5 py-1.5 rounded text-xs font-medium flex items-center gap-1.5 whitespace-nowrap ${
            activeModal === 'factions' ? 'brass-btn-active border border-[#e5b869]' : 'brass-btn'
          }`}
        >
          <Users className="w-3.5 h-3.5" />
          {t(lang, 'nav.factions')}
        </button>

        <button
          type="button"
          onClick={() => {
            onSetDrawer('none');
            onSetModal(activeModal === 'chronicle' ? 'none' : 'chronicle');
          }}
          className={`px-2.5 py-1.5 rounded text-xs font-medium flex items-center gap-1.5 whitespace-nowrap ${
            activeModal === 'chronicle' ? 'brass-btn-active border border-[#e5b869]' : 'brass-btn'
          }`}
        >
          <BookOpen className="w-3.5 h-3.5" />
          {t(lang, 'nav.chronicle')}
        </button>

        {world.merchant.active && (
          <button
            type="button"
            onClick={() => {
              onSetDrawer('none');
              onSetModal('trade');
            }}
            className="brass-btn-primary px-2.5 py-1.5 rounded text-xs flex items-center gap-1.5 whitespace-nowrap"
          >
            <Ship className="w-3.5 h-3.5" />
            {t(lang, 'nav.trade')}
          </button>
        )}
      </nav>
    </div>
  );
};

export { ScrollText };
