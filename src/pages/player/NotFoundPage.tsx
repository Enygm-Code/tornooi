import { Link } from 'react-router-dom'
import { useT } from '../../app/context'

export default function NotFoundPage() {
  const t = useT()
  return (
    <div className="card player-empty">
      <span aria-hidden="true" className="player-empty-icon">
        🕳️
      </span>
      <p>{t('notFound.title')}</p>
      <Link className="button button-primary" to="/">
        {t('notFound.back')}
      </Link>
    </div>
  )
}
