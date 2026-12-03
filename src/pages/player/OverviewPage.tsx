import { useData, useT } from '../../app/context'
import { CrossTable } from '../../components/CrossTable'
import { isPublished, NotPublished, PageTitle } from './playerShared'

/** The same cross-table as the admin, read-only (no click-through to score entry). */
export default function OverviewPage() {
  const t = useT()
  const { s, loaded } = useData()
  if (!loaded) return <p className="muted">{t('common.loading')}</p>
  if (!isPublished(s)) return <NotPublished />
  return (
    <div className="stack">
      <PageTitle>{t('nav.overview')}</PageTitle>
      <p className="muted">{t('overview.intro')}</p>
      <CrossTable />
    </div>
  )
}
