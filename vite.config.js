import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const SITE = 'https://actuia.duckdns.org'

const escapeHtml = (value = '') =>
  String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')

const truncate = (text = '', max = 155) => {
  const clean = String(text).replace(/\s+/g, ' ').trim()
  if (clean.length <= max) return clean
  const cut = clean.slice(0, max)
  const space = cut.lastIndexOf(' ')
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trim()}…`
}

// ---- SEO helpers ----------------------------------------------------------

// Retire le HTML et les bannières de source qui polluaient la meta
// description (ex. le bandeau « Cliquez pour afficher le texte original »).
const stripHtml = (html = '') =>
  String(html)
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()

const cleanDescription = (article, max = 155) => {
  const raw = stripHtml(article.description || '')
    .replace(/Cliquez pour afficher le texte original/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
  const value = raw || article.title || ''
  return truncate(value, max)
}

// Titre de page <title> / og:title : on garde le message lisible en SERP.
const truncateTitle = (title = '', max = 60) => {
  const t = String(title).replace(/\s+/g, ' ').trim()
  if (t.length <= max) return t
  const cut = t.slice(0, max)
  const space = cut.lastIndexOf(' ')
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trim()}…`
}

const slugify = (s = '') =>
  String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

// Rubriques : labels lisibles + métadonnées SEO uniques (titre + description
// orientés requête longue-traîne). C'est le levier principal pour capter les
// requêtes de fond, l'accueil seule ne pourra jamais battre les gros médias.
const CATEGORY_META = {
  'Régulation': { slug: 'regulation', label: 'Régulation',
    seoTitle: "Régulation de l'IA : AI Act, gouvernance et politique",
    desc: "Toute l'actualité de la régulation de l'intelligence artificielle : AI Act européen, cadres de gouvernance, éthique et politiques publiques à l'échelle mondiale, traduite et expliquée en français par IA•News." },
  'Modèles': { slug: 'modeles', label: 'Modèles',
    seoTitle: "Modèles d'IA : annonces, benchmarks et générations",
    desc: "Les nouveautés des modèles de langage et de l'IA générative : annonces OpenAI, Google DeepMind, Anthropic, Meta et laboratoires chinois, benchmarks et API. L'actualité des modèles IA, en français." },
  'Entreprise': { slug: 'entreprise', label: 'Entreprise',
    seoTitle: 'IA en entreprise : agents, adoption et retours',
    desc: "L'intelligence artificielle en entreprise : agents autonomes, adoption des outils, transformation des services, investissements et retours sur investissement. La veille business de l'IA, en français." },
  'Recherche': { slug: 'recherche', label: 'Recherche',
    seoTitle: "Recherche IA : papiers, maths et découvertes",
    desc: "La recherche en intelligence artificielle : papiers arXiv, mathématiques, apprentissage automatique et avancées fondamentales. Les grandes découvertes de l'IA, expliquées en français." },
  'Matériel': { slug: 'materiel', label: 'Matériel',
    seoTitle: "Puces et matériel IA : GPU et semi-conducteurs",
    desc: "L'infrastructure matérielle de l'IA : puces, GPU, semi-conducteurs, Nvidia, AMD, Huawei et data centers. L'actualité du matériel intelligent, en français." },
  'Sécurité': { slug: 'securite', label: 'Sécurité',
    seoTitle: "Sécurité et IA : cyber, défense et incidents",
    desc: "Sécurité et intelligence artificielle : menaces cyber, défense, bio-sécurité, sécurité des agents autonomes et incidents. La face sécurité de l'IA, en français." },
  'Société': { slug: 'societe', label: 'Société',
    seoTitle: "IA et société : emploi, médias et débat public",
    desc: "L'impact de l'intelligence artificielle sur la société : emploi, médias, éducation, vie quotidienne et débat public. L'actualité sociale de l'IA, en français." },
  'Robotique': { slug: 'robotique', label: 'Robotique',
    seoTitle: "Robotique et IA : robots humanoïdes et autonomes",
    desc: "Robotique et IA incarnée : robots humanoïdes, bras robotisés, navigation autonome et robots de production. L'actualité de la robotique intelligente, en français." },
  'Actualité': { slug: 'actualite', label: 'Actualité',
    seoTitle: "Actualité IA : les infos marquantes du jour",
    desc: "L'actualité de l'intelligence artificielle au quotidien, à l'échelle mondiale : les infos marquantes du jour, filtrées, traduites et expliquées en français par IA•News." },
}

const categoryMeta = (name) => {
  const key = Object.keys(CATEGORY_META).find((k) => k.toLowerCase() === String(name || '').toLowerCase())
  if (key) return { ...CATEGORY_META[key], name: key }
  const label = String(name || 'Actualité')
  return {
    name: label, slug: slugify(label) || 'actualite', label,
    seoTitle: `${label} : actualité et veille IA en français`,
    desc: `L'actualité de l'intelligence artificielle dans la rubrique ${label}, traduite et expliquée en français par IA•News.`,
  }
}

// Style partagé des pages statiques (article + rubrique), cohérent avec le
// thème sombre du site.
const PAGE_CSS = `
      :root { --bg:#0b0b0c; --text:#f2f2ef; --muted:#9a9a94; --accent:#c6f24e; --line:#232325; }
      * { box-sizing: border-box; }
      body { margin:0; padding:40px 22px 80px; background:var(--bg); color:var(--text);
        font:400 17px/1.7 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif; }
      main { max-width:70ch; margin:0 auto; }
      .back, .crumbs { display:inline-block; margin-bottom:20px; color:var(--muted); text-decoration:none;
        font-size:12px; letter-spacing:.12em; text-transform:uppercase; }
      .crumbs a { color:var(--muted); text-decoration:none; }
      .back:hover, .crumbs a:hover, a:hover { color:var(--accent); text-decoration:none; }
      .kicker { margin:0 0 10px; color:var(--accent); font-size:11px; letter-spacing:.16em; text-transform:uppercase; }
      h1 { margin:0 0 12px; font-size:clamp(26px,4vw,40px); line-height:1.15; letter-spacing:-.01em; }
      h2 { margin:34px 0 12px; font-size:15px; letter-spacing:.14em; text-transform:uppercase; color:var(--muted); }
      .original { margin:0 0 16px; color:var(--muted); font-style:italic; font-size:15px; }
      .meta { margin:0 0 24px; padding-bottom:20px; border-bottom:1px solid var(--line); color:var(--muted); font-size:13px; }
      figure { margin:0 0 26px; }
      img { width:100%; height:auto; border-radius:6px; display:block; }
      .lede { font-size:19px; color:#d8d8d2; }
      .actions { margin:32px 0 0; padding-top:24px; border-top:1px solid var(--line); }
      .actions a { display:inline-block; padding:12px 20px; background:var(--accent); color:#0b0b0c;
        font-weight:600; text-decoration:none; border-radius:4px; }
      .note { margin:32px 0 0; color:var(--muted); font-size:12px; }
      .chips { display:flex; flex-wrap:wrap; gap:8px; margin:18px 0 4px; }
      .chip { display:inline-block; padding:6px 12px; border:1px solid var(--line); border-radius:999px;
        color:var(--text); text-decoration:none; font-size:13px; }
      .chip:hover { border-color:var(--accent); color:var(--accent); }
      ul.list { list-style:none; margin:0; padding:0; }
      ul.list li { padding:16px 0; border-bottom:1px solid var(--line); }
      .item-title { display:block; font-size:18px; font-weight:600; color:var(--text); text-decoration:none; line-height:1.35; }
      .item-title:hover { color:var(--accent); text-decoration:none; }
      .item-meta { display:block; margin-top:4px; color:var(--muted); font-size:12px; letter-spacing:.04em; }
`

// Page statique d'un article : URL propre, métadonnées sociales, JSON-LD
// NewsArticle et contenu rendu sans JavaScript. C'est cette URL qui est
// partagée et indexée, pas l'accueil.
function renderArticlePage(article, allArticles, relatedArticles = []) {
  const pageTitle = truncateTitle(article.title)
  const title = escapeHtml(pageTitle)
  const description = escapeHtml(cleanDescription(article))
  const url = `${SITE}/article/${article.id}/`
  const published = article.date || new Date().toISOString()
  const publishedLabel = new Intl.DateTimeFormat('fr-FR', {
    day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit',
  }).format(new Date(published))
  // Image : on garde l'image de l'éditeur pour l'affichage, mais le partage
  // social et le JSON-LD reprennent la couverture auto-hébergée en secours
  // pour ne pas casser les partages si l'image distante disparaît.
  const image = typeof article.image === 'string' && /^https?:\/\//.test(article.image) ? article.image : ''
  const shareImage = image || `${SITE}/images/og-cover.png`
  const catMeta = categoryMeta(article.category)
  const breadcrumbs = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Accueil', item: `${SITE}/` },
      { '@type': 'ListItem', position: 2, name: catMeta.label, item: `${SITE}/categorie/${catMeta.slug}/` },
      { '@type': 'ListItem', position: 3, name: article.title, item: url },
    ],
  }

  const newsArticle = {
    '@context': 'https://schema.org',
    '@type': 'NewsArticle',
    headline: article.title,
    description: cleanDescription(article, 300),
    datePublished: published,
    dateModified: published,
    url,
    mainEntityOfPage: { '@type': 'WebPage', '@id': url },
    inLanguage: 'fr-FR',
    isAccessibleForFree: true,
    isBasedOn: article.link,
    image: [shareImage],
    publisher: { '@id': `${SITE}/#organization` },
    author: { '@type': 'Organization', name: 'IA•News', url: `${SITE}/` },
  }
  const jsonLd = [newsArticle, breadcrumbs]
    .map((block) => JSON.stringify(block).replace(/</g, '\\u003c'))
    .join('</script><script type="application/ld+json">')

  const related = relatedArticles.map((related) => {
    const label = truncateTitle(related.title, 90)
    return `      <li><a class="item-title" href="${SITE}/article/${related.id}/">${escapeHtml(label)}</a><span class="item-meta">${escapeHtml(related.category || '')} · ${escapeHtml(related.source || '')}</span></li>\n`
  }).join('')

  const crumbs = `    <nav class="crumbs" aria-label="Fil d’Ariane"><a href="${SITE}/">Accueil</a> → <a href="${SITE}/categorie/${catMeta.slug}/">${escapeHtml(catMeta.label)}</a> → ${escapeHtml(catMeta.label)}</nav>`

  return `<!doctype html>
<html lang="fr" data-theme="dark">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="color-scheme" content="dark light" />
    <title>${title} — IA•News</title>
    <meta name="description" content="${description}" />
    <link rel="canonical" href="${url}" />
    <meta name="robots" content="index,follow,max-image-preview:large,max-snippet:-1" />
    <meta property="og:type" content="article" />
    <meta property="og:site_name" content="IA•News" />
    <meta property="og:locale" content="fr_FR" />
    <meta property="og:title" content="${title}" />
    <meta property="og:description" content="${description}" />
    <meta property="og:url" content="${url}" />
    <meta property="og:image" content="${escapeHtml(shareImage)}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:image" content="${escapeHtml(shareImage)}" />
    <link rel="icon" href="/favicon.ico" />
    <script type="application/ld+json">${jsonLd}</script>
    <style>${PAGE_CSS}
    </style>
  </head>
  <body>
    <main>
      ${crumbs}
      <a class="back" href="${SITE}/">← IA•News</a>
      <p class="kicker">${escapeHtml(catMeta.label)} · ${escapeHtml(article.source || '')}</p>
      <h1>${escapeHtml(article.title)}</h1>
      ${article.originalTitle && article.originalTitle !== article.title ? `<p class="original">${escapeHtml(article.originalTitle)}</p>` : ''}
      <p class="meta">${publishedLabel}${article.translated ? ' · traduit automatiquement en français' : ''}</p>
      ${image ? `<figure><img src="${escapeHtml(image)}" alt="" width="1200" height="675" loading="eager" decoding="async" /></figure>` : ''}
      <p class="lede">${escapeHtml(stripHtml(article.description || ''))}</p>
      <p class="actions"><a href="${escapeHtml(article.link)}" rel="noopener noreferrer">Lire l’article chez ${escapeHtml(article.source || 'l’éditeur')}</a></p>
      <div class="chips">
        <a class="chip" href="${SITE}/categorie/${catMeta.slug}/">${escapeHtml(catMeta.label)}</a>
        <a class="chip" href="${SITE}/">Toute l’actualité IA</a>
      </div>
      ${related ? `<h2>A lire aussi sur ${escapeHtml(catMeta.label)}</h2>\n      <ul class="list">\n${related}</ul>\n` : ''}
      <p class="note">Synthèse automatique. Le contenu appartient à son éditeur ; l’original fait foi.</p>
    </main>
  </body>
</html>
`
}

// Page statique d'une rubrique : H1 ciblé, description unique orientée
// longue-traîne, JSON-LD CollectionPage + ItemList et maillage vers les
// articles de la rubrique. C'est ce qui permet au site de capter les
// requêtes de fond (« actualité régulation IA », « news modèles »…).
function renderCategoryPage(name, articles, allCategories, updatedAt) {
  const meta = categoryMeta(name)
  const url = `${SITE}/categorie/${meta.slug}/`
  const latest = articles.slice(0, 40)
  const featured = latest.slice(0, 6)
  const rest = latest.slice(6)
  const publishedLabel = new Intl.DateTimeFormat('fr-FR', {
    day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit',
  }).format(new Date(updatedAt))

  const collectionPage = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: meta.seoTitle,
    description: meta.desc,
    url,
    inLanguage: 'fr-FR',
    isPartOf: { '@id': `${SITE}/#website` },
    lastReviewed: updatedAt,
    hasPart: {
      '@type': 'ItemList',
      numberOfItems: articles.length,
      itemListElement: latest.map((article, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        url: `${SITE}/article/${article.id}/`,
        name: article.title,
      })),
    },
  }
  const jsonLd = [collectionPage]
    .map((block) => JSON.stringify(block).replace(/</g, '\\u003c'))
    .join('</script><script type="application/ld+json">')

  const renderList = (list, emptyNote) =>
    list.length
      ? list
          .map(
            (article) => `      <li>
        <a class="item-title" href="${SITE}/article/${article.id}/">${escapeHtml(truncateTitle(article.title))}</a>
        <span class="item-meta">${escapeHtml(new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(article.date)))} · ${escapeHtml(article.source || '')}</span>
      </li>`,
          )
          .join('\n')
      : `      <li>${emptyNote}</li>`

  const chips = allCategories
    .filter((category) => category !== name)
    .map((category) => `<a class="chip" href="${SITE}/categorie/${categoryMeta(category).slug}/">${escapeHtml(category)}</a>`)
    .join('\n        ')

  return `<!doctype html>
<html lang="fr" data-theme="dark">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="color-scheme" content="dark light" />
    <title>${escapeHtml(meta.seoTitle)} — IA•News</title>
    <meta name="description" content="${escapeHtml(meta.desc)}" />
    <link rel="canonical" href="${url}" />
    <meta name="robots" content="index,follow" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="IA•News" />
    <meta property="og:locale" content="fr_FR" />
    <meta property="og:title" content="${escapeHtml(meta.seoTitle)}" />
    <meta property="og:description" content="${escapeHtml(meta.desc)}" />
    <meta property="og:url" content="${url}" />
    <meta property="og:image" content="${SITE}/images/og-cover.png" />
    <meta name="twitter:card" content="summary_large_image" />
    <link rel="icon" href="/favicon.ico" />
    <script type="application/ld+json">${jsonLd}</script>
    <style>${PAGE_CSS}
    </style>
  </head>
  <body>
    <main>
      <nav class="crumbs" aria-label="Fil d’Ariane"><a href="${SITE}/">Accueil</a> → ${escapeHtml(meta.label)}</nav>
      <p class="kicker">Rubrique · ${escapeHtml(meta.name)}</p>
      <h1>${escapeHtml(meta.label)} : actualité IA</h1>
      <p class="meta">${articles.length} articles · dernière édition ${publishedLabel}</p>
      ${featured.length ? `<h2>Sélection de la rubrique</h2>\n      <ul class="list">\n${renderList(featured)}\n      </ul>` : ''}
      ${rest.length ? `<h2>Tous les articles</h2>\n      <ul class="list">\n${renderList(rest)}\n      </ul>` : ''}
      <div class="chips">
        <a class="chip" href="${SITE}/">Toute l’actualité IA</a>
        ${chips}
      </div>
      <p class="note">Synthèses automatiques de sources publiques. Le contenu appartient à ses éditeurs ; les originaux font foi.</p>
    </main>
  </body>
</html>
`
}

// SEO statique injecté au build : canonical, Open Graph, données structurées
// schema.org, une page par article, des rubriques et un sitemap complet.
// Rien ne dépend de l'exécution JavaScript pour les robots sociaux.
function seoPlugin() {
  let snapshot = null
  try {
    snapshot = JSON.parse(readFileSync(resolve('public/feed-snapshot.json'), 'utf8'))
  } catch {
    snapshot = null
  }
  const updatedAt = snapshot?.updatedAt || new Date().toISOString()
  const allArticles = Array.isArray(snapshot?.articles) ? snapshot.articles : []
  const featured = allArticles.slice(0, 10)

  const graph = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': `${SITE}/#organization`,
        name: 'IA•News',
        url: `${SITE}/`,
        logo: `${SITE}/images/apple-touch-icon.png`,
        description: "Veille mondiale de l'intelligence artificielle, filtrée et traduite en français.",
      },
      {
        '@type': 'WebSite',
        '@id': `${SITE}/#website`,
        url: `${SITE}/`,
        name: 'IA•News',
        inLanguage: 'fr-FR',
        publisher: { '@id': `${SITE}/#organization` },
      },
      {
        '@type': 'WebPage',
        '@id': `${SITE}/#webpage`,
        url: `${SITE}/`,
        name: "IA•News — l'actualité mondiale de l'IA, en français",
        isPartOf: { '@id': `${SITE}/#website` },
        inLanguage: 'fr-FR',
        dateModified: updatedAt,
      },
      {
        '@type': 'ItemList',
        name: 'À la une',
        numberOfItems: featured.length,
        itemListElement: featured.map((article, index) => ({
          '@type': 'ListItem',
          position: index + 1,
          url: `${SITE}/article/${article.id}/`,
          name: article.title,
        })),
      },
    ],
  }

  // Rubriques réellement présentes dans l'édition courante.
  const categories = [...new Set(allArticles.map((article) => article.category).filter(Boolean))]

  // « À la une » + liens de rubriques : maillage interne de premier niveau
  // (chaque rubrique est référencée depuis l'accueil et depuis chaque article).
  const graphWithCategories = {
    ...graph,
    '@graph': [
      ...graph['@graph'].slice(0, 3),
      {
        '@type': 'ItemList',
        name: 'Rubriques',
        numberOfItems: categories.length,
        itemListElement: categories.map((category, index) => ({
          '@type': 'ListItem',
          position: index + 1,
          url: `${SITE}/categorie/${categoryMeta(category).slug}/`,
          name: category,
        })),
      },
      ...graph['@graph'].slice(3),
    ],
  }

  const jsonLdAll = JSON.stringify(graphWithCategories).replace(/</g, '\\u003c')

  const categoryLinks = categories
    .map((category) => `<a class="cat" href="${SITE}/categorie/${categoryMeta(category).slug}/">${escapeHtml(category)}</a>`)
    .join('')

  return {
    name: 'ia-news-seo',
    transformIndexHtml(html) {
      const tags = `
    <link rel="canonical" href="${SITE}/" />
    <meta property="og:url" content="${SITE}/" />
    <meta name="robots" content="index,follow,max-image-preview:large,max-snippet:-1" />
    <style>.seo-cats{display:flex;flex-wrap:wrap;gap:8px;padding:10px 16px;background:#0b0b0c;border-top:1px solid #232325}
.seo-cats a{font:600 12px/1 system-ui,sans-serif;letter-spacing:.1em;text-transform:uppercase;color:#f2f2ef;text-decoration:none;padding:7px 12px;border:1px solid #232325;border-radius:999px}
.seo-cats a:hover{color:#c6f24e;border-color:#c6f24e}</style>`
      return html
        .replace('</head>', `${tags}\n  </head>`)
        .replace(
          '</body>',
          `  <nav class="seo-cats" aria-label="Rubriques IA">\n    ${categoryLinks}\n  </nav>\n  <script type="application/ld+json">${jsonLdAll}</script>\n</body>`,
        )
    },
    generateBundle() {
      for (const article of allArticles) {
        if (!article.id) continue
        // Maillage interne : les 5 derniers autres articles de la même rubrique.
        const related = allArticles.filter(
          (other) => other.id !== article.id && other.category === article.category,
        )
        this.emitFile({
          type: 'asset',
          fileName: `article/${article.id}/index.html`,
          source: renderArticlePage(article, allArticles, related.slice(0, 5)),
        })
      }

      for (const category of categories) {
        const articles = allArticles.filter((entry) => entry.category === category)
        this.emitFile({
          type: 'asset',
          fileName: `categorie/${categoryMeta(category).slug}/index.html`,
          source: renderCategoryPage(category, articles, categories, updatedAt),
        })
      }

      const urls = [`  <url>
    <loc>${SITE}/</loc>
    <lastmod>${updatedAt}</lastmod>
    <changefreq>hourly</changefreq>
    <priority>1.0</priority>
  </url>`]
      for (const category of categories) {
        const meta = categoryMeta(category)
        urls.push(`  <url>
    <loc>${SITE}/categorie/${meta.slug}/</loc>
    <lastmod>${updatedAt}</lastmod>
    <changefreq>hourly</changefreq>
    <priority>0.8</priority>
  </url>`)
      }
      for (const article of allArticles) {
        if (!article.id) continue
        urls.push(`  <url>
    <loc>${SITE}/article/${article.id}/</loc>
    <lastmod>${article.date || updatedAt}</lastmod>
    <changefreq>daily</changefreq>
    <priority>0.7</priority>
  </url>`)
      }

      const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.join('\n')}
</urlset>
`
      const robots = `User-agent: *
Allow: /

Sitemap: ${SITE}/sitemap.xml
`
      this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: sitemap })
      this.emitFile({ type: 'asset', fileName: 'robots.txt', source: robots })
    },
  }
}

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), seoPlugin()],
  base: '/',
})
