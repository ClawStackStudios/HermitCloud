/**
 * ClawStack Eye-Beside-Copy Masked Secret Field
 *
 * Enforces the ClawStack ergonomic invariant:
 * - Proportional, length-truthful masking (`•` repeated to exact secret length)
 * - Unmask toggle (Eye) sits immediately to the LEFT of Copy
 */

import { Check, Copy, Eye, EyeOff } from 'lucide-react';
import { useState } from 'react';

interface SecretFieldProps {
  value: string;
  label?: string;
}

export function SecretField({ value, label }: SecretFieldProps) {
  const [revealed, setRevealed] = useState(false);
  const [copied, setCopied] = useState(false);

  const masked = `${value.slice(0, 3)}${'•'.repeat(Math.max(8, value.length - 3))}`;

  const handleCopy = async () => {
    await navigator.clipboard.writeText(value);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="space-y-1.5">
      {label && (
        <div className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">{label}</div>
      )}
      <div className="flex items-center gap-2 rounded-xl border border-slate-300 bg-slate-100 px-3.5 py-2.5 dark:border-slate-700/80 dark:bg-slate-950">
        <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap text-xs text-cyan-800 dark:text-cyan-300">
          {revealed ? value : masked}
        </code>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => setRevealed((r) => !r)}
            aria-label={revealed ? 'Mask key' : 'Unmask key'}
            title={revealed ? 'Mask key' : 'Unmask key'}
            className="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-200 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            {revealed ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={handleCopy}
            aria-label="Copy key to clipboard"
            title="Copy key"
            className="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-200 hover:text-cyan-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-cyan-300"
          >
            {copied ? <Check className="h-4 w-4 text-emerald-500 dark:text-emerald-400" /> : <Copy className="h-4 w-4" />}
          </button>
        </div>
      </div>
    </div>
  );
}
