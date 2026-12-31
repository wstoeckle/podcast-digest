import Archive from './pages/Archive';
import { Routes, Route, Navigate } from 'react-router-dom';
import TopBar from './components/TopBar';
import InstallPrompt from './pwa/InstallPrompt';
import Home from './pages/Home';
import Show from './pages/Show';
import Episode from './pages/Episode';
import Playlist from './pages/Playlist';
import ForYou from './pages/ForYou';
import Settings from './pages/Settings';

export default function App() {
  return (
    <div className="app-shell">
      <TopBar />
      <main className="container">
        <Routes>
          <Route path="/archive" element={<Archive />} />
          <Route path="/" element={<Home />} />
          <Route path="/show" element={<Show />} />
          <Route path="/episode" element={<Episode />} />
          <Route path="/for-you" element={<ForYou />} />
          <Route path="/playlist" element={<Playlist key="queue" />} />
          <Route path="/walk" element={<Playlist key="walk" />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      <InstallPrompt />
    </div>
  );
}
