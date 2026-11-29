/**
 * Deterministic Old-School Explore View (`ExplorePage.tsx`)
 *
 * Zero Machine Learning: organizes discovery strictly by real EXIF camera bodies,
 * user/agent-curated Layer-2 `#tags`, and `image` vs `video` media types.
 */

import { Camera, Film, Image as ImageIcon, Tag } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { DecryptedThumb } from '../../components/media/DecryptedThumb.js';
import { useAuth } from '../../context/AuthContext.js';
import { type AssetRecord, restApi } from '../../services/api/restAdapter.js';
import { LightboxModal } from '../lightbox/LightboxModal.js';
import { ShareModal } from '../share/ShareModal.js';
import { usePhotosShell } from '../shell/PhotosShell.js';

export function ExplorePage() {
  const { shellKey } = useAuth();
  const { refreshTrigger, bumpRefresh } = usePhotosShell();

  const [facets, setFacets] = useState<{
    mediaKinds: { image: number; video: number };
    cameras: Array<{ camera: string; count: number }>;
    tags: Array<{ tag: string; count: number }>;
  } | null>(null);

  const [activeFilter, setActiveFilter] = useState<{
    camera?: string;
    tag?: string;
    mediaKind?: 'image' | 'video';
    label: string;
  } | null>(null);

  const [filteredAssets, setFilteredAssets] = useState<AssetRecord[]>([]);
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);
  const [shareTarget, setShareTarget] = useState<AssetRecord | null>(null);

  const loadFacets = useCallback(async () => {
    const f = await restApi.getFacets();
    setFacets(f);
  }, []);

  useEffect(() => {
    void loadFacets();
  }, [loadFacets, refreshTrigger]);

  useEffect(() => {
    if (!activeFilter) {
      setFilteredAssets([]);
      return;
    }
    restApi
      .listAssets({
        camera: activeFilter.camera,
        tag: activeFilter.tag,
        mediaKind: activeFilter.mediaKind,
      })
      .then((res) => setFilteredAssets(res.assets))
      .catch(() => setFilteredAssets([]));
  }, [activeFilter, refreshTrigger]);

  if (!shellKey) return null;

  return (
    <div className="px-4 py-6 sm:px-7">
      <div className="flex items-baseline justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">Explore</h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Deterministic EXIF camera gear, media types, and Layer-2 tags — zero facial/ML profiling.
          </p>
        </div>
        {activeFilter && (
          <button
            type="button"
            onClick={() => setActiveFilter(null)}
            className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-cyan-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-transparent dark:text-cyan-300 dark:hover:bg-slate-900"
          >
            ← All Facets
          </button>
        )}
      </div>

      {!activeFilter ? (
        <div className="mt-7 space-y-8">
          <section>
            <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Media Types
            </h2>
            <div className="grid max-w-xl gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setActiveFilter({ mediaKind: 'image', label: 'Photographs' })}
                className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-xs transition hover:border-cyan-500/50 dark:border-slate-800 dark:bg-slate-900/60 dark:hover:border-cyan-500/40"
              >
                <span className="flex items-center gap-3 font-medium text-slate-900 dark:text-white">
                  <ImageIcon className="h-5 w-5 text-cyan-600 dark:text-cyan-400" />
                  Photographs
                </span>
                <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                  {facets?.mediaKinds.image ?? 0}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setActiveFilter({ mediaKind: 'video', label: 'Videos' })}
                className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-xs transition hover:border-cyan-500/50 dark:border-slate-800 dark:bg-slate-900/60 dark:hover:border-cyan-500/40"
              >
                <span className="flex items-center gap-3 font-medium text-slate-900 dark:text-white">
                  <Film className="h-5 w-5 text-amber-500 dark:text-amber-400" />
                  Videos
                </span>
                <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                  {facets?.mediaKinds.video ?? 0}
                </span>
              </button>
            </div>
          </section>

          <section>
            <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Cameras
            </h2>
            {!facets?.cameras.length ? (
              <p className="text-xs text-slate-500">Upload photos with EXIF metadata to browse by camera body.</p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {facets.cameras.map((c) => (
                  <button
                    key={c.camera}
                    type="button"
                    onClick={() => setActiveFilter({ camera: c.camera, label: c.camera })}
                    className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-xs transition hover:border-amber-500/50 dark:border-slate-800 dark:bg-slate-900/60 dark:hover:border-amber-500/40"
                  >
                    <span className="flex items-center gap-3 truncate font-medium text-slate-900 dark:text-slate-100">
                      <Camera className="h-4 w-4 shrink-0 text-amber-500 dark:text-amber-400" />
                      <span className="truncate">{c.camera}</span>
                    </span>
                    <span className="ml-2 shrink-0 font-mono text-xs text-slate-500 dark:text-slate-400">
                      {c.count}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>

          <section>
            <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Tags (Human & Agent Curated)
            </h2>
            {!facets?.tags.length ? (
              <p className="text-xs text-slate-500">
                Add tags inside the Lightbox inspector or via a scoped{' '}
                <code className="text-amber-600 dark:text-amber-300">lb-</code> LobsterKey agent.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {facets.tags.map((t) => (
                  <button
                    key={t.tag}
                    type="button"
                    onClick={() => setActiveFilter({ tag: t.tag, label: `#${t.tag}` })}
                    className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 font-mono text-xs text-cyan-700 shadow-xs transition hover:border-cyan-500/50 dark:border-slate-800 dark:bg-slate-900 dark:text-cyan-300"
                  >
                    <Tag className="h-3.5 w-3.5" />
                    #{t.tag}
                    <span className="text-slate-500">{t.count}</span>
                  </button>
                ))}
              </div>
            )}
          </section>
        </div>
      ) : (
        <div className="mt-6">
          <h2 className="mb-4 font-display text-lg font-semibold text-cyan-700 dark:text-cyan-300">
            {activeFilter.label} ({filteredAssets.length})
          </h2>
          <div className="flex flex-wrap gap-2 after:flex-[999_1_auto] after:content-['']">
            {filteredAssets.map((item, idx) => {
              const ratio = Math.max(0.5, Math.min(2.4, item.width / Math.max(1, item.height)));
              return (
                <DecryptedThumb
                  key={item.id}
                  asset={item}
                  shellKey={shellKey}
                  onOpen={() => setLightboxIdx(idx)}
                  style={{
                    flexGrow: ratio,
                    flexBasis: `${Math.round(190 * ratio)}px`,
                    maxHeight: '260px',
                  }}
                />
              );
            })}
          </div>
        </div>
      )}

      <LightboxModal
        assets={filteredAssets}
        activeIndex={lightboxIdx}
        shellKey={shellKey}
        onClose={() => setLightboxIdx(null)}
        onSelectIndex={setLightboxIdx}
        onAssetMutated={bumpRefresh}
        onRequestShare={(asset) => setShareTarget(asset)}
      />

      {shareTarget && (
        <ShareModal
          open={Boolean(shareTarget)}
          onClose={() => setShareTarget(null)}
          kind="asset"
          targetId={shareTarget.id}
          defaultTitle={shareTarget.fileName}
          assets={[shareTarget]}
          shellKey={shellKey}
        />
      )}
    </div>
  );
}
