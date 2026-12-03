import { Link, useNavigate, useParams } from 'react-router-dom'
import { useData } from '../../app/context'
import { CrossTable } from '../../components/CrossTable'
import { EmptyState, Tabs } from '../../components/ui'
import { AdminPage } from './AdminCommon'
import PlayersTab from './PlayersTab'
import TeamsTab from './TeamsTab'
import GroupsTab from './GroupsTab'
import RoundsTab from './RoundsTab'
import CommentsTab from './CommentsTab'

const TABS = [
  { value: 'overview', label: 'Overview' },
  { value: 'players', label: 'Players' },
  { value: 'teams', label: 'Teams' },
  { value: 'groups', label: 'Groups' },
  { value: 'rounds', label: 'Rounds' },
  { value: 'comments', label: 'Comments' },
] as const
type TabValue = (typeof TABS)[number]['value']

export default function TournamentPage() {
  const { tab } = useParams()
  const navigate = useNavigate()
  const { s, loaded } = useData()
  const current: TabValue = TABS.some((item) => item.value === tab) ? (tab as TabValue) : 'overview'

  if (loaded && !s.tournament) {
    return (
      <AdminPage title="Tournament">
        <EmptyState icon="🏆" title="There is no tournament yet.">
          <Link className="button button-primary" to="/admin">
            Create a tournament
          </Link>
        </EmptyState>
      </AdminPage>
    )
  }

  return (
    <AdminPage title="Tournament">
      <Tabs label="Tournament sections" onChange={(value) => navigate(`/admin/tournament/${value}`)} tabs={TABS} value={current} />
      {current === 'overview' && <CrossTable onOpenCell={(roundId, groupId) => navigate(`/admin/score/${roundId}/${groupId}`)} />}
      {current === 'players' && <PlayersTab />}
      {current === 'teams' && <TeamsTab />}
      {current === 'groups' && <GroupsTab />}
      {current === 'rounds' && <RoundsTab />}
      {current === 'comments' && <CommentsTab />}
    </AdminPage>
  )
}
