import { cloneElement, createContext, useContext, type ReactElement, type ReactNode, type Ref } from 'react';
import { FloatingArrow, useMergeRefs, type Placement } from '@floating-ui/react';
import { useTooltip, FloatingPortal } from '../../hooks/usePopover';
import { cn } from '../../lib/cn';

/** Room for the arrow (5px tall) plus a hair of air between it and the trigger. */
const GAP_PX = 8;

/**
 * How the tooltips under it look. `plain` (the default): the app's quiet label. `hud`: the Factory's, a plate of the
 * console's own material, in relief (`.fx-tooltip` in index.css). A page chooses once, around itself; no call site changes.
 */
export const TooltipSkin = createContext<'plain' | 'hud'>('plain');

interface TooltipProps {
  /** Short text naming the trigger (kept to one line), or rich content when `interactive`. */
  label: ReactNode;
  /** Preferred side; flips/shifts on its own near the viewport edge. Default `bottom`. */
  placement?: Placement;
  /**
   * Let the pointer travel onto the bubble and click what's inside it (default
   * false). The bubble then stays open while hovered, pressing the trigger
   * leaves it open, and its content may wrap over several lines.
   */
  interactive?: boolean;
  /**
   * The trigger. It must be a single element that forwards its `ref` (any DOM
   * element does): the tooltip attaches to it directly rather than wrapping it,
   * so it adds no node to the surrounding layout.
   */
  children: ReactElement<{ ref?: Ref<HTMLElement> }>;
}

/**
 * Instant label tooltip — the replacement for a native `title`, which the
 * browser only shows after ~1s. Appears the moment the pointer enters (or the
 * keyboard focuses) the trigger, centred on it with an arrow pointing at it, and
 * goes away as soon as the pointer leaves or the trigger is pressed.
 *
 * Rendered in a portal, so an `overflow` on the trigger's container can't clip
 * it. Since it replaces `title`, give an icon-only trigger an `aria-label`.
 */
export function Tooltip({ label, placement = 'bottom', interactive = false, children }: TooltipProps) {
  const { open, refs, floatingStyles, context, arrowRef, getReferenceProps, getFloatingProps } = useTooltip({
    placement,
    gap: GAP_PX,
    arrow: true,
    interactive,
  });
  const ref = useMergeRefs([refs.setReference, children.props.ref]);
  const hud = useContext(TooltipSkin) === 'hud';

  return (
    <>
      {cloneElement(children, getReferenceProps({ ...children.props, ref }))}
      {open && (
        <FloatingPortal>
          <div
            ref={refs.setFloating}
            style={floatingStyles}
            {...getFloatingProps()}
            data-tooltip-skin={hud ? 'hud' : undefined}
            className={cn(
              'z-[9999] text-[11px] font-medium text-[var(--theme-text-primary)]',
              hud ? 'fx-tooltip rounded-[7px]' : 'rounded-md border border-[var(--theme-border)] bg-[var(--theme-bg-overlay)] shadow-lg',
              interactive ? (hud ? 'px-3 py-2.5 leading-snug' : 'px-2.5 py-2 leading-snug') : cn('pointer-events-none whitespace-nowrap leading-none', hud ? 'px-2.5 py-[7px]' : 'px-2 py-1'),
            )}
          >
            {label}
            <FloatingArrow
              ref={arrowRef}
              context={context}
              width={10}
              height={5}
              fill={hud ? 'var(--theme-bg-surface)' : 'var(--theme-bg-overlay)'}
              stroke={hud ? 'var(--theme-border-input)' : 'var(--theme-border)'}
              strokeWidth={1}
            />
          </div>
        </FloatingPortal>
      )}
    </>
  );
}
