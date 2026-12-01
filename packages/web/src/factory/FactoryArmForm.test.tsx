/**
 * The condition editor of arms and tolls on the links of a ticket (#842): the toll's two modes, the warning on ticks
 * that cannot hold together, and no link field in a dispatch station (it cannot wait for GitHub).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { FactoryArmForm } from './FactoryArmForm';
import { useSettingsStore } from '../stores/settingsStore';
import type { ArmCondition, ArmSpec, FactoryLayout } from './types';

afterEach(cleanup);
const view = { at: () => null } as never, layout: FactoryLayout = { w: 0, h: 0, machines: [] };
const arm = (when: ArmCondition[]): ArmSpec => ({ id: 'a', kind: 'arm', x: 0, y: 0, w: 1, h: 1, dir: 0, when });

describe('the condition editor, on links', () => {
  it('a toll in "Pass if" reads "Lets the ticket through when", joins with "and", and changes mode from its switch', () => {
    const onMode = vi.fn();
    render(<FactoryArmForm arm={arm([{ field: 'issue', op: 'is', values: ['linked'] }, { field: 'pr', op: 'every', values: ['ci_passing'] }])} view={view} layout={layout} onChange={() => {}} mode="pass" onMode={onMode} />);
    expect(screen.getByText('Lets the ticket through when')).toBeTruthy();
    expect(screen.getByText('and')).toBeTruthy();
    expect(screen.getByText('All the conditions must hold for the ticket to go through. Otherwise it is rejected.')).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: 'Reject if' }));
    expect(onMode).toHaveBeenCalledWith('reject');
  });

  it('a toll in "Reject if" reads "Then rejects the ticket when" and joins with "or"', () => {
    render(<FactoryArmForm arm={arm([{ field: 'slack', op: 'is', values: ['linked'] }, { field: 'pr', op: 'some', values: ['open', 'ci_failing'] }])} view={view} layout={layout} onChange={() => {}} mode="reject" onMode={() => {}} />);
    expect(screen.getByText('Then rejects the ticket when')).toBeTruthy();
    expect(screen.getByText('or')).toBeTruthy();
    expect(screen.getByText('One condition that holds is enough to reject the ticket.')).toBeTruthy();
  });

  it('warns that "merged" and "running" never hold together, and still saves the condition', () => {
    const onChange = vi.fn();
    render(<FactoryArmForm arm={arm([{ field: 'pr', op: 'some', values: ['merged'] }])} view={view} layout={layout} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'running' }));
    expect(screen.getByRole('status').textContent).toBe('No PR can be both merged and running: this condition never holds. It is saved anyway.');
    expect(onChange).toHaveBeenLastCalledWith([{ field: 'pr', op: 'some', values: ['merged', 'ci_running'] }]);
  });

  it('says how the merge state is read once a merge tick is on', () => {
    render(<FactoryArmForm arm={arm([{ field: 'pr', op: 'some', values: ['open', 'merge_conflicting'] }])} view={view} layout={layout} onChange={() => {}} />);
    expect(screen.getByText('The merge state is read on GitHub. While GitHub computes it, the ticket waits.')).toBeTruthy();
  });

  it('offers the links of the ticket in their own group, but not in a dispatch station', () => {
    const { unmount } = render(<FactoryArmForm arm={arm([{ field: 'type', op: 'is', values: ['bug'] }])} view={view} layout={layout} onChange={() => {}} />);
    expect(screen.getByRole('group', { name: 'Links of the ticket' })).toBeTruthy();
    unmount();
    render(<FactoryArmForm links={false} arm={arm([{ field: 'type', op: 'is', values: ['bug'] }])} view={view} layout={layout} onChange={() => {}} />);
    expect(screen.queryByRole('group', { name: 'Links of the ticket' })).toBeNull();
    expect(screen.queryByRole('option', { name: 'Pull request' })).toBeNull();
  });

  it('a repository condition without any repository known offers only "any repo"', () => {
    useSettingsStore.setState((s) => ({ settings: { ...s.settings, resolvedRepositories: [] } as never }));
    render(<FactoryArmForm arm={arm([{ field: 'repo', op: 'any_of', values: [] }])} view={view} layout={layout} onChange={() => {}} />);
    expect(screen.getByRole('button', { name: 'any repo' })).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Nothing to choose from yet' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('1 incomplete condition(s) are kept in this form only: the floor is saved without them.')).toBeTruthy();
  });
});

describe('what is being typed', () => {
  it('survives the form drawn again with the same conditions in a new array (a poll, a ticket that moves)', () => {
    const when: ArmCondition[] = [{ field: 'tagkey', op: 'is', values: [] }];
    const { rerender } = render(<FactoryArmForm arm={arm(when)} view={view} layout={layout} onChange={() => {}} />);
    const key = screen.getByRole('textbox', { name: 'Key' }) as HTMLInputElement;
    fireEvent.change(key, { target: { value: 'priority' } });
    rerender(<FactoryArmForm arm={arm(structuredClone(when))} view={view} layout={{ ...layout }} onChange={() => {}} />);
    expect((screen.getByRole('textbox', { name: 'Key' }) as HTMLInputElement).value).toBe('priority');
  });

  it('still follows the floor when what is saved changes under it (an undo, another tab)', () => {
    const { rerender } = render(<FactoryArmForm arm={arm([{ field: 'tagkey', op: 'is', values: ['passes', '3'] }])} view={view} layout={layout} onChange={() => {}} />);
    rerender(<FactoryArmForm arm={arm([{ field: 'tagkey', op: 'is', values: ['priority', '2'] }])} view={view} layout={layout} onChange={() => {}} />);
    expect((screen.getByRole('textbox', { name: 'Key' }) as HTMLInputElement).value).toBe('priority');
  });
});

describe('tags, one chip each', () => {
  it('a pasted list becomes chips and is saved at once; a cross takes one out', () => {
    const onChange = vi.fn();
    const { rerender } = render(<FactoryArmForm arm={arm([{ field: 'tag', op: 'is', values: [] }])} view={view} layout={layout} onChange={onChange} />);
    fireEvent.paste(screen.getByRole('textbox', { name: 'Values' }), { clipboardData: { getData: () => 'priority:p2, priority:p3' } });
    expect(onChange).toHaveBeenLastCalledWith([{ field: 'tag', op: 'is', values: ['priority:p2', 'priority:p3'] }]);
    rerender(<FactoryArmForm arm={arm([{ field: 'tag', op: 'is', values: ['priority:p2', 'priority:p3'] }])} view={view} layout={layout} onChange={onChange} />);
    expect(screen.getByText('priority:p2')).toBeTruthy();
    fireEvent.click(screen.getByText('priority:p2').querySelector('button')!);
    expect(onChange).toHaveBeenLastCalledWith([{ field: 'tag', op: 'is', values: ['priority:p3'] }]);
  });

  it('what is left typed is added when the field is left', () => {
    const onChange = vi.fn();
    render(<FactoryArmForm arm={arm([{ field: 'tag', op: 'is', values: [] }])} view={view} layout={layout} onChange={onChange} />);
    const box = screen.getByRole('textbox', { name: 'Values' });
    fireEvent.change(box, { target: { value: 'urgent' } });
    fireEvent.blur(box);
    expect(onChange).toHaveBeenLastCalledWith([{ field: 'tag', op: 'is', values: ['urgent'] }]);
  });
});
