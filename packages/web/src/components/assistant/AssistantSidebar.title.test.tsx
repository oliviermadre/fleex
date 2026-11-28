import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, fireEvent, screen } from '@testing-library/react';
import { AssistantSidebar } from './AssistantSidebar';
import { useAssistantStore, type AssistantSession } from '../../stores/assistantStore';

function seed(sessions: AssistantSession[]) {
  const generateTitle = vi.fn();
  const openSession = vi.fn();
  useAssistantStore.setState({ connected: true, activeId: null, sessions, ensureConnected: () => {}, generateTitle, openSession });
  return { generateTitle, openSession };
}

const row = (over: Partial<AssistantSession>): AssistantSession => ({
  id: 's1', title: 'Statuts des commandes', status: 'idle', messageCount: 2, createdAt: new Date().toISOString(), ...over,
});

afterEach(cleanup);

describe('AssistantSidebar — ✨ title button', () => {
  it('sits before rename and delete, and asks for a title without opening the conversation', () => {
    const { generateTitle, openSession } = seed([row({})]);
    render(<AssistantSidebar />);
    const buttons = screen.getAllByRole('button').map((b) => b.getAttribute('title'));
    expect(buttons.slice(-3)).toEqual(['Générer un titre', 'Renommer', 'Supprimer la conversation']);
    fireEvent.click(screen.getByTitle('Générer un titre'));
    expect(generateTitle).toHaveBeenCalledWith('s1');
    expect(openSession).not.toHaveBeenCalled();
  });

  it('is absent on an empty conversation — there is nothing to summarise (CA6)', () => {
    seed([row({ messageCount: 0 })]);
    render(<AssistantSidebar />);
    expect(screen.queryByTitle('Générer un titre')).toBeNull();
  });

  it('pulses, stays visible and is disabled while a title is being generated (CA9)', () => {
    const { generateTitle } = seed([row({ titleGenerating: true })]);
    render(<AssistantSidebar />);
    const btn = screen.getByTitle('Générer un titre') as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(btn.className).toContain('animate-pulse');
    expect(btn.className).not.toContain('hidden');
    fireEvent.click(btn);
    expect(generateTitle).not.toHaveBeenCalled();
  });
});
