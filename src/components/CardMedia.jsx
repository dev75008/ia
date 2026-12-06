import { memo, useState } from 'react'

function CardMedia({ image, title, translated, lang, eager = false }) {
  const [broken, setBroken] = useState(false)
  const show = Boolean(image) && !broken
  // Une carte non traduite s'affiche dans sa langue : le dire, plutôt que de
  // laisser croire à un texte français.
  const native = !translated && lang && !/^fr/i.test(lang)

  return (
    <div className={`card-media${show ? '' : ' is-fallback'}`}>
      {show ? (
        <img
          src={image}
          alt=""
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          fetchPriority={eager ? 'high' : 'auto'}
          referrerPolicy="no-referrer"
          onError={() => setBroken(true)}
        />
      ) : (
        <span className="media-glyph" aria-hidden="true">{title.slice(0, 1)}</span>
      )}
      {translated ? <span className="lang-flag">traduit</span> : null}
      {native ? <span className="lang-flag is-original" title="Article non traduit : publié dans sa langue d’origine">{lang}</span> : null}
    </div>
  )
}

export default memo(CardMedia)
