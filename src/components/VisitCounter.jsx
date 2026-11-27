import { useEffect, useState } from 'react'

// Compteur de visites global. Un seul appel par jour et par navigateur : le
// marqueur de date reste dans localStorage, aucun cookie n'est déposé. Le
// service renvoie le total, affiché en bas de page.
const ENDPOINT = 'https://abacus.jasoncameron.dev'
const KEY = 'dev75008-ia/visites'
const STAMP = 'ia-news:visit-day'

export default function VisitCounter() {
  const [count, setCount] = useState(null)

  useEffect(() => {
    if (navigator.doNotTrack === '1') return
    const controller = new AbortController()
    const today = new Date().toISOString().slice(0, 10)
    let alreadyCounted = false
    try {
      alreadyCounted = localStorage.getItem(STAMP) === today
    } catch {
      alreadyCounted = false
    }

    const path = alreadyCounted ? 'get' : 'hit'
    fetch(`${ENDPOINT}/${path}/${KEY}`, { signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((payload) => {
        if (typeof payload?.value !== 'number') return
        setCount(payload.value)
        if (!alreadyCounted) {
          try {
            localStorage.setItem(STAMP, today)
          } catch {
            // Stockage refusé : la visite sera recomptée au prochain chargement.
          }
        }
      })
      .catch(() => {
        // Compteur indisponible : la ligne reste masquée.
      })

    return () => controller.abort()
  }, [])

  if (count === null) return null

  return <p className="visit-count">{new Intl.NumberFormat('fr-FR').format(count)} visites</p>
}
