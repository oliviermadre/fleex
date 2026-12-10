import type { ReactNode } from 'react';
import { SOURCE_PARTS, type ItemSource } from './items';

/** Line icons of the Factory console, 24×24, drawn with the current colour. */
const PATHS: Record<string, ReactNode> = {
  belt: <path d="M4 8l4 4-4 4M10.5 8l4 4-4 4M17 8l3.5 4-3.5 4" />,
  map: <path d="M3 6.5l6-2.5 6 2.5 6-2.5v13l-6 2.5-6-2.5-6 2.5zM9 4v13M15 6.5v13" />,
  layers: <path d="M12 4l8 4-8 4-8-4zM4 12l8 4 8-4M4 16l8 4 8-4" />,
  /* the floors of a factory: go up one, go down one, a new one on top */
  up: <><path d="M12 19V6M6.5 11.5L12 6l5.5 5.5" /><path d="M5 3.5h14" /></>,
  down: <><path d="M12 5v13M6.5 12.5L12 18l5.5-5.5" /><path d="M5 20.5h14" /></>,
  newfloor: <><path d="M12 11l8 4-8 4-8-4z" /><path d="M12 3v6M9 6h6" /></>,
  send: <><path d="M4 12h12M12 7l5 5-5 5" /><path d="M20 5v14" strokeDasharray="2.5 2.5" /></>,
  teleporter: <><rect x="3.5" y="3.5" width="17" height="17" rx="4.5" /><circle cx="12" cy="12" r="3.4" /><path d="M12 6.2l-1.6-1.4M12 6.2l1.6-1.4M12 17.8l-1.6 1.4M12 17.8l1.6 1.4" /></>,
  set: <><path d="M3 12h18" /><rect x="9.5" y="4" width="5" height="16" rx="2" /><path d="M6.5 4h11M6.5 20h11" /></>,
  toll: <><path d="M3 9h18" /><rect x="9.5" y="2.5" width="5" height="13" rx="2" /><path d="M12 15.5v5M9 18l3 3 3-3" /></>,
  script: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M7.500 9.500l3 2.500-3 2.500M12.500 15h4" /></>,
  fastbelt: <path d="M3 7l5 5-5 5M8 7l5 5-5 5M14 7l5 5-5 5M19 9.5l2.5 2.5-2.5 2.5" />,
  bridge: <path d="M3 9h18M3 15h18M9 3v4M15 3v4M9 17v4M15 17v4" />,
  arm: <><circle cx="7" cy="17" r="3" /><path d="M9.2 14.8L16 8" /><path d="M13.5 6.5H18V11" /></>,
  fastarm: <><circle cx="7" cy="17" r="3" /><circle cx="7" cy="17" r="5.4" strokeDasharray="2 2" /><path d="M9.2 14.8L16 8" /><path d="M13.5 6.5H18V11" /></>,
  agent: <><rect x="5" y="8" width="14" height="10" rx="2.5" /><path d="M12 4v4M9.5 13h.01M14.5 13h.01" /></>,
  skill: <path d="M13 3L5 14h6l-1 7 8-11h-6z" />,
  panel: <><circle cx="12" cy="8" r="2.6" /><circle cx="5.5" cy="11" r="2" /><circle cx="18.5" cy="11" r="2" /><path d="M7.5 20c0-3.2 2-5.4 4.5-5.4s4.5 2.2 4.5 5.4M2.5 19c0-2.4 1.3-4 3-4M21.5 19c0-2.4-1.3-4-3-4" /></>,
  gate: <><path d="M12 3l8 3.5V12c0 4.7-3.3 7.8-8 9-4.7-1.2-8-4.3-8-9V6.5z" /><path d="M8.7 12l2.3 2.3 4.3-4.6" /></>,
  jev: <><path d="M5 4.500h10a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H9.500L6 16.500V13.500H5a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2z" /><path d="M8.300 7.600a1.800 1.800 0 1 1 2.600 1.600c-.600.300-.900.700-.900 1.300M10 12.300v.100M17 17h4M14.500 20.500h6.500" /></>,
  dispatch: <><path d="M3 12h7" /><path d="M10 12l4-6h6M10 12h10M10 12l4 6h6" /><path d="M18 4l2 2-2 2M18 10l2 2-2 2M18 16l2 2-2 2" /></>,
  split: <><rect x="3" y="8.5" width="6.5" height="7" rx="1" /><path d="M9.5 12h3M12.5 5.5v13M12.5 5.5H15M12.5 12H15M12.5 18.5H15" /><rect x="15" y="3.5" width="6" height="4" rx="1" /><rect x="15" y="10" width="6" height="4" rx="1" /><rect x="15" y="16.5" width="6" height="4" rx="1" /></>,
  qualify: <><path d="M5 4h10l4 4v12H5z" /><path d="M8.5 13l2.2 2.2 4.3-4.6" /></>,
  status: <><circle cx="12" cy="12" r="8" /><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor" stroke="none" /></>,
  priority: <path d="M6 19v-4M12 19v-8M18 19V5" />,
  tag: <><path d="M3.5 12.5V4.5h8l9 9-8 8z" /><circle cx="7.8" cy="8.8" r="1.2" /></>,
  repo: <><circle cx="6.5" cy="5" r="2" /><circle cx="6.5" cy="19" r="2" /><circle cx="17.5" cy="7.5" r="2" /><path d="M6.5 7v10M17.5 9.5c0 4.5-5 3.5-9.6 7.8" /></>,
  native: <><path d="M4 12V5h7l9 9-7 7z" /><circle cx="8.5" cy="9.5" r="1.1" /></>,
  zone: <><path d="M4 8l8-4 8 4v8l-8 4-8-4z" /><path d="M4 8l8 4 8-4M12 12v8" /></>,
  exit: <><path d="M4 12h11M11 7l5 5-5 5" /><path d="M20 4v16" /></>,
  label: <path d="M5 6h14M12 6v13" />,
  area: <><path d="M3.5 8V5.5H7M10 5.5h4M17 5.5h3.5V8M20.5 11v2M20.5 16v2.5H17M14 18.5h-4M7 18.5H3.5V16M3.5 13v-2" /><path d="M6.5 15.5h5" /></>,
  erase: <><path d="M4 16l9-9 6 6-7 7H8z" /><path d="M9.5 10.5l6 6" /></>,
  rotate: <><path d="M20 12a8 8 0 1 1-3-6.2" /><path d="M20 4v5h-5" /></>,
  back: <path d="M15 6l-6 6 6 6" />,
  build: <path d="M4 20h16M7 20V9l6-5v16M13 8h6v4" />,
  fit: <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />,
  open: <><rect x="4" y="5" width="16" height="14" rx="2" /><path d="M4 9.5h16" /></>,
  trash: <path d="M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13" />,
  play: <path d="M7 5l12 7-12 7z" />,
  check: <path d="M5 12l5 5 9-10" />,
  loop: <><path d="M4 12a8 8 0 1 0 3-6.2" /><path d="M4 4v5h5" /></>,
  give: <><path d="M20 12H8M12 7l-5 5 5 5" /><path d="M4 4v16" /></>,
  inbound: <><path d="M12 3v11M7 10l5 5 5-5" /><path d="M4 20h16" /></>,
  ticket: <rect x="5" y="5" width="14" height="14" rx="3.5" />,
  undo: <><path d="M9 14L4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" /></>,
  redo: <><path d="M15 14l5-5-5-5" /><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" /></>,
  names: <><rect x="3" y="5" width="18" height="14" rx="2.5" /><path d="M7 15l2.5-6 2.5 6M7.9 13h3.2M15 15V9.5M15 12.2c.4-.9 2.6-.9 2.6.7V15" /></>,
  rules: <><circle cx="6" cy="17" r="2.6" /><path d="M8 15l4-4" /><path d="M12.5 4.5h7v6l-2 2h-5z" /><path d="M15.5 8h1.5" /></>,
  numbers: <path d="M9.5 4l-2 16M16.5 4l-2 16M4.5 9h15M3.5 15h15" />,
  grid: <path d="M4 4h16v16H4zM4 9.3h16M4 14.7h16M9.3 4v16M14.7 4v16" />,
  /* the off-screen arrows: a frame, and a chevron pushing out of its right edge */
  arrows: <><path d="M14 5H5v14h9" strokeDasharray="2.5 2.5" /><path d="M15 8l4 4-4 4M9 12h10" /></>,
  list: <path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" />,
  select: <path d="M5 4l5.2 14 2.3-5.5L18 10.2z" />,
  plan: <><rect x="4" y="4" width="16" height="16" rx="2" /><path d="M4 9.5h16M9.5 9.5V20M13 13.5h4M13 16.5h3" /></>,
  copy: <><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" /></>,
  cut: <><circle cx="6" cy="6.5" r="2.5" /><circle cx="6" cy="17.5" r="2.5" /><path d="M8.2 8l11.8 9M8.2 16L20 7" /></>,
  paste: <><rect x="5" y="5" width="14" height="16" rx="2" /><path d="M9 5V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v1M9 11h6M9 15h4" /></>,
  star: <path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z" />,
  gauge: <><path d="M4.5 17a8 8 0 1 1 15 0" /><path d="M12 13l4-4.500" /><circle cx="12" cy="13.500" r="1.300" /><path d="M4 20h16" /></>,
  coin: <><circle cx="12" cy="12" r="8" /><path d="M14.6 9.3c-.5-.8-1.4-1.3-2.6-1.3-1.6 0-2.7.8-2.7 2s1 1.7 2.7 2 2.8.8 2.8 2.1-1.2 2-2.8 2c-1.3 0-2.3-.5-2.8-1.4M12 6.3V8M12 16.1v1.6" /></>,
  clock: <><circle cx="12" cy="12" r="8" /><path d="M12 7.5V12l3 2" /></>,
  person: <><circle cx="12" cy="8" r="3.2" /><path d="M5.5 20c0-3.8 2.8-6.3 6.5-6.3s6.5 2.5 6.5 6.3" /></>,
  stack: <><rect x="4" y="13" width="6" height="6" rx="1.5" /><rect x="14" y="13" width="6" height="6" rx="1.5" /><rect x="9" y="5" width="6" height="6" rx="1.5" /></>,
  stop: <rect x="6.5" y="6.5" width="11" height="11" rx="2" />,
  edit: <><path d="M4 20h4L19 9l-4-4L4 16z" /><path d="M13 7l4 4" /></>,
  /* a hook: what another tool calls */
  key: <><circle cx="8" cy="15" r="3.5" /><path d="M10.5 12.5L19 4M16 7l2.5 2.5M13.5 9.5l2 2" /></>,
  webhook: <><path d="M15 4v8a4 4 0 0 1-8 0v-1" /><path d="M5 13l2-2 2 2" /><circle cx="15" cy="4" r="1.2" /></>,
  /* GitHub's mark, as an item of the GitHub source is drawn on the floor (`SOURCE_PARTS.github`) */
  github: <><path d="M4.5 11.5V4l4.5 3.5h6L19.5 4v7.5c0 5-3.4 8.5-7.5 8.5s-7.5-3.5-7.5-8.5z" /><circle cx="9" cy="12.5" r="0.6" /><circle cx="15" cy="12.5" r="0.6" /></>,
  desk: <><path d="M3 11h18v3H3z" /><path d="M5 14v6M19 14v6M8 11V6h8v5" /><path d="M10.5 8.5h3" /></>,
  newticket: <><rect x="4" y="4" width="13" height="13" rx="3" /><path d="M19 15v6M16 18h6" /></>,
  scheduler: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7v5l3.5 2" /></>,
  intake: <><path d="M3 9h18v10H3z" /><path d="M8 9V4h8v5M12 12v4M10 14l2 2 2-2" /></>,
  floor: <path d="M3 20V10l5 3.2V10l5 3.2V6h6v14zM3 20h18" />,
};
export type FactoryIconName = keyof typeof PATHS;

export function FIcon({ name, size = 18, className }: { name: string; size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      {PATHS[name] ?? null}
    </svg>
  );
}

/** Gmail's mark, in its own colours. */
function GmailMark({ size }: { size: number }) {
  return (
    <svg width={size} height={size * 0.75} viewBox="52 42 88 66" aria-hidden="true">
      <path fill="#4285f4" d="M58 108h14V74L52 59v43c0 3.32 2.69 6 6 6" />
      <path fill="#34a853" d="M120 108h14c3.32 0 6-2.69 6-6V59l-20 15" />
      <path fill="#fbbc04" d="M120 48v26l20-15v-8c0-7.42-8.47-11.65-14.4-7.2" />
      <path fill="#ea4335" d="M72 74V48l24 18 24-18v26L96 92" />
      <path fill="#c5221f" d="M52 51v8l20 15V48l-5.6-4.2c-5.94-4.45-14.4-.22-14.4 7.2" />
    </svg>
  );
}

/** Open an item where it lives: its source's mark (Gmail's own; the others as drawn on the floor, `SOURCE_PARTS`). */
export function SourceOpenIcon({ source, size = 14 }: { source: ItemSource; size?: number }) {
  return source === 'gmail' ? <GmailMark size={size + 1} /> : (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {SOURCE_PARTS[source].map((p, i) => p.kind === 'path' ? <path key={i} d={p.d} /> : p.kind === 'circle' ? <circle key={i} cx={p.cx} cy={p.cy} r={p.r} /> : <rect key={i} x={p.x} y={p.y} width={p.w} height={p.h} rx={p.rx} />)}
    </svg>
  );
}
