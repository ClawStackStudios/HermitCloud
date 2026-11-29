/**
 * Lightbox Chronology, EXIF & Layer-2 Tag Inspector Drawer (`ExifInfoDrawer.tsx`)
 */

import { Calendar, Camera, MapPin, Tag } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import type { PrivateAssetMeta } from '../../lib/crypto/assetCrypto.js';
import { type AssetRecord, restApi } from '../../services/api/restAdapter.js';

interface ExifInfoDrawerProps {
  asset: AssetRecord;
  privMeta: PrivateAssetMeta | null;
  onAssetMutated: () => void;
}

export function ExifInfoDrawer({ asset, privMeta, onAssetMutated }: ExifInfoDrawerProps) {
  const [tagInput, setTagInput] = useState('');
  const [dateInput, setDateInput] = useState('');

  useEffect(() => {
    const d = new Date(Date.UTC(asset.capturedYear, asset.capturedMonth - 1, asset.capturedDay));
    setDateInput(d.toISOString().slice(0, 10));
  }, [asset.id, asset.capturedYear, asset.capturedMonth, asset.capturedDay]);

  const handleAddTag = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = tagInput.trim().replace(/^#/, '');
    if (!clean) return;
    const nextTags = Array.from(new Set([...asset.tags, clean]));
    await restApi.patchAsset(asset.id, { tags: nextTags });
    setTagInput('');
    onAssetMutated();
  };

  const handleRemoveTag = async (tagToRemove: string) => {
    const nextTags = asset.tags.filter((t) => t !== tagToRemove);
    await restApi.patchAsset(asset.id, { tags: nextTags });
    onAssetMutated();
  };

  const handleSaveDate = async () => {
    const m = dateInput.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return;
    const y = Number.parseInt(m[1], 10);
    const mo = Number.parseInt(m[2], 10);
    const d = Number.parseInt(m[3], 10);
    await restApi.patchAsset(asset.id, {
      capturedAtMs: Date.UTC(y, mo - 1, d, 12, 0, 0),
      capturedYear: y,
      capturedMonth: mo,
      capturedDay: d,
    });
    onAssetMutated();
  };

  return (
    <aside className="hc-scroll w-full shrink-0 border-t border-slate-800 bg-slate-900/95 p-5 text-xs lg:w-80 lg:border-t-0 lg:border-l">
      <h2 className="font-display text-sm font-semibold text-white">Chronology & EXIF Details</h2>

      <div className="mt-4 space-y-4">
        <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
          <div className="flex items-center gap-2 font-medium text-slate-300">
            <Calendar className="h-3.5 w-3.5 text-cyan-400" />
            Capture Date (Year · Month · Day)
          </div>
          <div className="mt-2 flex gap-2">
            <input
              type="date"
              value={dateInput}
              onChange={(e) => setDateInput(e.target.value)}
              className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-xs text-slate-100"
            />
            <button
              type="button"
              onClick={() => void handleSaveDate()}
              className="rounded-lg bg-cyan-500/20 px-3 py-1.5 font-semibold text-cyan-300 hover:bg-cyan-500/30"
            >
              Save
            </button>
          </div>
        </div>

        {(asset.cameraLabel || privMeta?.lens || privMeta?.iso || privMeta?.fNumber) && (
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
            <div className="flex items-center gap-2 font-medium text-slate-300">
              <Camera className="h-3.5 w-3.5 text-amber-400" />
              Camera & Exposure
            </div>
            <div className="mt-2 space-y-1 font-mono text-slate-400">
              {asset.cameraLabel && <div className="text-slate-200">{asset.cameraLabel}</div>}
              {privMeta?.lens && <div>{privMeta.lens}</div>}
              <div className="flex flex-wrap gap-2 pt-1 text-[11px] text-cyan-300">
                {privMeta?.fNumber && <span>f/{privMeta.fNumber}</span>}
                {privMeta?.exposureTime && <span>{privMeta.exposureTime}</span>}
                {privMeta?.iso && <span>ISO {privMeta.iso}</span>}
              </div>
            </div>
          </div>
        )}

        {privMeta?.latitude !== undefined && privMeta?.longitude !== undefined && (
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
            <div className="flex items-center gap-2 font-medium text-slate-300">
              <MapPin className="h-3.5 w-3.5 text-emerald-400" />
              Zero-Knowledge Sealed Coordinates
            </div>
            <div className="mt-1.5 font-mono text-slate-300">
              {privMeta.latitude}, {privMeta.longitude}
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              Encrypted inside Layer-1 privateExif (opaque to server & agents).
            </div>
          </div>
        )}

        <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
          <div className="flex items-center gap-2 font-medium text-slate-300">
            <Tag className="h-3.5 w-3.5 text-cyan-400" />
            Tags (Layer-2 Organizable)
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {asset.tags.map((t) => (
              <span
                key={t}
                className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono text-[11px] text-cyan-200"
              >
                #{t}
                <button
                  type="button"
                  onClick={() => void handleRemoveTag(t)}
                  aria-label={`Remove tag ${t}`}
                  className="text-slate-400 hover:text-rose-400"
                >
                  ×
                </button>
              </span>
            ))}
          </div>
          <form onSubmit={handleAddTag} className="mt-2.5 flex gap-1.5">
            <input
              type="text"
              value={tagInput}
              onChange={(e) => setTagInput(e.target.value)}
              placeholder="Add tag…"
              className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white placeholder-slate-500"
            />
            <button
              type="submit"
              className="rounded-lg bg-slate-800 px-3 py-1.5 font-semibold text-slate-200 hover:bg-slate-700"
            >
              Add
            </button>
          </form>
        </div>
      </div>
    </aside>
  );
}
