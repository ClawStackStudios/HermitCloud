/**
 * Floating Zero-Knowledge Ingestion Progress Dock (`IngestionDock.tsx`)
 *
 * Displays live client-side deduplication, EXIF/WebP encryption, and 4 MB
 * chunk upload status without blocking timeline browsing.
 */

import { CheckCircle2, ChevronDown, ChevronUp, CopyCheck, Loader2, X, XCircle } from 'lucide-react';
import { useState } from 'react';
import type { IngestionJobItem } from '../../services/api/photoIngestionService.js';

interface IngestionDockProps {
  items: IngestionJobItem[];
  onDismiss: () => void;
}

export function IngestionDock({ items, onDismiss }: IngestionDockProps) {
  const [expanded, setExpanded] = useState(true);

  if (items.length === 0) return null;

  const doneCount = items.filter((i) => i.status === 'done').length;
  const dupCount = items.filter((i) => i.status === 'duplicate').length;
  const errCount = items.filter((i) => i.status === 'error').length;
  const activeCount = items.length - doneCount - dupCount - errCount;
  const allFinished = activeCount === 0;

  return (
    <aside
      aria-label="Photo encryption and upload progress"
      className="fixed right-5 bottom-5 z-40 w-80 overflow-clip rounded-2xl border border-slate-200 bg-white/95 shadow-2xl backdrop-blur-md sm:w-96 dark:border-slate-700/90 dark:bg-slate-900/95"
    >
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
        <div className="flex items-center gap-2.5">
          {!allFinished ? (
            <Loader2 className="h-4 w-4 animate-spin text-cyan-600 dark:text-cyan-400" />
          ) : errCount > 0 ? (
            <XCircle className="h-4 w-4 text-amber-500 dark:text-amber-400" />
          ) : (
            <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          )}
          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            {allFinished
              ? `Sealed ${doneCount} · ${dupCount} skipped${errCount ? ` · ${errCount} failed` : ''}`
              : `Sealing & Uploading (${doneCount + dupCount}/${items.length})`}
          </div>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setExpanded((e) => !e)}
            aria-label={expanded ? 'Collapse upload list' : 'Expand upload list'}
            className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            {expanded ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
          </button>
          {allFinished && (
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Dismiss upload dock"
              className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {expanded && (
        <ul className="hc-scroll max-h-56 divide-y divide-slate-200 px-3 py-1 dark:divide-slate-800/70">
          {items.map((item) => (
            <li key={item.id} className="py-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-medium text-slate-800 dark:text-slate-200">{item.fileName}</span>
                <span className="shrink-0 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  {item.status === 'done' && <span className="text-emerald-600 dark:text-emerald-400">Sealed</span>}
                  {item.status === 'duplicate' && (
                    <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-300">
                      <CopyCheck className="h-3 w-3" /> Dup
                    </span>
                  )}
                  {item.status === 'error' && <span className="text-rose-600 dark:text-rose-400">Failed</span>}
                  {(item.status === 'queued' ||
                    item.status === 'hashing' ||
                    item.status === 'encrypting' ||
                    item.status === 'uploading') && <span>{item.progressPct}%</span>}
                </span>
              </div>
              {item.errorMessage && (
                <div className="mt-0.5 truncate text-[11px] text-rose-600 dark:text-rose-400">{item.errorMessage}</div>
              )}
              {item.status !== 'done' && item.status !== 'duplicate' && item.status !== 'error' && (
                <div className="mt-1.5 h-1 w-full overflow-clip rounded-full bg-slate-200 dark:bg-slate-800">
                  <div
                    className="h-full bg-cyan-500 transition-all duration-200 dark:bg-cyan-400"
                    style={{ width: `${item.progressPct}%` }}
                  />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}
