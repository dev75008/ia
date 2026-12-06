// Décide si un article appartient au sujet IA, et le classe dans une rubrique.
// Isolé du collecteur pour être verrouillable hors ligne, sans réseau :
// scripts/relevance-regression.mjs.

// Signaux explicites, dans toutes les langues suivies par l'édition.
// Volontairement large (labos, matériel, robotique, régulation), mais jamais
// une simple syllabe : c'est le rôle de SHORT ci-dessous.
// Les marques généralistes (谷歌, 阿里, 腾讯, 华为, 百度, 字节跳动) sont
// volontairement absentes : sur un flux tech chinois, elles annoncent aussi bien
// un lancement de téléphone qu'une levée de fonds. Seuls les noms de produits IA
// restent (豆包, 文心, 通义, 混元, 昇腾).
const STRONG = /(intelligence artificielle|artificial intelligence|ia générative|generative ai|ia agentique|agentic ai|machine learning|apprentissage automatique|apprentissage profond|deep learning|réseau(x)? de neurones|neural net|llm|modèle de langage|large language model|modèles? de fondation|foundation model|agents? intelligents?|chatgpt|openai|anthropic|mistral|gemini|llama[ -]?(?:\d|chat|coder)|meta llama|copilot|gpt-|claude|nvidia|robot|humanoïde|informatique quantique|quantum computing|semi-conducteur|puces? ia|data ?cent(er|re)|centres? de données|超智能|人工智能|生成式|大模型|大语言模型|机器学习|深度学习|智能体|多模态|算法|算力|芯片|半导体|机器人|人形机器人|自动驾驶|数据中心|英伟达|黄仁勋|昇腾|豆包|文心|通义|混元|月之暗面|智谱|商汤|科大讯飞)/i

// Formes courtes : « AI » et « IA » ne comptent que si elles sont en capitales
// et jamais collées à une lettre latine. Un \bai\b insensible à la casse
// acceptait « j'ai », « n'ai » (français) et « ai giornalisti » (italien) :
// c'est par là que le reportage du Temps sur les civils ukrainiens entrait dans
// l'édition. « l'IA » passe (l'apostrophe n'est pas une lettre), « MIA » et
// « OpenAI » non. Les idéogrammes ne sont pas des lettres latines : « AI办公 »
// reste une mention d'IA, alors qu'un \p{L} générique la rejetait.
const LATIN = '\\p{Script=Latin}\\p{Script=Cyrillic}\\p{Script=Greek}'
const SHORT = new RegExp(`(?<![${LATIN}])(?:AI|IA)(?![${LATIN}])`, 'u')

// L'italien n'écrit souvent que l'initiale en capitale (« l'Ia »). Seule cette
// graphie est admise, jamais « Ai » : « Ai nastri di partenza » est un titre
// sportif ordinaire, et la préposition « ai » est partout.
const SHORT_IT = /(?<![\p{Script=Latin}])(?:IA|Ia)(?![\p{Script=Latin}])/u

export function isRelevant(title, description = '', scope = 'tech', lang = '') {
  // Un flux déjà spécialisé IA n'a pas besoin d'être filtré article par article.
  if (scope === 'ai') return true
  const head = String(title || '')
  const body = `${head} ${description || ''}`
  // Un terme fort n'importe où dans l'article suffit : « machine learning »,
  // « Nvidia » ou « 大模型 » annoncent le sujet même en fin de résumé.
  if (STRONG.test(body)) return true
  // Un sigle seul ne suffit que dans le titre, là où le sujet est annoncé.
  // Dans un résumé, « l'IA » peut n'être qu'une incidente : c'est ainsi qu'un
  // article sur le Cyber Monday ou sur l'amigo invisible entrait dans le fil.
  if (SHORT.test(head)) return true
  return /^it/i.test(lang) && SHORT_IT.test(head)
}

const CATEGORIES = [
  ['Sécurité', /cyberattaque|cybersécurité|sécurité|vulnérabilité|piratage|deepfake|fraude|malware|faille|安全|攻击|漏洞|黑客|诈骗|深度伪造|隐私|勒索/i],
  ['Régulation', /réglement|régul|loi\b|ai act|textes?|législat|éthique|droit|commission européenne|tribunal|cnil|rgpd|procès|监管|法规|政策|法律|合规|欧盟|反垄断|诉讼|立法/i],
  ['Robotique', /robot|humanoïde|autonom|drone|robotique|véhicule autonome|机器人|人形|自动驾驶|无人机|具身|机械臂/i],
  ['Recherche', /recherche|chercheur|étude|scientifi|universit|institut|laboratoire|papier|arxiv|benchmark|entraînement|dataset|研究|论文|科学家|实验室|大学|基准|训练|数据集|开源/i],
  ['Entreprise', /entreprise|invest|startup|levée de fonds|acquisition|partenariat|déploiement|emploi|marché|bourse|valeurs?|milliards?|rachat|融资|投资|收购|上市|公司|企业|合作|营收|估值|裁员|创业/i],
  ['Modèles', /génératif|chatgpt|openai|anthropic|mistral|gemini|llama|copilot|gpt-|modèle|claude|diffusion|multimodal|fine-tun|大模型|生成式|多模态|推理|智能体|算法|文心|通义|豆包|混元/i],
  ['Matériel', /nvidia|gpu\b|tpu\b|puces?|semi-conducteur|datacenter|data center|refroidissement|arm\b|tsmc|gravure|芯片|半导体|算力|数据中心|英伟达|台积电|存储|服务器/i],
  ['Société', /société|sociétal|formation|école|éducation|santé|hôpital|art|culture|média|opinion|public|citoyen|consommateur|教育|医疗|就业|社会|文化|用户|生活/i],
]

export function categorize(text) {
  const value = String(text || '').toLowerCase()
  for (const [name, pattern] of CATEGORIES) if (pattern.test(value)) return name
  return 'Actualité'
}
