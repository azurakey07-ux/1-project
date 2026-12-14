import React, { useState } from 'react';
import {
  Compass,
  Download,
  Flame,
  Maximize2,
  Pause,
  Play,
  FastForward,
  Save,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { t } from '../i18n/translations';
import type { AudioSettings } from '../audio/soundEngine';
import type { Colonist, Language, SimSpeed, WorldState } from '../types/game';

interface TopHudBarProps {
  world: WorldState;
  lang: Language;
  speed: SimSpeed;
  selectedColonistIds: string[];
  audioSettings: AudioSettings;
  edgePan: boolean;
  pwaInstallable: boolean;
  onSelectColonist: (id: string, shiftKey: boolean) => void;
  onSetSpeed: (speed: SimSpeed) => void;
  onToggleLang: (lang: Language) => void;
  onUpdateAudio: (partial: Partial<AudioSettings>) => void;
  onOpenSaveModal: () => void;
  onToggleFullscreen: () => void;
  onToggleEdgePan: () => void;
  onPwaInstall: () => void;
}

const ROLE_ACCENT: Record<Colonist['role'], string> = {
  Artificer: '#d99b43',
  Knight: '#4d82cf',
  Alchemist: '#a66de0',
  Pioneer: '#5da866',
  Golem: '#58e1f0',
};

export const TopHudBar: React.FC<TopHudBarProps> = ({
  world,
  lang,
  speed,
  selectedColonistIds,
  audioSettings,
  edgePan,
  pwaInstallable,
  onSelectColonist,
  onSetSpeed,
  onToggleLang,
  onUpdateAudio,
  onOpenSaveModal,
  onToggleFullscreen,
  onToggleEdgePan,
  onPwaInstall,
}) => {
  const [showAudioPop, setShowAudioPop] = useState(false);

  const living = world.colonists.filter((c) => c.alive);
  const hourInt = Math.floor(world.hour);
  const minInt = Math.floor((world.hour - hourInt) * 60);
  const clockStr = `${String(hourInt).padStart(2, '0')}:${String(minInt).padStart(2, '0')}`;

  return (
    <div className="fixed top-0 left-0 right-0 z-20 pointer-events-none flex flex-col gap-1 p-2">
      {/* Main Slim Top Bar */}
      <div className="brass-panel rounded px-2.5 py-1.5 flex items-center justify-between gap-2 pointer-events-auto">
        {/* Left: Resource & Steam/Aether Strip */}
        <div className="flex items-center gap-3 text-xs overflow-x-auto no-scrollbar">
          <div className="flex items-center gap-2 font-mono-num whitespace-nowrap">
            <span className="text-[#c79a63]" title={t(lang, 'res.timber')}>
              {t(lang, 'res.timber')} <strong className="text-[#efe6d5]">{Math.floor(world.resources.timber)}</strong>
            </span>
            <span className="text-[#8f97a6]" title={t(lang, 'res.stone')}>
              {t(lang, 'res.stone')} <strong className="text-[#efe6d5]">{Math.floor(world.resources.stone)}</strong>
            </span>
            <span className="text-[#a3a8b5]" title={t(lang, 'res.coal')}>
              {t(lang, 'res.coal')} <strong className="text-[#efe6d5]">{Math.floor(world.resources.coal)}</strong>
            </span>
            <span className="text-[#c98f6b]" title={t(lang, 'res.iron')}>
              {t(lang, 'res.iron')} <strong className="text-[#efe6d5]">{Math.floor(world.resources.iron)}</strong>
            </span>
            <span className="text-[#58e1f0]" title={t(lang, 'res.aether')}>
              {t(lang, 'res.aether')} <strong className="text-[#dffbff]">{Math.floor(world.resources.aether)}</strong>
            </span>
            <span className="text-[#a8cf74]" title={t(lang, 'res.rations')}>
              {t(lang, 'res.rations')} <strong className="text-[#efe6d5]">{Math.floor(world.resources.rations + world.resources.stew)}</strong>
            </span>
            <span className="text-[#e5c770]" title={t(lang, 'res.silver')}>
              {t(lang, 'res.silver')} <strong className="text-[#fff4d4]">{Math.floor(world.resources.silver)}</strong>
            </span>
            {world.resources.relics > 0 && (
              <span className="text-[#a882ff]" title={t(lang, 'res.relics')}>
                {t(lang, 'res.relics')} <strong className="text-[#ece0ff]">{world.resources.relics}/3</strong>
              </span>
            )}
          </div>

          <span className="text-[#b9893d]/40" aria-hidden="true">|</span>

          {/* Live Steam & Aether Network Gauges */}
          <div className="flex items-center gap-2.5 font-mono-num whitespace-nowrap text-[11px]">
            <span className="flex items-center gap-1" title={`${t(lang, 'hud.steam')} ${world.power.steamSupply}/${world.power.steamDemand}`}>
              <Flame className={`w-3.5 h-3.5 ${world.power.steamRatio >= 1 ? 'text-[#f0a548]' : 'text-[#eb5b5b]'}`} />
              <span className="text-[#b6ab96]">{t(lang, 'hud.steam')}</span>
              <strong className={world.power.steamRatio >= 1 ? 'text-[#f4e7cb]' : 'text-[#ff7878]'}>
                {world.power.steamSupply}/{world.power.steamDemand}
              </strong>
            </span>
            <span className="flex items-center gap-1" title={`${t(lang, 'hud.aether')} ${world.power.aetherSupply}/${world.power.aetherDemand}`}>
              <Sparkles className={`w-3.5 h-3.5 ${world.power.aetherRatio >= 1 ? 'text-[#58e1f0]' : 'text-[#eb5b5b]'}`} />
              <span className="text-[#b6ab96]">{t(lang, 'hud.aether')}</span>
              <strong className={world.power.aetherRatio >= 1 ? 'text-[#c9fbff]' : 'text-[#ff7878]'}>
                {world.power.aetherSupply}/{world.power.aetherDemand}
              </strong>
            </span>
            <span className="text-[#b6ab96]">
              {t(lang, 'hud.fuel')} <strong className={world.power.boilerFuelPct < 25 ? 'text-[#ff7878]' : 'text-[#e5b869]'}>{world.power.boilerFuelPct}%</strong>
            </span>
          </div>
        </div>

        {/* Right: Calendar / Temp / Speed / Utilities */}
        <div className="flex items-center gap-2 shrink-0">
          {/* Calendar, Weather, Temp */}
          <div className="hidden xl:flex items-center gap-2 text-xs font-mono-num text-[#d8ccb8] whitespace-nowrap px-2 border-r border-[#b9893d]/25">
            <span className="text-[#e5b869] font-semibold">
              {t(lang, 'hud.day')} {world.day}
            </span>
            <span>{clockStr}</span>
            <span aria-hidden="true">·</span>
            <span>{t(lang, `season.${world.season}`)}</span>
            <span aria-hidden="true">·</span>
            <span>{t(lang, `weather.${world.weather}`)}</span>
            <span className={world.outdoorTempC < 2 ? 'text-[#7ad4ff]' : 'text-[#f0c784]'}>
              {Math.round(world.outdoorTempC)}°C
            </span>
          </div>

          {/* Speed Controls */}
          <div className="flex items-center gap-0.5 rounded bg-[#10131a] p-0.5 border border-[#b9893d]/35" role="group" aria-label="Simulation Speed">
            <button
              type="button"
              tabIndex={-1}
              aria-label="Pause (Space)"
              onClick={(e) => {
                e.currentTarget.blur();
                onSetSpeed(0);
              }}
              className={`px-1.5 py-1 rounded text-xs ${speed === 0 ? 'bg-[#b47c2c] text-[#120e07]' : 'text-[#b6ab96] hover:text-white'}`}
            >
              <Pause className="w-3.5 h-3.5" />
            </button>
            {([1, 2, 3] as SimSpeed[]).map((sp) => (
              <button
                key={sp}
                type="button"
                tabIndex={-1}
                aria-label={`Speed ${sp}x`}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onSetSpeed(sp);
                }}
                className={`px-1.5 py-1 rounded text-[11px] font-mono-num font-bold flex items-center ${
                  speed === sp ? 'bg-[#b47c2c] text-[#120e07]' : 'text-[#b6ab96] hover:text-white'
                }`}
              >
                {sp === 1 ? <Play className="w-3 h-3" /> : sp === 2 ? '2x' : <FastForward className="w-3.5 h-3.5" />}
              </button>
            ))}
          </div>

          {/* Language Toggle */}
          <div className="flex items-center rounded bg-[#10131a] p-0.5 border border-[#b9893d]/35">
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleLang('en');
              }}
              className={`px-1.5 py-0.5 text-[11px] font-semibold rounded ${lang === 'en' ? 'bg-[#b47c2c] text-[#120e07]' : 'text-[#b6ab96]'}`}
            >
              EN
            </button>
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleLang('id');
              }}
              className={`px-1.5 py-0.5 text-[11px] font-semibold rounded ${lang === 'id' ? 'bg-[#b47c2c] text-[#120e07]' : 'text-[#b6ab96]'}`}
            >
              ID
            </button>
          </div>

          {/* Utility Icon Buttons */}
          <div className="relative flex items-center gap-1">
            <button
              type="button"
              tabIndex={-1}
              aria-label={t(lang, 'hud.audio')}
              onClick={(e) => {
                e.currentTarget.blur();
                setShowAudioPop((v) => !v);
              }}
              className="brass-btn p-1.5 rounded"
            >
              {audioSettings.muted ? <VolumeX className="w-3.5 h-3.5 text-[#f07171]" /> : <Volume2 className="w-3.5 h-3.5 text-[#e5b869]" />}
            </button>

            <button
              type="button"
              tabIndex={-1}
              aria-label={t(lang, 'hud.edgePan')}
              title={t(lang, 'hud.edgePan')}
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleEdgePan();
              }}
              className={`brass-btn p-1.5 rounded ${edgePan ? 'aether-btn-active' : ''}`}
            >
              <Compass className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              tabIndex={-1}
              aria-label={t(lang, 'hud.save')}
              title={t(lang, 'hud.save')}
              onClick={(e) => {
                e.currentTarget.blur();
                onOpenSaveModal();
              }}
              className="brass-btn p-1.5 rounded"
            >
              <Save className="w-3.5 h-3.5 text-[#e5b869]" />
            </button>

            <button
              type="button"
              tabIndex={-1}
              aria-label={t(lang, 'hud.fullscreen')}
              title={t(lang, 'hud.fullscreen')}
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleFullscreen();
              }}
              className="brass-btn p-1.5 rounded"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>

            {pwaInstallable && (
              <button
                type="button"
                tabIndex={-1}
                aria-label={t(lang, 'hud.installApp')}
                title={t(lang, 'hud.installApp')}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onPwaInstall();
                }}
                className="brass-btn p-1.5 rounded"
              >
                <Download className="w-3.5 h-3.5 text-[#58e1f0]" />
              </button>
            )}

            {showAudioPop && (
              <div className="absolute right-0 top-10 w-56 brass-panel rounded p-3 space-y-2.5 text-xs z-30">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[#f4e7cb]">{t(lang, 'hud.audio')}</span>
                  <button
                    type="button"
                    onClick={() => onUpdateAudio({ muted: !audioSettings.muted })}
                    className="brass-btn px-2 py-0.5 rounded text-[11px]"
                  >
                    {audioSettings.muted ? 'Unmute' : 'Mute'}
                  </button>
                </div>
                <label className="block">
                  <span className="text-[#b6ab96]">Master ({Math.round(audioSettings.master * 100)}%)</span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={audioSettings.master}
                    onChange={(e) => onUpdateAudio({ master: Number(e.target.value) })}
                    className="w-full accent-[#e5b869]"
                  />
                </label>
                <label className="block">
                  <span className="text-[#b6ab96]">SFX ({Math.round(audioSettings.sfx * 100)}%)</span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={audioSettings.sfx}
                    onChange={(e) => onUpdateAudio({ sfx: Number(e.target.value) })}
                    className="w-full accent-[#e5b869]"
                  />
                </label>
                <label className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-[#b6ab96]">Ambient Pad</span>
                  <input
                    type="checkbox"
                    checked={audioSettings.ambientEnabled}
                    onChange={(e) => onUpdateAudio({ ambientEnabled: e.target.checked })}
                    className="accent-[#58e1f0]"
                  />
                </label>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Centered Colonist Portrait Strip + Active Endgame Countdown */}
      <div className="flex items-start justify-center gap-2 pointer-events-none">
        <div className="flex items-center gap-1.5 pointer-events-auto">
          {living.map((col) => {
            const isSel = selectedColonistIds.includes(col.id);
            const firstName = col.name.split(' ')[0];
            return (
              <button
                key={col.id}
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onSelectColonist(col.id, e.shiftKey);
                }}
                className={`px-2 py-1 rounded text-left transition-colors min-w-[82px] ${
                  isSel
                    ? 'bg-[#2a2315] border border-[#e5b869]'
                    : col.drafted
                    ? 'bg-[#122630] border border-[#58e1f0]'
                    : 'bg-[#14171e]/92 border border-[#b9893d]/35 hover:border-[#e5b869]/70'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span
                    className="w-2 h-2 rounded-xs shrink-0"
                    style={{ backgroundColor: ROLE_ACCENT[col.role] }}
                  />
                  <span className="text-[11px] font-semibold text-[#f4e7cb] truncate flex-1">
                    {firstName}
                  </span>
                  {col.drafted && <span className="text-[10px] font-bold text-[#58e1f0]">R</span>}
                  {col.onExpedition && <span className="text-[10px] text-[#e5b869]">M</span>}
                  {col.mentalBreak !== 'none' && <span className="text-[10px] font-bold text-[#ff7373]">!</span>}
                </div>
                {/* Compact HP & Mood bars */}
                <div className="mt-1 space-y-0.5">
                  <div className="h-1 w-full bg-[#0d1016] rounded-xs overflow-hidden">
                    <div
                      className="h-full"
                      style={{
                        width: `${Math.round((col.hp / col.maxHp) * 100)}%`,
                        backgroundColor: col.hp / col.maxHp > 0.5 ? '#5be37d' : '#eb5959',
                      }}
                    />
                  </div>
                  <div className="h-1 w-full bg-[#0d1016] rounded-xs overflow-hidden">
                    <div
                      className="h-full"
                      style={{
                        width: `${Math.round(col.isGolem ? col.aetherCharge : col.mood)}%`,
                        backgroundColor: col.isGolem ? '#58e1f0' : col.mood < 25 ? '#eb5959' : '#e5b869',
                      }}
                    />
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {(world.endgameState === 'skyship_charging' || world.endgameState === 'beacon_charging') && (
          <div className="brass-panel rounded px-3 py-1.5 text-xs pointer-events-auto border-[#58e1f0]">
            <span className="text-[#58e1f0] font-semibold">{t(lang, 'endgame.charging')}: </span>
            <span className="font-mono-num text-[#fff2d6] font-bold">
              {Math.ceil(world.endgameCountdownHours)}{t(lang, 'endgame.hoursLeft')}
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
