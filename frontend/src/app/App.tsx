import {
  BrowserRouter,
  Route,
  Routes,
  Link,
  Navigate,
  useLocation,
  useOutletContext,
} from 'react-router-dom'
import { lazy, Suspense, type ReactNode } from 'react'
import type { Profile } from '../shared/api/contracts'
import { Layout } from './Layout'
import { EnterpriseTheme } from './Theme'
import { AuthPage } from '../features/auth/AuthPage'
import { roleOf, isLeader, canModerate } from '../features/auth/roles'
import { Dashboard } from '../features/suggestions/Dashboard'
import { SuggestionsPage } from '../features/suggestions/SuggestionsPage'
import { SuggestionRoute } from '../features/suggestions/SuggestionDetail'
import type { SuggestionNavigation } from '../features/suggestions/navigation'
import { useSession } from '../features/auth/session'
import { TemplatesPage, DepartmentsPage } from '../features/catalog/CatalogPages'
import { AnalyticsPage } from '../features/analytics/AnalyticsPage'
import { OverviewPage, EffectivenessPage } from '../features/management/OverviewPage'
import { Empty, Loading } from '../shared/ui/Feedback'

// Кабинет сотрудника не загружает формы управления предприятием.
function settingsPage(name: keyof typeof import('../features/management/SettingsPages')) {
  return lazy(async () => ({
    default: (await import('../features/management/SettingsPages'))[name],
  }))
}
const UsersPage = settingsPage('UsersPage')
const EnterprisePage = settingsPage('EnterprisePage')
const FormSettingsPage = settingsPage('FormSettingsPage')
const CompanyPage = settingsPage('CompanyPage')
const ServiceSettingsPage = settingsPage('ServiceSettingsPage')

function HomePage() {
  const profile = useOutletContext<Profile>()
  const role = roleOf(profile)
  return role === 'leader' ? (
    <OverviewPage />
  ) : role === 'moderator' ? (
    <Navigate to="/incoming" replace />
  ) : (
    <Dashboard />
  )
}
function LeaderOnly({ children }: { children: ReactNode }) {
  const profile = useOutletContext<Profile>()
  return isLeader(profile) ? (
    <Suspense fallback={<Loading />}>{children}</Suspense>
  ) : (
    <Navigate to={canModerate(profile) ? '/incoming' : '/'} replace />
  )
}
function StaffOnly({ children }: { children: ReactNode }) {
  return canModerate(useOutletContext<Profile>()) ? (
    children
  ) : (
    <Navigate to="/suggestions" replace />
  )
}
export default function App() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  )
}

function AppRoutes() {
  const location = useLocation()
  const { data: profile } = useSession()
  const background = profile
    ? (location.state as SuggestionNavigation | null)?.suggestionFrom
    : undefined
  return (
    <EnterpriseTheme>
      <Routes location={background ?? location}>
        <Route path="/login" element={<AuthPage />} />
        <Route element={<Layout />}>
          <Route index element={<HomePage />} />
          <Route path="suggestions" element={<SuggestionsPage />} />
          <Route path="suggestions/:id" element={<SuggestionRoute />} />
          <Route path="my-suggestions" element={<SuggestionsPage mine />} />
          {(['incoming', 'review', 'rework', 'processed'] as const).map((queue) => (
            <Route
              key={queue}
              path={queue}
              element={
                <StaffOnly>
                  <SuggestionsPage queue={queue} />
                </StaffOnly>
              }
            />
          ))}
          <Route path="templates" element={<TemplatesPage />} />
          <Route path="departments" element={<DepartmentsPage />} />
          <Route
            path="effectiveness"
            element={
              <LeaderOnly>
                <EffectivenessPage />
              </LeaderOnly>
            }
          />
          <Route
            path="export"
            element={
              <LeaderOnly>
                <AnalyticsPage />
              </LeaderOnly>
            }
          />
          <Route
            path="analytics"
            element={
              <LeaderOnly>
                <AnalyticsPage />
              </LeaderOnly>
            }
          />
          <Route
            path="users"
            element={
              <LeaderOnly>
                <UsersPage />
              </LeaderOnly>
            }
          />
          <Route
            path="enterprise"
            element={
              <LeaderOnly>
                <EnterprisePage />
              </LeaderOnly>
            }
          />
          <Route
            path="form"
            element={
              <LeaderOnly>
                <FormSettingsPage />
              </LeaderOnly>
            }
          />
          <Route
            path="company"
            element={
              <LeaderOnly>
                <CompanyPage />
              </LeaderOnly>
            }
          />
          <Route
            path="settings"
            element={
              <LeaderOnly>
                <ServiceSettingsPage />
              </LeaderOnly>
            }
          />
          <Route
            path="*"
            element={
              <Empty title="Страница не найдена">
                <Link className="btn btn-primary" to="/">
                  На главную
                </Link>
              </Empty>
            }
          />
        </Route>
      </Routes>
      {background && (
        <Routes>
          <Route path="suggestions/:id" element={<SuggestionRoute />} />
        </Routes>
      )}
    </EnterpriseTheme>
  )
}
