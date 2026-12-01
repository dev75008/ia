# Mesure d'audience — Cloudflare Web Analytics

La mesure passe par le beacon Cloudflare Web Analytics, chargé uniquement quand un
jeton est fourni au build. Sans jeton, aucun script de mesure n'est injecté.

## Pourquoi ce choix

Le site est hébergé sur GitHub Pages, qui ne fournit aucun journal d'accès. Le
compteur Abacus affiché en pied de page n'est qu'un entier : il compte un incrément
par navigateur et par jour et ne dit rien des pages vues, des sources ou des pays.

Cloudflare Web Analytics ne demande ni proxy DNS ni cookies. Il fonctionne donc avec
un domaine DuckDNS pointé vers GitHub Pages. Le compteur Abacus reste en place : il
n'est pas remplacé par cette intégration.

## Mise en place

1. Dans le tableau de bord Cloudflare, ouvrir **Web Analytics**, puis **Add a site**.
2. Renseigner l'hôte `actuia.duckdns.org` et choisir **JS beacon** plutôt que
   l'installation automatique par proxy.
3. Copier le jeton du beacon affiché par Cloudflare.
4. Dans le dépôt GitHub, **Settings** > **Secrets and variables** > **Actions**,
   créer le secret `CF_BEACON_TOKEN` avec ce jeton.
5. Relancer un déploiement : `gh workflow run deploy.yml`.

Le workflow transmet le secret au build sous le nom `VITE_CF_BEACON_TOKEN`. Vite
remplace la variable à la compilation, et `src/lib/analytics.js` injecte alors le
script `beacon.min.js` avec ce jeton.

## Vérification

Après déploiement, ouvrir le site, puis dans l'onglet Réseau du navigateur vérifier
deux requêtes :

- `static.cloudflareinsights.com/beacon.min.js`
- `cloudflareinsights.com/cdn-cgi/rum`

La seconde porte les pages vues. Dans Cloudflare, les premières données apparaissent
en quelques minutes.

## Ce que l'outil mesure

- Pages vues, visiteurs, pays, sources de référence, navigateurs et appareils.
- Les navigations d'une application monopage sont comptées automatiquement.
- Aucun cookie, pas de profil persistant, pas de donnée personnelle vendue.

## Ce que l'outil ne donne pas

- Pas de données rétroactives : la mesure commence au déploiement de ce code.
- Les bloqueurs de publicité et certains réglages de confidentialité réduisent le
  nombre de visites comptées ; l'écart est normal.
- Pas de suivi d'événements personnalisés : c'est une mesure de trafic, pas une
  mesure de comportement.
