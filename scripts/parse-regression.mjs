// Contrôle hors ligne du parseur. Aucun réseau : ce test doit rester fiable en CI.
// Il verrouille le cas qui cassait le site : du HTML échappé (&lt;div&gt;) dans la
// description ressortait en texte brut dans les cartes et les titres.

import { parseFeed, stripHtml } from './feed-parse.mjs'

let failures = 0

function check(name, condition, detail) {
  if (condition) {
    console.log(`✓ ${name}`)
    return
  }
  failures += 1
  console.error(`✗ ${name}${detail ? ` — ${detail}` : ''}`)
}

// 1. Balisage échappé, tel que le livre InfoQ.
const escapedDescription = stripHtml(
  "&lt;div align='right'&gt;&lt;a href='https://exemple.fr'&gt;Cliquez pour afficher le texte original&lt;/a&gt;&lt;/div&gt;",
)
check(
  'description échappée sans balise visible',
  !/[<>]/.test(escapedDescription),
  escapedDescription,
)
check(
  'texte de la description conservé',
  escapedDescription.includes('Cliquez pour afficher le texte original'),
  escapedDescription,
)

// 2. Balisage direct, avec entités typographiques : le cas courant.
const plainDescription = stripHtml('<p>L&#39;IA &amp; la robotique</p><p>en 2026</p>')
check('balisage direct retiré', plainDescription === "L'IA & la robotique en 2026", plainDescription)

// 3. Le titre suit le même chemin que la description.
const feed = `<rss><channel><item>
  <title>Un titre &lt;b&gt;gras&lt;/b&gt;</title>
  <description>&lt;p&gt;Résumé échappé&lt;/p&gt;</description>
  <link>https://exemple.fr/article</link>
  <pubDate>Fri, 04 Dec 2026 10:00:00 GMT</pubDate>
</item></channel></rss>`
const [item] = parseFeed(feed)
check('titre sans balise', item?.title === 'Un titre gras', item?.title)
check('description sans balise', item?.description === 'Résumé échappé', item?.description)
check('lien conservé', item?.link === 'https://exemple.fr/article', item?.link)

if (failures) {
  console.error(`\n${failures} contrôle(s) en échec`)
  process.exitCode = 1
} else {
  console.log('\nParseur conforme')
}
