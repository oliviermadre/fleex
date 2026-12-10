import { describe, expect, it } from 'vitest';
import { act, createRef } from 'react';
import { render, screen } from '@testing-library/react';
import { FactoryLampTip, type LampTipHandle } from './FactoryLampTip';

describe('the bubble over a token of an exit\'s shelf', () => {
  it('says what left, its number and title, and when; it goes when the pointer leaves (CA9)', () => {
    const ref = createRef<LampTipHandle>();
    render(<div><FactoryLampTip ref={ref} /></div>);
    const at = new Date(); at.setHours(11, 42, 0, 0);
    act(() => ref.current!.showShelf({ id: 't1', type: 'build', ref: '#954', title: 'Exits shelf', shippedAt: at.toISOString() }, 10, 10));
    expect(screen.getByRole('tooltip').textContent).toContain('#954 Exits shelf');
    expect(screen.getByRole('tooltip').textContent).toContain('today 11:42');
    act(() => ref.current!.hide());
    expect(screen.queryByRole('tooltip')).toBeNull();
  });
});
