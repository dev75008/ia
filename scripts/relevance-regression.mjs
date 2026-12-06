// Contrôle hors ligne du filtre de pertinence. Aucun réseau : doit rester
// fiable en CI. Il verrouille le défaut constaté en production — un reportage
// du Temps sur les civils ukrainiens détenus en Russie s'affichait dans une
// édition d'IA parce que « j'ai » satisfaisait le motif \bai\b.

import { isRelevant, categorize } from './relevance.mjs'

let failures = 0

function check(name, condition, detail) {
  if (condition) {
    console.log(`✓ ${name}`)
    return
  }
  failures += 1
  console.error(`✗ ${name}${detail ? ` — ${detail}` : ''}`)
}

// Titre non pertinent, résumé éventuel. Le filtre prend les deux séparément.
function reject(label, title, description = '', lang = 'fr') {
  check(`écarté · ${label}`, !isRelevant(title, description, 'tech', lang), `${title} ${description}`)
}

function accept(label, title, description = '', lang = 'fr') {
  check(`gardé · ${label}`, isRelevant(title, description, 'tech', lang), `${title} ${description}`)
}

/* --------------------------------------------------- doit être écarté */

// Le cas signalé en production : le titre contient « j'ai ».
reject(
  'le reportage du Temps sur les civils ukrainiens',
  `«Pour tenir, j'ai fait le choix de la résilience»: le calvaire des 16 000 civils ukrainiens emprisonnés en Russie`,
  `Depuis l’annexion de la Crimée en 2014, la Russie a arrêté des milliers de civils ukrainiens qu’elle détient arbitrairement.`,
)
reject(
  'le fisc vaudois',
  `«J'ai constaté une certaine opacité»: la nouvelle directrice du fisc vaudois promet de renforcer les contrôles`,
)
reject('un essai de train', `J'ai testé le nouveau train à grande vitesse`)
reject('un proverbe', `Il n'y a pas de fumée sans feu à Bâle`)
// « Ai-je » en tête de phrase ne doit pas rouvrir la porte refermée sur « j'ai ».
reject('une question en « Ai-je »', `Ai-je encore le droit de me taire ?`)
// L'italien écrit « ai » comme préposition : Repubblica Tecnologia en publie à chaque paragraphe.
reject(`l'italien « ai giornalisti »`, `Il ministro ha parlato ai giornalisti della riforma`, '', 'it')
// En italien, « Ai » en tête de titre est un titre sportif ordinaire.
reject(`l'italien « Ai nastri di partenza »`, `Ai nastri di partenza il campionato di serie A`, '', 'it')

// Faux positifs ordinaires d'un flux généraliste.
reject('une brève de carnaval', `Le carnaval de Bâle annulé pour cause de neige`)
reject('un titre de guerre', `Ukraine: l'armée russe recule dans le Donbass`)
reject('du hockey', `Résultats du championnat suisse de hockey sur glace`)
// Un sigle collé à une lettre n'est pas une mention d'IA.
reject('la « MIA »', `La MIA organise son gala annuel à Genève`)

// Un sigle cité en passant dans le résumé ne fait pas un sujet IA : c'est ainsi
// qu'un article sur le Cyber Monday ou sur l'amigo invisible entrait dans le fil.
reject(
  'le Cyber Monday, IA citée en incidente',
  `Le Cyber Monday bat tous les records aux États-Unis`,
  `D’après une récente étude, le Cyber Monday a battu tous les records. Des résultats qui montrent également le rôle de l’IA dans les achats.`,
)
reject(
  `l'amigo invisible, IA citée en incidente`,
  `Encore une année pareil : j'ai dû organiser l'amigo invisible`,
  `Ser le plus responsable du groupe finit toujours par tomber sur le même. Cette année, une IA m'a proposé des idées de cadeaux.`,
)
// En espagnol, « se llama » (s'appelle) n'est pas le modèle Llama : le nom du
// modèle n'est reconnu qu'avec un numéro ou un suffixe (Llama 4, Llama Chat).
reject(
  `l'espagnol « se llama », pas le modèle Llama`,
  `Para frenar los incendios, un pueblo de Guadalajara prueba algo inusual: una manada de nueve bisontes`,
  `El Recuenco es un pueblo donde viven 80 personas y nueve bisontes. Bienvenido (se llama así, no es que le demos la bienvenida) nació en la región.`,
  'es',
)
// Sur un flux tech chinois, une marque généraliste n'est pas un sujet IA :
// lancement de téléphone Huawei, croissance d'AliExpress.
reject(`un lancement de téléphone Huawei`, `华为Mate X8开售即火爆，以全面进化诠释“华为史上最强大折叠”`, '', 'zh')
reject(`la croissance d'AliExpress`, `超越eBay冲进前三，速卖通在欧盟关税下迎逆势增长`, '', 'zh')

/* ------------------------------------------------------- doit être gardé */

accept('un investissement dans l’IA', `Microsoft investit dans l'IA générative`)
accept('l’IA en santé', `L’IA en santé: ce que change le nouveau règlement européen`)
accept('un modèle d’OpenAI', `OpenAI dévoile un nouveau modèle de raisonnement`)
accept('les puces de Nvidia', `Nvidia bat des records de revenus grâce aux puces IA`)
accept('des agents intelligents', `Anthropic lève des fonds pour ses agents intelligents`)
accept('un LLM', `Un LLM open source dépasse les modèles fermés sur ce benchmark`)
accept('l’AI Act', `AI Act : la Commission européenne publie ses lignes directrices`)
accept('ChatGPT', `ChatGPT fête ses quatre ans`)
accept('Llama 4', `Meta ouvre Llama 4 aux développeurs européens`)
accept('un titre chinois', `人工智能大模型进入新阶段`)
accept('le sigle dans un titre français', `Me revoilà: j'ai testé l'IA de Meta`)
// Un idéogramme collé au sigle ne doit pas faire perdre l'article.
accept('un titre chinois « AI办公 »', `2027年，AI办公广告战才真正打响`, '', 'zh')
accept('un titre chinois « AI案 »', `Getty诉Stability AI案复盘`, '', 'zh')
// Les noms de produits IA restent des signaux, eux.
accept('un modèle chinois nommé', `文心一言发布新版本`, '', 'zh')
accept('une puce IA nommée', `昇腾生产级推理代码开源`, '', 'zh')
accept('un centre de données', `La Belgique contraint Google à suspendre la construction d'un data center`)
// L'italien capitalise souvent la seule initiale : « l'Ia ».
accept(`l’italien « l'Ia »`, `L’Ia entra in stalla: dal benessere degli animali alla certificazione Dop`, '', 'it')
// Un terme fort dans le résumé suffit même si le titre reste neutre.
accept(
  'un sujet IA annoncé seulement dans le résumé',
  `Le régulateur européen tranche`,
  `Le nouveau cadre encadre les modèles de langage et les agents intelligents déployés dans l’Union.`,
)

/* ------------------------------------------- un flux IA passe sans filtre */
check('flux spécialisé IA non filtré', isRelevant('Le carnaval de Bâle annulé', '', 'ai'))
check(
  'flux spécialisé IA non filtré (italien)',
  isRelevant('Il ministro ha parlato ai giornalisti', '', 'ai', 'it'),
)

/* ------------------------------------------------------------ classement */
check(
  'reportage généraliste hors rubrique IA',
  categorize(`«J'ai constaté une certaine opacité»: la nouvelle directrice du fisc vaudois promet de renforcer les contrôles`) === 'Actualité',
  categorize(`«J'ai constaté une certaine opacité»`),
)
check('modèle classé Modèles', categorize('OpenAI dévoile GPT-5') === 'Modèles')
check('puces classées Matériel', categorize('Nvidia et ses GPU en pénurie') === 'Matériel')

if (failures) {
  console.error(`\n${failures} contrôle(s) en échec`)
  process.exitCode = 1
} else {
  console.log('\nFiltre de pertinence conforme')
}
