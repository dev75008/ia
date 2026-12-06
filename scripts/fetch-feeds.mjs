// Construit l'édition statique servie par le site : interroge chaque source à la
// source, filtre, déduplique, traduit vers le français ce qui ne l'est pas, puis
// écrit public/feed-snapshot.json.
//
// Usage : node scripts/fetch-feeds.mjs [--only=Nom] [--limit=25] [--no-translate]

import { mkdir, writeFile, readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { feedLanguage, decodeEntities, parseFeed } from './feed-parse.mjs'
import { isRelevant, categorize } from './relevance.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')
const SNAPSHOT = path.join(root, 'public', 'feed-snapshot.json')
const CACHE = path.join(root, 'data', 'translations.json')
const IMAGES_CACHE = path.join(root, 'data', 'images.json')
const SOURCES_FILE = path.join(root, 'data', 'sources.json')

const args = process.argv.slice(2)
const only = args.find((arg) => arg.startsWith('--only='))?.slice(7)
const limit = Number(args.find((arg) => arg.startsWith('--limit='))?.slice(8)) || 24
const translateEnabled = !args.includes('--no-translate')
const EDITION_SIZE = 280
// Seuils de santé d'une édition. En dessous, on refuse d'écrire : une panne
// générale des flux ne doit pas remplacer le site par une page vide.
const MIN_ARTICLES = 100
const MIN_SOURCES_OK = 10

// UA honnête, sans imitation de navigateur. The Guardian renvoie 403 aux clients
// qui se déclarent Chrome sans en avoir l'empreinte TLS ; un UA de lecteur de flux
// y passe, et les autres sources ne bronchent pas.
const UA = 'IA-News/2.0 (+https://actuia.duckdns.org; lecteur de flux RSS)'
// Délai et tentatives : les flux chinois (极客公园) répondent en 1 à 5 s depuis la
// France mais dépassent les 18 s depuis un runner GitHub. Un second essai suffit
// dans la plupart des cas.
const FEED_TIMEOUT = 25_000
const FEED_ATTEMPTS = 2
// Beaucoup de flux ne publient dans <description> qu'un lien « lire l'original ».
// Après nettoyage il ne reste qu'un fragment inutile : on vide l'extrait plutôt que
// d'afficher cette bouillie sous le titre.
const BOILERPLATE_SUMMARY = /^(cliquez pour (afficher|voir|lire)\b[^]{0,40}|点击查看原文[>。]*|read (the )?(more|original)\b[^]{0,40}|weiterlesen\.?|leggi (tutto|di piu)\b[^]{0,40})$/i
// WordPress ajoute « L'article <titre> est apparu en premier sur <site> » dans le
// résumé. C'est la notice du CMS, pas un extrait : elle répétait le titre.
const WORDPRESS_NOTICE = /(l['’]article\b[^]{0,500}?\best apparu en premier sur\b[^]{0,200}?\.|the post\b[^]{0,500}?\bappeared first on\b[^]{0,200}?\.)/gi

function cleanSummary(text = '') {
  const value = text.replace(WORDPRESS_NOTICE, ' ').replace(/\s+/g, ' ').trim()
  if (!value) return ''
  if (value.length <= 60 && BOILERPLATE_SUMMARY.test(value)) return ''
  return value
}

function canonical(link) {
  try {
    const url = new URL(link)
    url.hash = ''
    for (const key of [...url.searchParams.keys()]) {
      if (/^(utm_|fbclid|gclid|ref|source|at_)/i.test(key)) url.searchParams.delete(key)
    }
    return url.href.replace(/\/$/, '')
  } catch { return link }
}

/* --------------------------------------------------------------- vignettes */
// Beaucoup de flux ne publient pas d'image. On complète en lisant l'og:image de
// la page d'article, avec un cache persistant et un budget par exécution pour
// ne pas transformer l'édition en crawl.

const IMAGE_BUDGET = 280

function readImageCache() {
  try { return JSON.parse(readFileSync(IMAGES_CACHE, 'utf8')) } catch { return {} }
}

async function pageImage(link) {
  try {
    const response = await fetch(link, {
      headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml' },
      redirect: 'follow',
      signal: AbortSignal.timeout(12_000),
    })
    if (!response.ok) return ''
    const html = (await response.text()).slice(0, 500_000)
    const patterns = [
      /<meta[^>]+property=["']og:image(?::url)?["'][^>]*content=["']([^"']+)["']/i,
      /<meta[^>]+content=["']([^"']+)["'][^>]*property=["']og:image(?::url)?["']/i,
      /<meta[^>]+name=["']twitter:image(?::src)?["'][^>]*content=["']([^"']+)["']/i,
      /<meta[^>]+content=["']([^"']+)["'][^>]*name=["']twitter:image(?::src)?["']/i,
      /<link[^>]+rel=["']image_src["'][^>]*href=["']([^"']+)["']/i,
    ]
    for (const pattern of patterns) {
      const match = html.match(pattern)
      if (!match) continue
      try {
        const image = new URL(decodeEntities(match[1]), link)
        if (image.protocol === 'http:' || image.protocol === 'https:') return image.href
      } catch { /* URL invalide */ }
    }
  } catch { /* page inaccessible : la carte gardera son visuel de secours */ }
  return ''
}

async function enrichImages(items) {
  const cache = readImageCache()
  const now = Date.now()
  const missing = items.filter((item) => !item.image)
  let analysed = 0
  let completed = 0

  await pool(missing.slice(0, IMAGE_BUDGET), 6, async (item) => {
    const hit = cache[item.link]
    const ttl = hit?.image ? 14 : 3
    if (hit?.at && now - Date.parse(hit.at) < ttl * 864e5) {
      if (hit.image) { item.image = hit.image; completed += 1 }
      return
    }
    const image = await pageImage(item.link)
    cache[item.link] = { image, at: new Date().toISOString() }
    analysed += 1
    if (image) { item.image = image; completed += 1 }
  })

  for (const [key, value] of Object.entries(cache)) {
    if (!value?.at || now - Date.parse(value.at) > 30 * 864e5) delete cache[key]
  }
  await mkdir(path.dirname(IMAGES_CACHE), { recursive: true })
  await writeFile(IMAGES_CACHE, JSON.stringify(cache), 'utf8')
  console.log(`→ vignettes : ${completed} complétées, ${analysed} pages analysées (budget ${IMAGE_BUDGET})`)
}

// 401/403/429/451 : le flux existe, mais un anti-bot refuse le robot. On le
// signale comme « protégé » et non comme panne, pour ne pas faire croire à un
// incident alors que le site fonctionne.
const BLOCKED_STATUS = new Set([401, 403, 429, 451])

async function requestFeed(url) {
  const started = Date.now()
  try {
    const response = await fetch(url, {
      headers: { 'user-agent': UA, accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*' },
      redirect: 'follow',
      signal: AbortSignal.timeout(FEED_TIMEOUT),
    })
    if (!response.ok) {
      const blocked = BLOCKED_STATUS.has(response.status)
      return {
        status: blocked ? 'blocked' : 'error',
        error: blocked ? `flux protégé par anti-bot (HTTP ${response.status})` : `HTTP ${response.status}`,
        retry: !blocked && response.status >= 500,
        ms: Date.now() - started,
      }
    }
    const xml = await response.text()
    if (!/<(item|entry)[\s>]/i.test(xml)) {
      // Flux valide mais vide : arXiv ne publie rien certains jours. Ce n'est pas
      // une panne, et l'annoncer comme telle ferait croire à un incident.
      if (/<rss[\s>]|<feed[\s>]/i.test(xml)) {
        return { status: 'ok', xml, items: [], error: null, ms: Date.now() - started }
      }
      return { status: 'error', error: 'réponse non RSS (page de blocage ?)', retry: true, ms: Date.now() - started }
    }
    const items = parseFeed(xml).slice(0, limit)
    if (!items.length) {
      return { status: 'error', error: 'articles illisibles', retry: false, ms: Date.now() - started }
    }
    return { status: 'ok', xml, items, error: null, ms: Date.now() - started }
  } catch (error) {
    const timeout = error?.name === 'TimeoutError' || error?.name === 'AbortError'
    return {
      status: 'error',
      error: timeout ? `délai dépassé (${FEED_TIMEOUT / 1000} s)` : error.message,
      retry: true,
      ms: Date.now() - started,
    }
  }
}

async function requestFeedWithRetry(url) {
  let outcome = await requestFeed(url)
  for (let attempt = 1; outcome.status !== 'ok' && outcome.retry && attempt < FEED_ATTEMPTS; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 1_500 * attempt))
    const next = await requestFeed(url)
    if (next.status === 'ok') return next
    // Un blocage est définitif : on garde cette cause plutôt qu'un délai dépassé.
    if (outcome.status === 'blocked') break
    outcome = next
  }
  return outcome
}

// Repli Google Actualités. 01net (Cloudflare) et L'Usine Digitale (DataDome)
// refusent tout accès automatisé direct. Google relaie leurs titres, ce qui garde
// la source suivie sans contourner la protection de l'éditeur ; le site signale
// alors que le lien passe par Google.
function cleanFallback(item, fallback) {
  let title = item.title
  for (const suffix of fallback.suffixes || []) {
    if (title.toLowerCase().endsWith(suffix.toLowerCase())) {
      title = title.slice(0, title.length - suffix.length).trim()
      break
    }
  }
  // Google ne publie pas de résumé : recopier le titre fabriquerait un faux extrait.
  return { ...item, title, description: '' }
}

async function fetchFeed(entry) {
  const started = Date.now()
  const primary = await requestFeedWithRetry(entry.url)

  if (primary.status === 'ok') {
    return {
      ...entry,
      declaredLang: feedLanguage(primary.xml) || entry.lang,
      items: primary.items,
      status: 'ok',
      via: null,
      error: null,
      ms: Date.now() - started,
    }
  }

  if (entry.fallback?.url) {
    const fallback = await requestFeedWithRetry(entry.fallback.url)
    const via = entry.fallback.via || 'Google Actualités'
    if (fallback.status === 'ok') {
      return {
        ...entry,
        declaredLang: feedLanguage(fallback.xml) || entry.lang,
        items: fallback.items.map((item) => cleanFallback(item, entry.fallback)),
        status: 'ok',
        via,
        error: null,
        ms: Date.now() - started,
      }
    }
    return {
      ...entry,
      items: [],
      status: primary.status,
      via: null,
      error: `${primary.error} · repli ${via} : ${fallback.error}`,
      ms: Date.now() - started,
    }
  }

  return { ...entry, items: [], status: primary.status, via: null, error: primary.error, ms: Date.now() - started }
}

async function pool(entries, size, worker) {
  const results = new Array(entries.length)
  let cursor = 0
  const runners = Array.from({ length: Math.min(size, entries.length) }, async () => {
    while (cursor < entries.length) {
      const index = cursor++
      results[index] = await worker(entries[index], index)
    }
  })
  await Promise.all(runners)
  return results
}

function loadSources() {
  if (!existsSync(SOURCES_FILE)) throw new Error(`Fichier de sources absent : ${SOURCES_FILE}`)
  return JSON.parse(readFileSync(SOURCES_FILE, 'utf8'))
}

// Deux URL différentes portent parfois le même article chez un éditeur chinois
// (republication, version mobile). Le fil affichait alors deux cartes identiques :
// la déduplication par lien ne suffit pas, on regarde aussi le titre, à l'intérieur
// d'une même source pour ne pas confondre deux papiers homonymes d'éditeurs distincts.
function titleKey(source, title) {
  return `${source}|${String(title || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9\u4e00-\u9fff]+/g, ' ').trim()}`
}

async function main() {
  let sources = loadSources()
  if (only) sources = sources.filter((source) => source.name.toLowerCase() === only.toLowerCase())
  if (!sources.length) throw new Error('Aucune source à interroger')

  console.log(`→ ${sources.length} sources interrogées (limite ${limit} articles/source)`)
  const fetched = await pool(sources, 6, fetchFeed)

  const seen = new Set()
  const seenTitles = new Set()
  const collected = []
  for (const feed of fetched) {
    if (feed.status !== 'ok') {
      console.warn(`   ✗ ${feed.name} — ${feed.error}`)
      continue
    }
    let kept = 0
    for (const item of feed.items) {
      if (!isRelevant(item.title, item.description, feed.scope, feed.declaredLang || feed.lang)) continue
      const key = canonical(item.link)
      if (seen.has(key)) continue
      const byTitle = titleKey(feed.name, item.title)
      if (seenTitles.has(byTitle)) continue
      seen.add(key)
      seenTitles.add(byTitle)
      collected.push({
        ...item,
        description: cleanSummary(item.description),
        link: key,
        source: feed.name,
        sourceLang: feed.declaredLang || feed.lang || 'fr',
        country: feed.country || null,
        homepage: feed.homepage || null,
      })
      kept += 1
      if (collected.length >= 900) break
    }
    feed.kept = kept
    const note = feed.via ? ` (via ${feed.via})` : ''
    console.log(`   ✓ ${feed.name.padEnd(28)} ${String(kept).padStart(3)} art. ${feed.ms} ms${note}`)
  }

  // L'édition publie les articles les plus récents. La sélection est arrêtée
  // avant la traduction pour que le budget de requêtes profite aux articles
  // réellement affichés, du plus récent au plus ancien.
  const selected = collected
    .slice()
    .sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0))
    .slice(0, EDITION_SIZE)

  await enrichImages(selected)

  const toTranslate = selected.filter((item) => item.sourceLang !== 'fr' && !/^fr/i.test(item.sourceLang))
  let translated = 0
  let cacheStats = { hits: 0, misses: 0 }
  const failures = []

  if (translateEnabled && toTranslate.length) {
    try {
      const { translateBatch, createCache } = await import('./translate.mjs')
      const cache = createCache(CACHE)
      const entries = toTranslate.map((item, index) => ({
        id: String(index),
        title: item.title,
        description: item.description.slice(0, 420),
        lang: item.sourceLang,
      }))
      const output = await translateBatch(entries, {
        to: 'fr',
        concurrency: 5,
        cache,
        budget: 900,
        // Un champ laissé dans sa langue doit être annoncé, avec sa cause : sans
        // cela l'édition publiait un titre japonais sans explication.
        onFailure: (info) => failures.push(info),
      })
      const byId = new Map(output.map((entry) => [entry.id, entry]))
      toTranslate.forEach((item, index) => {
        const result = byId.get(String(index))
        if (!result) return
        item.originalTitle = item.title
        item.originalDescription = item.description
        if (result.translated) {
          item.title = result.title || item.title
          item.description = (result.description || item.description).slice(0, 420)
          item.translated = true
          translated += 1
        } else {
          item.translated = false
        }
      })
      cacheStats = cache.stats ? cache.stats() : { hits: 0, misses: 0 }
      console.log(`→ traduction : ${translated}/${toTranslate.length} articles (cache ${cacheStats.hits} hits)`)
      if (failures.length) {
        const reasons = new Map()
        for (const failure of failures) reasons.set(failure.reason, (reasons.get(failure.reason) || 0) + 1)
        const detail = [...reasons].map(([reason, count]) => `${reason} ×${count}`).join(', ')
        console.warn(`   ⚠ ${failures.length} champ(s) restés en langue d'origine : ${detail}`)
      }
    } catch (error) {
      console.warn(`→ traduction indisponible : ${error.message}`)
      toTranslate.forEach((item) => { item.translated = false })
    }
  }

  const articles = selected.map((item) => ({
    id: createHash('sha1').update(item.link).digest('hex').slice(0, 16),
    title: item.title,
    description: item.description,
    originalTitle: item.originalTitle || null,
    link: item.link,
    source: item.source,
    sourceLang: item.sourceLang,
    country: item.country,
    translated: Boolean(item.translated),
    date: item.date,
    image: item.image || null,
    category: categorize(`${item.title} ${item.description}`),
  }))

  // Le compte affiché par source doit correspondre aux articles réellement
  // publiés dans l'édition, pas au nombre d'articles collectés avant la coupe.
  const perSource = new Map()
  for (const article of articles) perSource.set(article.source, (perSource.get(article.source) || 0) + 1)

  const snapshot = {
    updatedAt: new Date().toISOString(),
    articleCount: articles.length,
    sourceCount: fetched.filter((feed) => feed.status === 'ok').length,
    translatedCount: articles.filter((article) => article.translated).length,
    sources: fetched.map((feed) => ({
      name: feed.name,
      url: feed.url,
      homepage: feed.homepage || null,
      lang: feed.declaredLang || feed.lang || 'fr',
      country: feed.country || null,
      scope: feed.scope || 'ai',
      status: feed.status,
      count: perSource.get(feed.name) || 0,
      // Renseigné quand les articles viennent du repli Google, pas du flux direct.
      via: feed.via || null,
      error: feed.error || null,
    })),
    articles,
  }

  // Contrôle avant écriture : sous le seuil, le script échoue, le workflow est
  // marqué en erreur et n'écrase pas la dernière édition publiée.
  const ok = snapshot.sources.filter((source) => source.status === 'ok').length
  if (articles.length < MIN_ARTICLES || ok < MIN_SOURCES_OK) {
    throw new Error(`édition sous le seuil : ${articles.length} articles, ${ok}/${fetched.length} sources valides — snapshot non écrit`)
  }

  await mkdir(path.dirname(SNAPSHOT), { recursive: true })
  await writeFile(SNAPSHOT, JSON.stringify(snapshot, null, 1), 'utf8')
  console.log(`\n✓ ${articles.length} articles · ${ok}/${fetched.length} sources · ${snapshot.translatedCount} traduits`)
  console.log(`  écrit dans ${path.relative(root, SNAPSHOT)} (${(JSON.stringify(snapshot).length / 1024).toFixed(0)} Ko)`)
}

main().catch((error) => {
  console.error(`Échec : ${error.message}`)
  process.exitCode = 1
})
