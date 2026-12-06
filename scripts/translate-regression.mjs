// Contrôle hors ligne de la robustesse réseau de la traduction. Aucun appel
// réel : le fetch est simulé, comme dans translate-smoke.mjs.
//
// Le défaut visé : une panne transitoire (socket coupé, délai dépassé, 429 du
// point d'entrée gratuit) publiait l'article dans sa langue d'origine, sans
// deuxième chance dans la même exécution. C'est ainsi qu'un titre japonais est
// resté affiché tel quel dans l'édition.
import assert from 'node:assert/strict'
import { translateBatch } from './translate.mjs'

delete process.env.DEEPL_API_KEY
delete process.env.AZURE_TRANSLATOR_KEY
delete process.env.AZURE_TRANSLATOR_REGION

const ok = (text) =>
  new Response(JSON.stringify([[ [text, null, null, null] ]]), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })

let failures = 0
function check(name, fn) {
  try {
    fn()
    console.log(`✓ ${name}`)
  } catch (e) {
    failures += 1
    console.error(`✗ ${name} — ${e.message}`)
  }
}

const one = (title, lang = 'ja') => [{ id: '0', title, description: '', lang }]
const fast = { retryBaseMs: 5, secondPassDelayMs: 5 }
const run = (entries, fetchImpl, extra = {}) =>
  translateBatch(entries, { to: 'fr', concurrency: 1, fetchImpl, autoSave: false, ...fast, ...extra })

/* 1. Coupure réseau : fetch rejette une fois, puis répond. */
{
  let calls = 0
  const fetchImpl = async () => {
    calls += 1
    if (calls === 1) throw new TypeError('fetch failed')
    return ok('Bonjour')
  }
  const out = await run(one('こんにちは'), fetchImpl)
  check('coupure réseau réessayée', () => {
    assert.equal(calls, 2)
    assert.equal(out[0].translated, true)
    assert.equal(out[0].title, 'Bonjour')
  })
}

/* 2. Délai dépassé (AbortSignal.timeout) : même traitement. */
{
  let calls = 0
  const fetchImpl = async () => {
    calls += 1
    if (calls === 1) {
      const e = new Error('The operation was aborted due to timeout')
      e.name = 'TimeoutError'
      throw e
    }
    return ok('Bonjour')
  }
  const out = await run(one('こんにちは'), fetchImpl)
  check('délai dépassé réessayé', () => {
    assert.equal(calls, 2)
    assert.equal(out[0].translated, true)
  })
}

/* 3. 429 : deux refus puis succès, sans passer par une autre panne. */
{
  let calls = 0
  const fetchImpl = async () => {
    calls += 1
    if (calls <= 2) return new Response('slow down', { status: 429 })
    return ok('Bonjour')
  }
  const out = await run(one('こんにちは'), fetchImpl)
  check('429 réessayé jusqu’au succès', () => {
    assert.equal(calls, 3)
    assert.equal(out[0].translated, true)
  })
}

/* 4. Échec total de la première passe : la seconde rattrape. */
{
  let calls = 0
  const fetchImpl = async () => {
    calls += 1
    if (calls <= 2) return new Response('boom', { status: 500 })
    return ok('Bonjour')
  }
  const out = await run(one('こんにちは'), fetchImpl)
  check('seconde passe de traduction', () => {
    assert.equal(out[0].translated, true)
    assert.equal(out[0].title, 'Bonjour')
    assert.ok(calls > 2)
  })
}

/* 5. Panne durable : l'article reste dans sa langue, la raison est remontée. */
{
  const seen = []
  const fetchImpl = async () => new Response('nope', { status: 503 })
  const out = await run(one('こんにちは'), fetchImpl, {
    onFailure: (info) => seen.push(info),
  })
  check('panne durable signalée', () => {
    assert.equal(out[0].translated, false)
    assert.equal(out[0].title, 'こんにちは')
    assert.ok(seen.length > 0, 'aucun échec remonté')
    assert.ok(seen.every((f) => typeof f.reason === 'string' && f.reason.length > 0))
    assert.ok(seen.some((f) => f.field === 'titre'))
  })
}

/* 6. `translated` décrit le titre : une description traduite seule ne suffit pas. */
{
  const fetchImpl = async (url) => {
    const isTitle = decodeURIComponent(url).includes('こんにちは')
    if (isTitle) return new Response('nope', { status: 503 })
    return ok('Une description en français')
  }
  const out = await run([{ id: '0', title: 'こんにちは', description: '説明', lang: 'ja' }], fetchImpl)
  check('titre non traduit ⇒ translated false', () => {
    assert.equal(out[0].translated, false)
    assert.equal(out[0].title, 'こんにちは')
  })
}

/* 7. Budget épuisé : aucune requête, aucun blocage. */
{
  let calls = 0
  const fetchImpl = async () => {
    calls += 1
    return ok('Bonjour')
  }
  const out = await run(one('こんにちは'), fetchImpl, { budget: 0 })
  check('budget épuisé sans requête', () => {
    assert.equal(calls, 0)
    assert.equal(out[0].translated, false)
  })
}

/* 8. Le succès par cache reste « traduit » sans réseau. */
{
  const store = new Map()
  const cache = {
    get: (k) => store.get(k) ?? null,
    set: (k, v) => store.set(k, v),
    save: async () => {},
  }
  const first = await run(one('こんにちは'), async () => ok('Bonjour'), { cache })
  assert.equal(first[0].translated, true)
  let calls = 0
  const second = await run(one('こんにちは'), async () => {
    calls += 1
    return ok('Bonjour')
  }, { cache })
  check('cache sans second appel', () => {
    assert.equal(calls, 0)
    assert.equal(second[0].translated, true)
  })
}

if (failures) {
  console.error(`\n${failures} contrôle(s) en échec`)
  process.exitCode = 1
} else {
  console.log('\nTraduction robuste')
}
