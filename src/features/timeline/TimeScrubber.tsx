/**
 * Right-Edge Chronological Year/Month Time Scrubber (`TimeScrubber.tsx`)
 *
 * Mirrors Google Photos / Immich fast timeline jumping across years and months.
 */

import type { TimelineYearBucket } from '../../services/api/restAdapter.js';

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

interface TimeScrubberProps {
  years: TimelineYearBucket[];
  activeYear: number | null;
  onJump: (year: number, month?: number) => void;
}

export function TimeScrubber({ years, activeYear, onJump }: TimeScrubberProps) {
  if (years.length === 0) return null;

  return (
    <nav
      aria-label="Timeline year and month scrubber"
      className="sticky top-20 hidden max-h-[calc(100dvh-7rem)] w-16 shrink-0 flex-col items-end gap-2 overflow-y-auto py-2 pr-2 select-none xl:flex"
    >
      {years.map((yb) => (
        <div key={yb.year} className="flex flex-col items-end gap-0.5">
          <button
            type="button"
            onClick={() => onJump(yb.year)}
            className={`rounded px-1.5 py-0.5 font-mono text-[11px] font-bold transition ${
              activeYear === yb.year
                ? 'bg-cyan-100 text-cyan-800 dark:bg-cyan-500/20 dark:text-cyan-300'
                : 'text-slate-500 hover:bg-slate-200 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white'
            }`}
          >
            {yb.year}
          </button>
          {yb.months.slice(0, 4).map((mb) => (
            <button
              key={`${yb.year}-${mb.month}`}
              type="button"
              onClick={() => onJump(yb.year, mb.month)}
              title={`${SHORT_MONTHS[mb.month - 1]} ${yb.year} (${mb.count})`}
              className="px-1.5 font-mono text-[10px] text-slate-400 transition hover:text-cyan-600 dark:text-slate-600 dark:hover:text-cyan-300"
            >
              {SHORT_MONTHS[mb.month - 1]}
            </button>
          ))}
        </div>
      ))}
    </nav>
  );
}
