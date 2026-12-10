/**
 * An empty slot of the command card reads as bare metal, not as a ghost button: it is not a control,
 * it is not in the tab order nor in the accessibility tree, and it carries its key only for the faint hover mark.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { EmptySlot } from './FactoryConsole';

afterEach(cleanup);

const plate = (slotKey: string) => render(<div role="toolbar" aria-label="cmds"><EmptySlot slotKey={slotKey} /></div>).container.querySelector('[data-key]') as HTMLElement;

describe('EmptySlot', () => {
  it('carries the letter of its key, for the watermark shown on hover', () => {
    expect(plate('A').dataset.key).toBe('A');
  });

  it('is decorative: hidden from screen readers, not a control, never focusable', () => {
    const el = plate('Q');
    expect(el.tagName).toBe('SPAN');
    expect(el.getAttribute('aria-hidden')).toBe('true');
    expect(el.hasAttribute('tabindex')).toBe(false);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('shows no border and no pressed state, so it cannot pass for a command', () => {
    const cls = plate('A').className;
    expect(cls).toContain('border-0');
    expect(cls).not.toMatch(/border-dashed|active:|focus/);
    expect(cls).toContain('cursor-default');
  });

  it('keeps the size of a command tile, so the grid does not move', () => {
    expect(plate('A').className).toMatch(/h-\[64px\].*w-\[68px\].*rounded-lg/);
  });

  it('stays a quiet plate when the key has no label', () => {
    expect(plate('').dataset.key).toBe('');
  });
});
