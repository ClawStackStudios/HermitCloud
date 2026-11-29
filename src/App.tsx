/**
 * HermitCloud Root Router (`App.tsx`)
 *
 * Public routes: `/` (LandingPage), `/setup`, `/login`, `/s/:token` (PublicSharePage).
 * Authenticated routes: `/photos`, `/explore`, `/albums`, `/albums/:id`,
 * `/sharing`, `/favorites`, `/archive`, `/trash`, `/settings`.
 */

import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext.js';
import { SettingsProvider } from './context/SettingsContext.js';
import { ThemeProvider } from './context/ThemeContext.js';
import { SuperLobsterPage } from './features/admin/SuperLobsterPanel.js';
import { AlbumDetailPage, AlbumsListPage } from './features/albums/AlbumsPages.js';
import { LoginScreen } from './features/auth/LoginScreen.js';
import { SetupScreen } from './features/auth/SetupScreen.js';
import { ExplorePage } from './features/explore/ExplorePage.js';
import { LandingPage } from './features/landing/LandingPage.js';
import { SettingsPage } from './features/settings/SettingsPage.js';
import { PublicSharePage } from './features/share/PublicSharePage.js';
import { SharesManagePage } from './features/share/SharesManagePage.js';
import { PhotosShell } from './features/shell/PhotosShell.js';
import { PhotosTimelinePage } from './features/timeline/PhotosTimelinePage.js';

function RequireAuth({ children }: { children: React.ReactElement }) {
  const { isAuthenticated } = useAuth();
  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }
  return children;
}

export function App() {
  return (
    <ThemeProvider>
      <SettingsProvider>
        <AuthProvider>
          <BrowserRouter>
            <Routes>
              <Route path="/" element={<LandingPage />} />
              <Route path="/setup" element={<SetupScreen />} />
              <Route path="/login" element={<LoginScreen />} />
              <Route path="/s/:token" element={<PublicSharePage />} />
              <Route path="/superlobster" element={<SuperLobsterPage />} />
              <Route path="/super-lobster" element={<SuperLobsterPage />} />
              <Route path="/admin" element={<SuperLobsterPage />} />

              <Route
                element={
                  <RequireAuth>
                    <PhotosShell />
                  </RequireAuth>
                }
              >
                <Route path="/photos" element={<PhotosTimelinePage view="library" title="Photos" />} />
                <Route path="/explore" element={<ExplorePage />} />
                <Route path="/albums" element={<AlbumsListPage />} />
                <Route path="/albums/:id" element={<AlbumDetailPage />} />
                <Route path="/sharing" element={<SharesManagePage />} />
                <Route path="/favorites" element={<PhotosTimelinePage view="favorites" title="Favorites" />} />
                <Route path="/archive" element={<PhotosTimelinePage view="archive" title="Archive" />} />
                <Route path="/trash" element={<PhotosTimelinePage view="trash" title="Trash" />} />
                <Route path="/settings" element={<SettingsPage />} />
              </Route>

              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </BrowserRouter>
        </AuthProvider>
      </SettingsProvider>
    </ThemeProvider>
  );
}
