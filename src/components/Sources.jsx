import { languageName } from '../lib/format.js'

// Trois états distincts : flux lu, flux refusé par un anti-bot, flux en panne.
// Les confondre ferait passer une protection d'éditeur pour une erreur du site.
function statusLabel(entry) {
  if (entry.status === 'ok') {
    if (!entry.count) return 'aucun retenu'
    return entry.via ? `${entry.count} art. · ${entry.via}` : `${entry.count} art.`
  }
  return entry.status === 'blocked' ? 'protégé' : 'indisponible'
}

export default function Sources({ sources }) {
  return (
    <section className="sources reveal" id="sources" aria-labelledby="sources-title">
      <div className="wrap">
        <div className="section-head section-head-split">
          <div>
            <p className="kicker">Transparence</p>
            <h2 id="sources-title">Les sources de cette édition</h2>
          </div>
          <p className="section-note">
            Chaque flux est interrogé à la source. Les contenus non francophones sont traduits
            automatiquement et signalés ; une source sans article retenu reste listée. Deux
            éditeurs protègent leur flux par anti-bot : leurs titres passent par Google
            Actualités, et le lien de la carte mène chez l'éditeur via Google.
          </p>
        </div>
        <ul className="source-grid">
          {sources.map((entry) => (
            <li
              className={`source-card${entry.status !== 'ok' ? ' is-error' : ''}`}
              key={entry.name}
              title={entry.error || undefined}
            >
              <span className="source-status" aria-hidden="true" />
              <span className="source-name">{entry.name}</span>
              <span className="source-lang">{languageName(entry.lang)}</span>
              <span className="source-count">
                {statusLabel(entry)}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
