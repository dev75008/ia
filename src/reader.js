// Lecture immersive : extraction du texte de l'article via Jina Reader, puis
// traduction à la demande vers le français via l'endpoint public de Google
// Traduction (CORS ouvert). Rien n'est hébergé : le texte est extrait au
// moment du clic, gardé en cache local, et l'original reste la référence.

const READER_ENDPOINT = 'https://r.jina.ai/'
const TRANSLATE_ENDPOINT = 'https://translate.googleapis.com/translate_a/single'
const CACHE_PREFIX = 'ianews-reader-v2:'
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000
const CACHE_MAX_ENTRIES = 40
const MAX_CHARS = 30000
// L'endpoint public refuse les URL trop longues : mesuré 200 à 15 300 caractères
// encodés, 400 à 16 400. On plafonne donc sur la taille *encodée*, sinon un
// texte chinois de 3 000 caractères dépasse la limite.
const MAX_QUERY_CHARS = 12000
const PARALLEL_CHUNKS = 4

const JUNK = [
  /^title:/i,
  /^url source:/i,
  /^published time:/i,
  /^markdown content:/i,
  /^to play this video/i,
  /^this video can not be played/i,
  /^figure caption/i,
  /^image source/i,
  /^image \d+:/i,
  /^getty images$/i,
  /^advertisement$/i,
  /^by\s*[a-z]/i,
  /^published$/i,
  /^\d{1,2}\s+\w+\s+\d{4}$/i,
  /^\d+\s*(minute|hour|day)s?\s+ago$/i,
  /^related topics$/i,
  /^share this article$/i,
  /^follow us/i,
]

// URL de la page traduite par Google (utilisée en repli si l'extraction échoue).
export function translateProxy(link) {
  try {
    const url = new URL(link)
    const host = url.host.replace(/\./g, '-')
    const query = new URLSearchParams(url.search)
    query.set('_x_tr_sl', 'auto')
    query.set('_x_tr_tl', 'fr')
    query.set('_x_tr_hl', 'fr')
    return `https://${host}.translate.goog${url.pathname}?${query}`
  } catch {
    return link
  }
}

function withTimeout(signal, ms) {
  const timeout = AbortSignal.timeout(ms)
  return signal ? AbortSignal.any([signal, timeout]) : timeout
}

async function requestReader(link, headers, signal) {
  const response = await fetch(READER_ENDPOINT + link, {
    headers,
    signal: withTimeout(signal, 30000),
  })
  if (!response.ok) throw new Error(`lecture HTTP ${response.status}`)
  const text = await response.text()
  if (text.trim().length < 400) throw new Error('article trop court')
  return text
}

// Jina accepte un sélecteur CSS pour isoler le corps de l'article ; on essaie
// les conteneurs les plus courants avant de retomber sur la page entière.
export async function fetchArticleText(link, signal) {
  const attempts = [
    { 'x-target-selector': 'main', 'x-return-format': 'text' },
    { 'x-target-selector': 'article', 'x-return-format': 'text' },
    { 'x-target-selector': '[role="main"]', 'x-return-format': 'text' },
    { 'x-return-format': 'text' },
  ]
  let lastError = null
  for (const headers of attempts) {
    try {
      return await requestReader(link, headers, signal)
    } catch (error) {
      if (signal?.aborted) throw error
      lastError = error
      // Blocage ou quota du service : réessayer avec un autre sélecteur ne sert à rien.
      if (/HTTP (403|429)/.test(error.message)) break
    }
  }
  throw lastError || new Error('extraction impossible')
}

// Nettoie le texte extrait : retire la navigation, les légendes, les dates de
// publication et les modules « articles liés » qui polluent les pieds de page.
// Le corps commence au premier vrai paragraphe : tout ce qui précède (menus,
// titres de rubriques, signatures) est du décor de page.
export function cleanBlocks(text, article) {
  const lines = text.split(/\n+/).map((line) => line.trim()).filter(Boolean)
  const firstParagraph = lines.findIndex((line) => line.length >= 90)
  const start = firstParagraph > 0 ? firstParagraph : 0
  const blocks = []
  let total = 0
  for (let index = start; index < lines.length; index += 1) {
    const line = lines[index]
    if (/^related topics$/i.test(line)) break
    if (JUNK.some((pattern) => pattern.test(line))) {
      if (/^published$/i.test(line)) index += 1
      continue
    }
    if (index + 1 < lines.length && /^published$/i.test(lines[index + 1])) continue
    if (line.length < 2 || line === article.title) continue
    blocks.push(line)
    total += line.length
    if (total >= MAX_CHARS) break
  }
  return blocks
}

function encodedLength(text) {
  return encodeURIComponent(text).length
}

// Un paragraphe plus long que le budget est coupé proportionnellement : on
// garde l'URL sous la limite sans encoder chaque caractère un par un.
function splitBlock(block) {
  const encoded = encodedLength(block)
  if (encoded <= MAX_QUERY_CHARS) return [block]
  const size = Math.max(1, Math.floor((block.length * MAX_QUERY_CHARS) / encoded))
  const parts = []
  for (let index = 0; index < block.length; index += size) parts.push(block.slice(index, index + size))
  return parts
}

async function translateChunk(text, signal) {
  const url = `${TRANSLATE_ENDPOINT}?client=gtx&sl=auto&tl=fr&dt=t&q=${encodeURIComponent(text)}`
  const response = await fetch(url, { signal: withTimeout(signal, 20000) })
  if (!response.ok) {
    // 400 sur un texte long : on recoupe au dernier espace et on recommence.
    if (response.status === 400 && text.length > 200) {
      const cut = text.lastIndexOf(' ', Math.floor(text.length / 2))
      const middle = cut > 0 ? cut : Math.floor(text.length / 2)
      const [left, right] = await Promise.all([
        translateChunk(text.slice(0, middle), signal),
        translateChunk(text.slice(middle), signal),
      ])
      return left + right
    }
    throw new Error(`traduction HTTP ${response.status}`)
  }
  const data = await response.json()
  const translated = (data?.[0] || []).map((segment) => segment?.[0] || '').join('')
  if (!translated.trim()) throw new Error('traduction vide')
  return translated
}

// Regroupe les paragraphes par paquets pour limiter le nombre de requêtes ;
// l'endpoint conserve les doubles sauts de ligne, ce qui permet de retrouver
// la structure d'origine au retour. Les paquets arrivent dans l'ordre, même
// quand ils sont traduits en parallèle : `onGroup` rend le texte au fil de l'eau.
export async function translateBlocks(blocks, { signal, onProgress, onGroup } = {}) {
  const groups = []
  let current = []
  let length = 0
  for (const block of blocks) {
    for (const part of splitBlock(block)) {
      const partLength = encodedLength(part) + 6
      if (length + partLength > MAX_QUERY_CHARS && current.length) {
        groups.push(current)
        current = []
        length = 0
      }
      current.push(part)
      length += partLength
    }
  }
  if (current.length) groups.push(current)

  const results = new Array(groups.length)
  let cursor = 0
  let done = 0
  let flushed = 0

  const flush = () => {
    while (flushed < results.length && results[flushed] !== undefined) {
      const parts = results[flushed].split(/\n{2,}/).map((part) => part.trim()).filter(Boolean)
      onGroup?.(parts, flushed, results.length)
      flushed += 1
    }
  }

  const worker = async () => {
    while (cursor < groups.length) {
      const index = cursor
      cursor += 1
      results[index] = await translateChunk(groups[index].join('\n\n'), signal)
      done += 1
      flush()
      onProgress?.(done, groups.length)
    }
  }

  await Promise.all(Array.from({ length: Math.min(PARALLEL_CHUNKS, groups.length) }, worker))
  return results.flatMap((text) => text.split(/\n{2,}/).map((part) => part.trim()).filter(Boolean))
}

function localStore() {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

function cacheKeys(store) {
  const keys = []
  for (let index = 0; index < store.length; index += 1) {
    const key = store.key(index)
    if (key && key.startsWith(CACHE_PREFIX)) keys.push(key)
  }
  return keys
}

// Quota plein : on jette les plus anciennes lectures avant de réessayer.
function pruneCache(store) {
  const entries = cacheKeys(store)
    .map((key) => {
      let at = 0
      try {
        at = JSON.parse(store.getItem(key))?.at || 0
      } catch {
        at = 0
      }
      return { key, at }
    })
    .sort((a, b) => a.at - b.at)
  for (const entry of entries.slice(0, Math.ceil(entries.length / 2))) store.removeItem(entry.key)
}

export function readCached(id) {
  const store = localStore()
  if (!store) return null
  try {
    const raw = store.getItem(CACHE_PREFIX + id)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed?.blocks) || !parsed.blocks.length) return null
    if (Date.now() - (parsed.at || 0) > CACHE_TTL_MS) {
      store.removeItem(CACHE_PREFIX + id)
      return null
    }
    return parsed
  } catch {
    return null
  }
}

export function writeCached(id, blocks) {
  const store = localStore()
  if (!store || !blocks.length) return
  const payload = JSON.stringify({ blocks, at: Date.now() })
  try {
    store.setItem(CACHE_PREFIX + id, payload)
    const keys = cacheKeys(store)
    if (keys.length > CACHE_MAX_ENTRIES) pruneCache(store)
  } catch {
    pruneCache(store)
    try {
      store.setItem(CACHE_PREFIX + id, payload)
    } catch {
      // Quota toujours plein : la lecture reste possible, simplement non mémorisée.
    }
  }
}

// Une seule lecture par article : le survol de la carte peut lancer le travail,
// le clic le rejoint au lieu de tout recommencer.
const jobs = new Map()

function notify(job) {
  for (const listener of job.listeners) listener(job)
}

export function startReading(article) {
  const cached = readCached(article.id)
  if (cached) return { cached, job: null }

  const running = jobs.get(article.id)
  if (running) return { cached: null, job: running }

  const job = {
    blocks: [],
    total: 0,
    progress: 0,
    error: '',
    done: false,
    listeners: new Set(),
    controller: new AbortController(),
  }
  jobs.set(article.id, job)

  ;(async () => {
    try {
      const raw = await fetchArticleText(article.link, job.controller.signal)
      const blocks = cleanBlocks(raw, article)
      if (blocks.length < 3) throw new Error('article non extractible')
      await translateBlocks(blocks, {
        signal: job.controller.signal,
        onProgress: (done, total) => {
          job.total = total
          job.progress = total ? done / total : 0
          notify(job)
        },
        onGroup: (parts) => {
          job.blocks = job.blocks.concat(parts)
          notify(job)
        },
      })
      writeCached(article.id, job.blocks)
    } catch (cause) {
      if (!job.controller.signal.aborted) job.error = cause.message || 'lecture impossible'
    } finally {
      job.done = true
      notify(job)
      jobs.delete(article.id)
    }
  })()

  return { cached: null, job }
}

export function subscribeReading(job, listener) {
  job.listeners.add(listener)
  listener(job)
  return () => job.listeners.delete(listener)
}
