import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

vi.mock('../stores/focusStore', () => ({ useFocusCount: () => 3 }));
vi.mock('../stores/routineStore', () => ({
  useRoutineStore: (sel: (s: unknown) => unknown) => sel({ routines: [], load: async () => {} }),
}));
vi.mock('./factoryStore', () => ({
  useFactoryStore: (sel: (s: unknown) => unknown) => sel({ enabled: true, loadStatus: async () => {} }),
}));

import { FactoryMainMenu } from './FactoryMainMenu';
import { useUIStore } from '../stores/uiStore';

afterEach(cleanup);

function Where() { return <output data-testid="where">{useLocation().pathname}</output>; }

const mount = (onClose = vi.fn()) => {
  render(
    <MemoryRouter initialEntries={['/factory']}>
      <Routes><Route path="*" element={<><FactoryMainMenu open onClose={onClose} /><Where /></>} /></Routes>
    </MemoryRouter>,
  );
  return onClose;
};

describe('the Factory\'s main menu', () => {
  it('leads to every place of the navigation, the Factory marked as where one is', () => {
    useUIStore.setState({ activePanel: 'factory' });
    mount();
    const menu = screen.getByRole('navigation', { name: 'Main menu' });
    for (const label of ['Agenda', 'Assistant', 'Focus', 'Tasks', 'Kanban', 'Execution Log', 'Routines', 'Factory', 'Notes', 'Documents', 'Agentic', 'Analytics', 'Repositories', 'Settings']) {
      expect(menu.textContent).toContain(label);
    }
    expect(screen.getByRole('button', { name: /^Factory/ }).getAttribute('aria-current')).toBe('page');
  });

  it('carries the badges of the navigation', () => {
    mount();
    expect(screen.getByRole('button', { name: /^Focus/ }).textContent).toBe('Focus3');
  });

  it('goes where a tile says, and closes', () => {
    const onClose = mount();
    fireEvent.click(screen.getByRole('button', { name: /^Kanban/ }));
    expect(screen.getByTestId('where').textContent).toBe('/tickets');
    expect(onClose).toHaveBeenCalled();
  });
});
