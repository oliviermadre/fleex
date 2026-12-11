/**
 * On the minimap, for a skin seen through a camera (`Skin.eye`): buttons that turn round the floor, tilt over it and
 * set it straight again (what the right button, or Shift with the arrows, also does), and the hour the floor is lit
 * at, with the switch of the hall's lights (`sky.ts`).
 */
import type { ReactNode } from 'react';
import { Tooltip } from '../components/ui/Tooltip';
import { cn } from '../lib/cn';
import type { FactoryView } from './renderer';
import { HOURS, setSky, useSky } from './sky';

/** How far a click turns round the floor, and how far it tilts over it. */
const TURN = Math.PI / 8, RISE = Math.PI / 24;

const Svg = ({ d, size = 13 }: { d: string; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);
const ICON = {
  left: 'M4 5v5h5M5.2 14.5A7.5 7.5 0 1 0 6.9 7L4 10',
  right: 'M20 5v5h-5M18.8 14.5A7.5 7.5 0 1 1 17.1 7L20 10',
  up: 'M6 15l6-6 6 6',
  down: 'M6 9l6 6 6-6',
  straight: 'M12 3l5 15-5-3.2L7 18z',
  sun: 'M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4',
  moon: 'M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z',
  bulb: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z',
};

const group = 'fx-rocker z-[1] flex overflow-hidden rounded-md border border-[var(--theme-border-input)] bg-[var(--theme-bg-surface)]';
function Key({ label, onClick, n, pressed, col, children }: { label: string; onClick: () => void; n: number; pressed?: boolean; col?: boolean; children: ReactNode }) {
  return (
    <Tooltip placement={col ? 'right' : 'top'} label={label}>
      <button type="button" aria-label={label} aria-pressed={pressed} onClick={onClick}
        className={cn('fx-seg grid h-[22px] min-w-6 place-items-center px-1 text-[var(--theme-text-secondary)] hover:text-[var(--theme-text-primary)]', n > 0 && (col ? 'border-t' : 'border-l') + ' border-[var(--theme-border)]', pressed === false && 'text-[var(--theme-text-faint)]')}>
        {children}
      </button>
    </Tooltip>
  );
}

/** Turn, tilt, straighten: a column in the bottom left corner of the minimap. */
export function CameraPad({ view }: { view: FactoryView }) {
  const keys: [string, string, () => void][] = [
    ['Turn left round the floor (Shift+←)', 'left', () => view.orbit(TURN, 0)],
    ['Turn right round the floor (Shift+→)', 'right', () => view.orbit(-TURN, 0)],
    ['Look from higher (Shift+↑)', 'up', () => view.orbit(0, RISE)],
    ['Look from lower (Shift+↓)', 'down', () => view.orbit(0, -RISE)],
    ['Straighten the view', 'straight', () => view.straighten()],
  ];
  return (
    <div className={cn(group, 'absolute bottom-2 left-1.5 flex-col')} role="group" aria-label="Camera">
      {keys.map(([label, k, run], n) => <Key key={k} label={label} onClick={run} n={n} col><Svg d={ICON[k as keyof typeof ICON]} /></Key>)}
    </div>
  );
}

/** The hour (the browser's, or one chosen) and the lights: in the top right corner of the minimap. */
export function SkyPad() {
  const sky = useSky();
  /* a click goes to the next hour, from the browser's to each one that can be chosen, then back */
  const at = sky.hour == null ? -1 : HOURS.findIndex((h) => h.hour === sky.hour), next = at + 1 >= HOURS.length ? null : HOURS[at + 1]!;
  const name = at < 0 ? 'Now' : HOURS[at]?.label ?? 'Now', night = sky.hour != null && (sky.hour < 6.5 || sky.hour > 19);
  return (
    <div className={cn(group, 'absolute right-1.5 top-1')} role="group" aria-label="Light">
      <Key n={0} onClick={() => setSky({ hour: next ? next.hour : null })}
        label={`Lit at: ${at < 0 ? 'the hour of this computer' : name.toLowerCase()}. Click for ${next ? next.label.toLowerCase() : 'the hour of this computer'}`}>
        <span className="flex items-center gap-1 font-mono text-[9.5px] font-bold uppercase tracking-wide"><Svg d={night ? ICON.moon : ICON.sun} size={11} />{name}</span>
      </Key>
      <Key n={1} pressed={sky.lights} onClick={() => setSky({ lights: !sky.lights })} label={sky.lights ? 'The lights of the hall are on: switch them off' : 'The lights of the hall are off: switch them on'}>
        <Svg d={ICON.bulb} size={12} />
      </Key>
    </div>
  );
}
