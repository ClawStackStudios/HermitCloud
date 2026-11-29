/**
 * Virtual Albums List & Detail Pages (`AlbumsPages.tsx`)
 *
 * Displays human and `lb-` LobsterKey agent-curated albums, supports zero-knowledge
 * whole-album sharing, and removes items or albums cleanly without duplicating blobs.
 */

import { ArrowLeft, Bot, FolderHeart, Plus, Share2, Trash2 } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { DecryptedThumb } from '../../components/media/DecryptedThumb.js';
import { ConfirmDialog, ModalDialog } from '../../components/ui/ModalDialog.js';
import { useAuth } from '../../context/AuthContext.js';
import { type AlbumRecord, type AssetRecord, restApi } from '../../services/api/restAdapter.js';
import { LightboxModal } from '../lightbox/LightboxModal.js';
import { ShareModal } from '../share/ShareModal.js';
import { usePhotosShell } from '../shell/PhotosShell.js';

export function AlbumsListPage() {
  const { refreshTrigger } = usePhotosShell();
  const [albums, setAlbums] = useState<AlbumRecord[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');

  const loadAlbums = useCallback(async () => {
    const res = await restApi.listAlbums();
    setAlbums(res.albums);
  }, []);

  useEffect(() => {
    void loadAlbums();
  }, [loadAlbums, refreshTrigger]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    await restApi.createAlbum({ title: title.trim(), description: description.trim() });
    setTitle('');
    setDescription('');
    setCreateOpen(false);
    void loadAlbums();
  };

  return (
    <div className="px-4 py-6 sm:px-7">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">Albums</h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Virtual collections curated by you or scoped <code className="text-amber-600 dark:text-amber-300">lb-</code>{' '}
            LobsterKeys.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="inline-flex items-center gap-2 rounded-xl bg-cyan-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-cyan-700 sm:text-sm dark:bg-cyan-400 dark:text-slate-950 dark:hover:bg-cyan-300"
        >
          <Plus className="h-4 w-4" />
          New Album
        </button>
      </div>

      {albums.length === 0 ? (
        <div className="mt-16 flex flex-col items-center justify-center rounded-3xl border-2 border-dashed border-slate-300 bg-white/70 px-6 py-20 text-center dark:border-slate-800 dark:bg-slate-900/30">
          <FolderHeart className="h-10 w-10 text-cyan-600 dark:text-cyan-400" />
          <h2 className="mt-4 font-display text-lg font-semibold text-slate-900 dark:text-white">No Albums Yet</h2>
          <p className="mt-1.5 max-w-md text-xs text-slate-500 dark:text-slate-400">
            Create an album manually or hand an agent a{' '}
            <code className="text-amber-600 dark:text-amber-300">canWrite</code> LobsterKey to group trips and cameras
            automatically.
          </p>
        </div>
      ) : (
        <div className="mt-7 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {albums.map((al) => {
            const isAgent = al.createdByActor.startsWith('agent:');
            return (
              <Link
                key={al.id}
                to={`/albums/${al.id}`}
                className="group flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-xs transition hover:border-cyan-500/50 dark:border-slate-800 dark:bg-slate-900/60 dark:hover:border-cyan-500/40"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="font-display text-lg font-semibold text-slate-900 group-hover:text-cyan-700 dark:text-white dark:group-hover:text-cyan-300">
                      {al.title}
                    </h2>
                    {isAgent && (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-amber-500/30 bg-amber-50 px-2 py-0.5 font-mono text-[10px] text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">
                        <Bot className="h-3 w-3" />
                        {al.createdByActor.replace('agent:', '')}
                      </span>
                    )}
                  </div>
                  {al.description && (
                    <p className="mt-1.5 line-clamp-2 text-xs text-slate-500 dark:text-slate-400">{al.description}</p>
                  )}
                </div>

                <div className="mt-5 flex items-center justify-between border-t border-slate-200 pt-3 font-mono text-xs text-slate-500 dark:border-slate-800/80">
                  <span>{al.assetCount} items</span>
                  <span>{new Date(al.updatedAt).toLocaleDateString()}</span>
                </div>
              </Link>
            );
          })}
        </div>
      )}

      <ModalDialog open={createOpen} onClose={() => setCreateOpen(false)} title="Create Virtual Album">
        <form onSubmit={handleCreate} className="space-y-4">
          <div>
            <label htmlFor="al-title" className="block text-xs font-medium text-slate-600 dark:text-slate-400">
              Album Title
            </label>
            <input
              id="al-title"
              type="text"
              required
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Summer Coast 2026"
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-cyan-400"
            />
          </div>
          <div>
            <label htmlFor="al-desc" className="block text-xs font-medium text-slate-600 dark:text-slate-400">
              Description (Optional)
            </label>
            <textarea
              id="al-desc"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 focus:border-cyan-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:border-cyan-400"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-xl bg-cyan-600 px-4 py-2 text-sm font-semibold text-white hover:bg-cyan-700 dark:bg-cyan-400 dark:text-slate-950 dark:hover:bg-cyan-300"
            >
              Create Album
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}

export function AlbumDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { shellKey } = useAuth();
  const { bumpRefresh } = usePhotosShell();

  const [album, setAlbum] = useState<AlbumRecord | null>(null);
  const [assets, setAssets] = useState<AssetRecord[]>([]);
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);
  const [shareAlbumOpen, setShareAlbumOpen] = useState(false);
  const [shareAssetTarget, setShareAssetTarget] = useState<AssetRecord | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    const res = await restApi.getAlbum(id);
    setAlbum(res.album);
    setAssets(res.assets);
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!shellKey || !album) return null;

  return (
    <div className="px-4 py-6 sm:px-7">
      <Link
        to="/albums"
        className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        All Albums
      </Link>

      <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">{album.title}</h1>
          {album.description && <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{album.description}</p>}
        </div>

        <div className="flex items-center gap-2">
          {assets.length > 0 && (
            <button
              type="button"
              onClick={() => setShareAlbumOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-cyan-700 dark:bg-cyan-400 dark:text-slate-950 dark:hover:bg-cyan-300"
            >
              <Share2 className="h-3.5 w-3.5" />
              Share Album
            </button>
          )}
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-700 hover:bg-rose-500/20 dark:text-rose-300"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Delete Album
          </button>
        </div>
      </div>

      {assets.length === 0 ? (
        <p className="mt-12 text-center text-xs text-slate-500">
          Select photos in your Timeline and choose &ldquo;Album&rdquo; to populate this collection.
        </p>
      ) : (
        <div className="mt-6 flex flex-wrap gap-2 after:flex-[999_1_auto] after:content-['']">
          {assets.map((item, idx) => {
            const ratio = Math.max(0.5, Math.min(2.4, item.width / Math.max(1, item.height)));
            return (
              <DecryptedThumb
                key={item.id}
                asset={item}
                shellKey={shellKey}
                onOpen={() => setLightboxIdx(idx)}
                style={{
                  flexGrow: ratio,
                  flexBasis: `${Math.round(195 * ratio)}px`,
                  maxHeight: '270px',
                }}
              />
            );
          })}
        </div>
      )}

      <LightboxModal
        assets={assets}
        activeIndex={lightboxIdx}
        shellKey={shellKey}
        onClose={() => setLightboxIdx(null)}
        onSelectIndex={setLightboxIdx}
        onAssetMutated={() => {
          void load();
          bumpRefresh();
        }}
        onRequestShare={(asset) => setShareAssetTarget(asset)}
      />

      <ShareModal
        open={shareAlbumOpen}
        onClose={() => setShareAlbumOpen(false)}
        kind="album"
        targetId={album.id}
        defaultTitle={album.title}
        assets={assets}
        shellKey={shellKey}
      />

      {shareAssetTarget && (
        <ShareModal
          open={Boolean(shareAssetTarget)}
          onClose={() => setShareAssetTarget(null)}
          kind="asset"
          targetId={shareAssetTarget.id}
          defaultTitle={shareAssetTarget.fileName}
          assets={[shareAssetTarget]}
          shellKey={shellKey}
        />
      )}

      <ConfirmDialog
        open={confirmDelete}
        title={`Delete Album "${album.title}"?`}
        description="Deleting an album only removes the virtual collection — your underlying encrypted photos remain untouched in your timeline."
        confirmLabel="Delete Album"
        destructive
        onCancel={() => setConfirmDelete(false)}
        onConfirm={async () => {
          await restApi.deleteAlbum(album.id);
          navigate('/albums', { replace: true });
        }}
      />
    </div>
  );
}
