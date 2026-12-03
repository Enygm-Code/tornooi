// The signed-in admin area; loaded as its own chunk.
import { Route, Routes } from 'react-router-dom'
import ScorePage from '../ScorePage'
import AdminAchievementsPage from './AdminAchievementsPage'
import AdminJokersPage from './AdminJokersPage'
import AdminShell from './AdminShell'
import Dashboard from './Dashboard'
import GameTypesPage from './GameTypesPage'
import PodiumPage from './PodiumPage'
import ReportsPage from './ReportsPage'
import SettingsPage from './SettingsPage'
import TablesPage from './TablesPage'
import TournamentPage from './TournamentPage'

export default function AdminRoutes() {
  return (
    <Routes>
      <Route element={<AdminShell />}>
        <Route index element={<Dashboard />} />
        <Route path="tournament" element={<TournamentPage />} />
        <Route path="tournament/:tab" element={<TournamentPage />} />
        <Route path="score/:roundId/:groupId" element={<ScorePage />} />
        <Route path="game-types" element={<GameTypesPage />} />
        <Route path="jokers" element={<AdminJokersPage />} />
        <Route path="reports" element={<ReportsPage />} />
        <Route path="achievements" element={<AdminAchievementsPage />} />
        <Route path="podium" element={<PodiumPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="tables" element={<TablesPage />} />
        <Route path="*" element={<Dashboard />} />
      </Route>
    </Routes>
  )
}
