import { useState } from 'react';
import { cn } from '../../lib/cn';
import { FIcon } from '../icons';
import { OPTIONS } from './options';
import type { ChoiceSetting, OptionsSection, Setting } from './types';

/* a key of the console, lit when it is the one in use */
const KEY = 'fx-key rounded-md border font-semibold';
const LIT = 'fx-lit border-[var(--theme-accent)] bg-[color-mix(in_srgb,var(--theme-accent)_16%,var(--theme-bg-surface))] text-[var(--theme-text-primary)]';
const UNLIT = 'border-[var(--theme-border-input)] bg-[var(--theme-bg-overlay)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text-primary)]';
const LIT_EDGE = { '--key-edge': 'color-mix(in srgb, var(--theme-accent) 60%, black)' } as React.CSSProperties;

/** A setting of a few values: its name, then the values side by side, the one in use lit. Changed at once. */
function ChoiceRow({ setting }: { setting: ChoiceSetting }) {
  const s = setting.use();
  return (
    <div className="grid grid-cols-[112px_1fr] items-start gap-x-4">
      <span id={`opt-${setting.id}`} className="pt-[7px] text-right text-xs font-medium text-[var(--theme-text-secondary)]">{setting.label}</span>
      <div className="flex min-w-0 flex-col gap-1.5">
        <div role="radiogroup" aria-labelledby={`opt-${setting.id}`} className={cn('flex flex-wrap gap-2 pb-[3px]', s.disabled && 'opacity-45')}>
          {s.options.map((o) => {
            const on = o.value === s.value;
            return (
              <button key={o.value} type="button" role="radio" aria-checked={on} disabled={s.disabled} onClick={() => { if (!on) s.set(o.value); }}
                style={on ? LIT_EDGE : undefined} className={cn(KEY, 'min-w-[92px] px-3 py-1.5 text-xs disabled:pointer-events-none', on ? LIT : UNLIT)}>
                {o.label}
              </button>
            );
          })}
        </div>
        {s.note && <p className="text-[11px] leading-snug text-[var(--theme-text-muted)]">{s.note}</p>}
      </div>
    </div>
  );
}

function SettingRow({ setting }: { setting: Setting }) {
  if (setting.kind === 'choice') return <ChoiceRow setting={setting} />;
  const { Render } = setting;
  return (
    <div className="grid grid-cols-[112px_1fr] items-start gap-x-4">
      <span className="pt-[7px] text-right text-xs font-medium text-[var(--theme-text-secondary)]">{setting.label}</span>
      <div className="min-w-0"><Render /></div>
    </div>
  );
}

function Section({ section }: { section: OptionsSection }) {
  return (
    <div role="tabpanel" aria-label={section.label} className="flex min-h-[340px] min-w-0 flex-1 flex-col gap-5 rounded-lg border border-[var(--theme-border)] bg-[color-mix(in_srgb,var(--theme-bg-base)_55%,var(--theme-bg-surface))] p-4">
      {section.groups.map((g) => (
        <section key={g.id} aria-label={g.title} className="flex flex-col gap-3">
          <h3 className="font-mono text-[11px] font-bold uppercase tracking-[0.18em] text-[var(--theme-text-primary)]">{g.title}</h3>
          {g.settings.map((s) => <SettingRow key={s.id} setting={s} />)}
        </section>
      ))}
    </div>
  );
}

/**
 * Menu › Options: the sections down the side (`OPTIONS` in `options/index.ts`), the settings of the one chosen beside. A
 * setting is changed at once, as everywhere in Fleex: there is nothing to accept or cancel.
 */
export function OptionsScreen() {
  const [at, setAt] = useState(OPTIONS[0]?.id ?? '');
  const section = OPTIONS.find((s) => s.id === at) ?? OPTIONS[0];
  if (!section) return null;
  return (
    <div className="flex gap-4">
      <div role="tablist" aria-label="Options" aria-orientation="vertical" className="flex w-[168px] flex-none flex-col gap-2.5 pb-[3px]">
        {OPTIONS.map((s) => {
          const on = s.id === section.id;
          return (
            <button key={s.id} type="button" role="tab" aria-selected={on} onClick={() => setAt(s.id)} style={on ? LIT_EDGE : undefined}
              className={cn(KEY, 'flex items-center gap-2.5 px-3 py-2.5 text-left text-[13px]', on ? LIT : UNLIT)}>
              <FIcon name={s.icon} size={18} />{s.label}
            </button>
          );
        })}
      </div>
      <Section section={section} />
    </div>
  );
}
