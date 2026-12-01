import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import type { BoardWithCounts, Repository, Ticket, TicketGroup } from '@fleex/shared';
import { NewTask } from './NewTask';
import { useTicketStore } from '../../../stores/ticketStore';
import { useTicketGroupStore } from '../../../stores/ticketGroupStore';
import { useRepositoryStore } from '../../../stores/repositoryStore';
import { useWorkStore } from '../../../stores/workStore';
import { DEFAULT_QUEUE_CONFIG, DEFAULT_QUEUE_FILTERS } from '../queueFilters';
import { uploadFile } from '../../../services/api';

const epicsByBoard: Record<string, TicketGroup[]> = {};

vi.mock('../../../services/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../services/api')>()),
  fetchTicketGroups: vi.fn(async (boardId?: string) => epicsByBoard[boardId ?? ''] ?? []),
  uploadFile: vi.fn(),
}));

const createTicket = vi.fn(async () => ({ id: 't-new' }) as Ticket);
const addLink = vi.fn(async () => {});
const addTicketToGroup = vi.fn(async () => {});

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  epicsByBoard.b1 = [epic('e1', 'Checkout', 'b1'), epic('e2', 'Search', 'b1'), epic('e3', 'Shipped', 'b1', 'done')];
  epicsByBoard.b2 = [];
  useTicketStore.setState({
    boards: [board('b1', 'Alpha'), board('b2', 'Beta')],
    tickets: [ticketWithRepo('b1', 'acme/web')],
    createTicket,
    addLink,
  });
  useTicketGroupStore.setState({ groups: [], ticketGroupIds: {}, addTicketToGroup });
  useRepositoryStore.setState({ repositories: [repo('acme', 'api'), repo('acme', 'web')] });
  useWorkStore.setState({ view: 'new' });
  // These tests exercise the composer directly, so put the draft in the compose
  // stage with a title (the entry screen is covered by NewTaskEntry.test.tsx).
  useWorkStore.getState().updateDraft({
    title: 'Task',
    text: '',
    stage: 'compose',
    source: null,
    boardId: 'b1',
    epicIds: [],
    repoKeys: [],
    repoBaseBranches: {},
    repoCheckoutRefs: {},
  });
});

afterEach(cleanup);

describe('NewTask — board, epics, repos', () => {
  it('has no desk in the Work view: no DESK cell, and every field can be changed', () => {
    render(<NewTask />);
    expect(screen.queryByText('DESK')).toBeNull();
    expect(screen.queryByLabelText(/set by the desk/)).toBeNull();
    expect(screen.getByTitle('Click to change board')).toBeTruthy();
    expect(screen.getByTitle('Click to change type')).toBeTruthy();
    expect(screen.getByTitle(/^Priority: .* click to change$/)).toBeTruthy();
  });

  it('shows Epics between Board and Repos when the board has active epics', async () => {
    render(<NewTask />);

    await screen.findByText('EPICS');
    const labels = screen.getAllByText(/^(BOARD|EPICS|REPOS)$/).map((el) => el.textContent);
    expect(labels).toEqual(['BOARD', 'EPICS', 'REPOS']);

    fireEvent.click(screen.getByRole('button', { name: 'No epic' }));
    expect(screen.getByText('Checkout')).toBeTruthy();
    expect(screen.queryByText('Shipped')).toBeNull();
  });

  it('hides Epics for a board without epics, and drops the epics picked on the previous board', async () => {
    useWorkStore.getState().updateDraft({ epicIds: ['e1'] });
    render(<NewTask />);
    await screen.findByText('EPICS');

    fireEvent.click(screen.getByTitle('Click to change board'));
    fireEvent.click(screen.getByText('Beta'));

    await waitFor(() => expect(screen.queryByText('EPICS')).toBeNull());
    expect(useWorkStore.getState().draft.epicIds).toEqual([]);
  });

  it("lists the board's most used repos first, under Suggested", () => {
    render(<NewTask />);

    fireEvent.click(screen.getByRole('button', { name: 'No repo' }));

    const text = document.body.textContent ?? '';
    expect(text.indexOf('Suggested')).toBeGreaterThan(-1);
    expect(text.indexOf('Suggested')).toBeLessThan(text.indexOf('acme/web'));
    expect(text.indexOf('acme/web')).toBeLessThan(text.indexOf('All repos'));
    expect(text.indexOf('All repos')).toBeLessThan(text.indexOf('acme/api'));
  });

  it('falls back to the first board when the remembered one is gone', () => {
    useWorkStore.getState().updateDraft({ boardId: 'deleted-board' });
    useTicketStore.setState({ boards: [board('b2', 'Beta'), board('b1', 'Alpha')] });
    render(<NewTask />);

    expect(screen.getByTitle('Click to change board').textContent).toContain('Beta');
  });

  it('remembers the board the task was actually created on, even when it was the fallback', async () => {
    useWorkStore.getState().updateDraft({ title: 'Write the docs', boardId: null });
    useTicketStore.setState({ boards: [board('b2', 'Beta'), board('b1', 'Alpha')] });
    render(<NewTask />);

    fireEvent.click(screen.getByRole('button', { name: 'Start' }));

    await waitFor(() => expect(useWorkStore.getState().draft).toMatchObject({ title: '', text: '', boardId: 'b2' }));
  });

  it('adds the new ticket to each picked epic and keeps the board for the next task', async () => {
    useWorkStore.getState().updateDraft({ title: 'Add Apple Pay', epicIds: ['e1', 'e2'] });
    render(<NewTask />);
    await screen.findByText('EPICS');

    fireEvent.click(screen.getByRole('button', { name: 'Start' }));

    await waitFor(() => expect(addTicketToGroup).toHaveBeenCalledTimes(2));
    expect(createTicket).toHaveBeenCalledWith(expect.objectContaining({ boardId: 'b1', title: 'Add Apple Pay' }));
    expect(addTicketToGroup).toHaveBeenCalledWith('e1', 't-new');
    expect(addTicketToGroup).toHaveBeenCalledWith('e2', 't-new');
    await waitFor(() => expect(useWorkStore.getState().draft).toMatchObject({ text: '', epicIds: [], boardId: 'b1' }));
  });
});

// The reported bug: queue filtered on board Alpha, task created on Beta → the
// view jumped to the queue's first row and the new task was nowhere to be seen.
describe('NewTask — a task created outside the queue filters', () => {
  it('stays selected and pinned, and the queue filters are left alone', async () => {
    useWorkStore.setState({ queueConfig: { ...DEFAULT_QUEUE_CONFIG, filters: { ...DEFAULT_QUEUE_FILTERS, boards: ['b1'], statuses: ['doing', 'reviewing'] } }, pinnedTicketId: null, selectedTicketId: null });
    useWorkStore.getState().updateDraft({ title: 'On another board', boardId: 'b2' });
    render(<NewTask />);

    fireEvent.click(screen.getByRole('button', { name: 'Start' }));

    await waitFor(() => expect(useWorkStore.getState().view).toBe('task'));
    const work = useWorkStore.getState();
    expect(work.selectedTicketId).toBe('t-new');
    expect(work.pinnedTicketId).toBe('t-new');
    expect(work.queueConfig.filters.boards).toEqual(['b1']);
    expect(work.queueConfig.filters.statuses).toEqual(['doing', 'reviewing']);
  });
});

// The reported bug: a screenshot pasted into the description did nothing, while
// every other markdown field in Fleex uploads it. The description is where people
// most want a screenshot, and it must land in the created ticket as markdown.
describe('NewTask — files in the description', () => {
  const DESC_PLACEHOLDER = 'Describe the task. Code or not, framed or not.';
  const png = () => new File(['png-bytes'], 'shot.png', { type: 'image/png' });

  function deferredUpload() {
    let resolve!: (v: Awaited<ReturnType<typeof uploadFile>>) => void;
    vi.mocked(uploadFile).mockImplementation(() => new Promise((r) => { resolve = r; }));
    return (url: string) => resolve({ url, originalName: 'shot.png' } as Awaited<ReturnType<typeof uploadFile>>);
  }

  it('uploads a pasted image and creates the ticket with it in the description', async () => {
    vi.mocked(uploadFile).mockResolvedValue({ url: '/api/files/abc.png', originalName: 'shot.png' } as Awaited<ReturnType<typeof uploadFile>>);
    render(<NewTask />);
    const desc = screen.getByPlaceholderText(DESC_PLACEHOLDER);

    fireEvent.paste(desc, { clipboardData: { files: [png()] } });

    await waitFor(() => expect(useWorkStore.getState().draft.text).toBe('![shot.png](/api/files/abc.png)'));
    expect(uploadFile).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    await waitFor(() =>
      expect(createTicket).toHaveBeenCalledWith(expect.objectContaining({ description: '![shot.png](/api/files/abc.png)' })),
    );
  });

  it('uploads a file dropped on the description', async () => {
    vi.mocked(uploadFile).mockResolvedValue({ url: '/api/files/abc.png', originalName: 'shot.png' } as Awaited<ReturnType<typeof uploadFile>>);
    render(<NewTask />);
    const desc = screen.getByPlaceholderText(DESC_PLACEHOLDER);

    fireEvent.drop(desc, { dataTransfer: { files: [png()] } });

    await waitFor(() => expect(useWorkStore.getState().draft.text).toBe('![shot.png](/api/files/abc.png)'));
  });

  // Starting mid-upload would create the ticket with the `![Uploading…](fleex-upload-…)`
  // placeholder instead of the image, then reset the draft under the finishing upload.
  it('cannot start while an upload is in flight, by button or by ⏎', async () => {
    const finish = deferredUpload();
    render(<NewTask />);
    const desc = screen.getByPlaceholderText(DESC_PLACEHOLDER);

    fireEvent.paste(desc, { clipboardData: { files: [png()] } });
    await waitFor(() => expect(useWorkStore.getState().draft.text).toContain('Uploading shot.png'));

    const startBtn = screen.getByRole('button', { name: 'Start' }) as HTMLButtonElement;
    expect(startBtn.disabled).toBe(true);
    fireEvent.keyDown(desc, { key: 'Enter' });
    expect(createTicket).not.toHaveBeenCalled();

    finish('/api/files/abc.png');
    await waitFor(() => expect(startBtn.disabled).toBe(false));
    expect(useWorkStore.getState().draft.text).toBe('![shot.png](/api/files/abc.png)');
  });
});

describe('NewTask — description height', () => {
  const DESC_PLACEHOLDER = 'Describe the task. Code or not, framed or not.';

  // jsdom computes no layout, so model scrollHeight from the line count: this is
  // what lets us prove the field tracks its content instead of staying at 4 rows.
  function mockScrollHeight() {
    const proto = HTMLTextAreaElement.prototype;
    const had = Object.prototype.hasOwnProperty.call(proto, 'scrollHeight');
    const prev = Object.getOwnPropertyDescriptor(proto, 'scrollHeight');
    Object.defineProperty(proto, 'scrollHeight', {
      configurable: true,
      get(this: HTMLTextAreaElement) {
        // `height:auto` means the box is content-sized when we measure, so newlines drive it.
        return this.value.split('\n').length * 20 + 8;
      },
    });
    return () => {
      if (had && prev) Object.defineProperty(proto, 'scrollHeight', prev);
      else delete (proto as unknown as { scrollHeight?: unknown }).scrollHeight;
    };
  }

  it('grows the description with its content so a long import is not clipped to 4 lines', () => {
    const restore = mockScrollHeight();
    try {
      render(<NewTask />);
      const desc = screen.getByPlaceholderText(DESC_PLACEHOLDER) as HTMLTextAreaElement;

      fireEvent.change(desc, { target: { value: 'one line' } });
      const short = parseInt(desc.style.height, 10);

      const longImport = Array.from({ length: 40 }, (_, i) => `line ${i + 1}`).join('\n');
      fireEvent.change(desc, { target: { value: longImport } });
      const tall = parseInt(desc.style.height, 10);

      expect(short).toBe(1 * 20 + 8);
      expect(tall).toBe(40 * 20 + 8);
      expect(tall).toBeGreaterThan(short);
    } finally {
      restore();
    }
  });

  it('caps the description at a share of the viewport and scrolls inside it, keeping Start reachable', () => {
    render(<NewTask />);
    const desc = screen.getByPlaceholderText(DESC_PLACEHOLDER) as HTMLTextAreaElement;

    // The cap (max-height + own scrollbar) is what stops a 100-line paste from
    // pushing the pickers and Start button off-screen.
    expect(desc.className).toContain('max-h-[50vh]');
    expect(desc.className).toContain('overflow-y-auto');
  });
});

function board(id: string, name: string): BoardWithCounts {
  return {
    id,
    name,
    emoji: '📋',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ticketCounts: { backlog: 0, todo: 0, doing: 0, reviewing: 0, done: 0, cancelled: 0 },
  };
}

function epic(id: string, name: string, boardId: string, groupStatus: TicketGroup['groupStatus'] = 'active'): TicketGroup {
  return {
    id,
    boardIds: [boardId],
    name,
    emoji: '🚀',
    color: 'blue',
    description: '',
    timeframe: 'now',
    groupStatus,
    blocked: false,
    favorite: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function repo(org: string, name: string): Repository {
  return { org, name, barePath: '', defaultBranch: 'main', remote: '', isCloned: true };
}

/** Only what the repo ranking reads: the board and its repository links. */
function ticketWithRepo(boardId: string, ref: string): Ticket {
  return {
    id: `t-${ref}`,
    boardId,
    links: [{ id: 'l1', type: 'repository', ref, label: ref, url: null, createdAt: new Date().toISOString() }],
  } as unknown as Ticket;
}
