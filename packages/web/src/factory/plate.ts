/**
 * Bare metal pressed in: the look of a place in the console that holds nothing yet (an empty slot of the command
 * card, an empty group). No border, four rivets, a shadow inside; the caller gives it its size and its corners.
 */
export const ENGRAVED = [
  'cursor-default border-0 opacity-55',
  'bg-[color-mix(in_srgb,var(--theme-text-primary)_4%,transparent)]',
  // four rivets, one per corner, 6px in (written out whole: Tailwind only builds the classes it reads)
  'bg-[image:radial-gradient(circle_at_6px_6px,color-mix(in_srgb,var(--theme-text-primary)_18%,transparent)_1px,transparent_1.5px),radial-gradient(circle_at_calc(100%-6px)_6px,color-mix(in_srgb,var(--theme-text-primary)_18%,transparent)_1px,transparent_1.5px),radial-gradient(circle_at_6px_calc(100%-6px),color-mix(in_srgb,var(--theme-text-primary)_18%,transparent)_1px,transparent_1.5px),radial-gradient(circle_at_calc(100%-6px)_calc(100%-6px),color-mix(in_srgb,var(--theme-text-primary)_18%,transparent)_1px,transparent_1.5px)]',
  'shadow-[inset_0_2px_4px_rgb(0_0_0/0.35),inset_0_-1px_0_color-mix(in_srgb,var(--theme-text-primary)_8%,transparent)]',
].join(' ');
