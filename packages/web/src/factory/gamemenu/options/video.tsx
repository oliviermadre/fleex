/** Options › Video: how the window stands on the screen, and how the floor is painted. */
import { useActiveTheme } from '../../../hooks/useActiveTheme';
import { cn } from '../../../lib/cn';
import { useSettingsStore } from '../../../stores/settingsStore';
import { SkinPreview } from '../../FactorySkinPicker';
import { DEFAULT_SKIN, decorOn, SKINS, skinInfo } from '../../skins';
import { useDisplayMode } from '../displayMode';
import type { ChoiceSetting, CustomSetting, OptionsSection } from '../types';

const displayMode: ChoiceSetting = {
  kind: 'choice', id: 'display-mode', label: 'Display mode',
  use() {
    const { mode, set, by } = useDisplayMode();
    return {
      value: mode,
      options: [{ value: 'windowed', label: 'Windowed' }, { value: 'fullscreen', label: 'Fullscreen' }],
      set: (v) => set(v === 'fullscreen' ? 'fullscreen' : 'windowed'),
      disabled: by === null,
      note: by === 'desktop' ? 'Fullscreen: Fleex alone on the screen, without its title bar. Until the app is quit.'
        : by === 'browser' ? 'Fullscreen: the browser\'s own, left with Esc. The desktop app has a real one.'
        : 'Quit and reopen the desktop app to choose here.',
    };
  },
};

/** The skins as cards, each with a floor painted in it: the one in use is lit, a click takes another. */
function SkinCards() {
  const chosen = useSettingsStore((s) => s.settings.factorySkin) ?? DEFAULT_SKIN, saveSettings = useSettingsStore((s) => s.saveSettings), theme = useActiveTheme();
  const active = skinInfo(chosen);
  return (
    <div className="grid grid-cols-3 gap-2.5" role="radiogroup" aria-label="Skin">
      {SKINS.map((s) => {
        const on = s.id === active.id;
        return (
          <button key={s.id} type="button" role="radio" aria-checked={on} onClick={() => void saveSettings({ factorySkin: s.id })}
            className={cn('fx-key flex flex-col gap-1.5 rounded-lg border p-1.5 text-left',
              on ? 'fx-lit border-[var(--theme-accent)] bg-[color-mix(in_srgb,var(--theme-accent)_14%,var(--theme-bg-surface))]' : 'border-[var(--theme-border-input)] bg-[var(--theme-bg-overlay)]')}>
            <SkinPreview skin={s} theme={theme.id} />
            <span className="flex flex-col px-1 pb-0.5">
              <span className="text-xs font-semibold text-[var(--theme-text-primary)]">{s.name}</span>
              <span className="truncate text-[11px] text-[var(--theme-text-muted)]" title={s.blurb}>{s.blurb}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
const skin: CustomSetting = { kind: 'custom', id: 'skin', label: 'Skin', Render: SkinCards };

const decor: ChoiceSetting = {
  kind: 'choice', id: 'decor', label: 'Decor',
  use() {
    const chosen = useSettingsStore((s) => s.settings.factorySkin) ?? DEFAULT_SKIN, set = useSettingsStore((s) => s.settings.factoryDecor), saveSettings = useSettingsStore((s) => s.saveSettings);
    const info = skinInfo(chosen), on = decorOn(info, set);
    return {
      value: on ? 'on' : 'off',
      options: [{ value: 'on', label: 'On' }, { value: 'off', label: 'Off' }],
      set: (v) => void saveSettings({ factoryDecor: { ...set, [info.id]: v === 'on' } }),
      note: `A hall round what is built, its walls and a few props. Kept for each skin; ${info.decor ? 'on' : 'off'} by default for ${info.name}.`,
    };
  },
};

export const video: OptionsSection = {
  id: 'video', label: 'Video', icon: 'fit',
  groups: [
    { id: 'display', title: 'Display', settings: [displayMode] },
    { id: 'floor', title: 'Floor', settings: [skin, decor] },
  ],
};
