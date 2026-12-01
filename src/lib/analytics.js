const BEACON_SRC = 'https://static.cloudflareinsights.com/beacon.min.js'

/**
 * Charge le beacon Cloudflare Web Analytics.
 *
 * Le jeton vient du build (VITE_CF_BEACON_TOKEN). Sans jeton, aucun script
 * tiers n'est injecté : le site reste sans mesure plutôt que d'appeler un
 * collecteur qui refuserait les événements.
 *
 * Cloudflare Web Analytics fonctionne sans proxy DNS : le beacon envoie ses
 * mesures à cloudflareinsights.com, ce qui convient à un hébergement GitHub
 * Pages. Les navigations d'une SPA sont comptées automatiquement.
 *
 * @param {string | undefined} token
 * @returns {boolean} vrai si le beacon a été injecté
 */
export function initCloudflareWebAnalytics(
  token = import.meta.env.VITE_CF_BEACON_TOKEN,
) {
  if (!token) return false
  if (typeof document === 'undefined') return false
  if (document.querySelector('script[data-cf-beacon]')) return true

  const script = document.createElement('script')
  script.type = 'module'
  script.defer = true
  script.src = BEACON_SRC
  script.setAttribute('data-cf-beacon', JSON.stringify({ token }))
  document.head.appendChild(script)
  return true
}
