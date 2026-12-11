/**
 * The body of the overlay in edit mode (#992 §5.2). Markdown goes through the one `MarkdownEditor` of Fleex;
 * HTML is a monospace textarea whose Preview / Split render the draft in the same iframe as the reading view
 * (no sandbox change, RG-14). Both open on Write and switch with `MarkdownModeToggle`.
 */
import { useState } from 'react';
import { stripHtmlCodeFence } from '@fleex/shared';
import { MarkdownEditor } from '../../markdown/MarkdownEditor';
import { MarkdownModeToggle } from '../../markdown/MarkdownModeToggle';
import type { MarkdownMode } from '../../markdown/useMarkdownMode';
import { cn } from '../../../lib/cn';

interface Props {
  isHtml: boolean;
  title: string;
  value: string;
  onChange: (value: string) => void;
}

function HtmlEditor({ title, value, onChange, mode }: Omit<Props, 'isHtml'> & { mode: MarkdownMode }) {
  return (
    <div className="flex min-h-0 flex-1">
      {mode !== 'preview' && (
        <textarea
          aria-label="HTML source"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          spellCheck={false}
          className={cn(
            'min-h-0 flex-1 resize-none bg-transparent px-5 py-4 font-mono text-[12px] leading-[1.55] text-[var(--theme-text-primary)] focus:outline-none',
            mode === 'split' && 'border-r border-white/[0.06]',
          )}
        />
      )}
      {mode !== 'write' && (
        <iframe
          srcDoc={stripHtmlCodeFence(value).replace(/<\\\/script\s*>/gi, '</script>')}
          title={`${title} (preview)`}
          className="min-h-0 flex-1"
          style={{ width: '100%', border: 'none', background: '#fff', minHeight: 0 }}
        />
      )}
    </div>
  );
}

export function DeliverableEditor({ isHtml, title, value, onChange }: Props) {
  const [mode, setMode] = useState<MarkdownMode>('write');

  if (isHtml) {
    return (
      <div data-deliverable-editor="html" className="relative flex min-h-0 flex-1 flex-col">
        <MarkdownModeToggle mode={mode} onChange={setMode} className="absolute right-3 top-2 z-10" />
        <HtmlEditor title={title} value={value} onChange={onChange} mode={mode} />
      </div>
    );
  }
  return (
    <div data-deliverable-editor="markdown" className="flex min-h-0 flex-1 flex-col px-5 py-3">
      <MarkdownEditor
        surfaceKind="deliverable_edit"
        mode={mode}
        onModeChange={setMode}
        value={value}
        onChange={onChange}
        className="min-h-0 flex-1"
      />
    </div>
  );
}
