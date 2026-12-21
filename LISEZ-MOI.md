# Dreamheirs en ligne (prototype)

Ce dossier contient le jeu et son serveur de match.

- `public/index.html` : le jeu (le même que le prototype, avec le bouton « Jouer en ligne »).
- `server.js` : le serveur. Il fait tourner les matchs, décide de tout (anti-triche) et n'envoie à chaque équipe que ce qu'elle a le droit de voir.
- `package.json` : la liste des outils nécessaires (Node.js 18 ou plus, et la bibliothèque `ws`).

## Comment ça marche

1. Un joueur appuie sur « Jouer en ligne » : il entre dans la file d'attente.
2. Dès que 6 joueurs attendent, un match 3 contre 3 commence. Après 8 secondes d'attente, le match démarre quand même et les places vides sont tenues par des bots.
3. Le serveur calcule le match 30 fois par seconde et envoie l'état à chaque joueur 15 fois par seconde.

## Mettre en ligne sur Render (gratuit pour tester)

1. Créer un compte sur github.com et y déposer ce dossier (sans le dossier `node_modules`).
2. Créer un compte sur render.com, puis « New » > « Web Service » et choisir le dépôt GitHub.
3. Réglages : Build Command `npm install`, Start Command `npm start`, offre « Free ».
4. Render donne une adresse du type `https://dreamheirs.onrender.com` : c'est l'adresse du jeu à partager.

L'offre gratuite de Render met le serveur en veille après 15 minutes sans joueur : la première connexion prend alors environ une minute. Pour un vrai lancement, il faudra une offre payante (environ 7 $ par mois au départ).

## Tester sur son ordinateur

```
npm install
npm start
```

Puis ouvrir `http://localhost:3000` dans deux onglets et appuyer sur « Jouer en ligne » dans chacun.

## Vérifier que le serveur tourne

L'adresse `/sante` (par exemple `https://dreamheirs.onrender.com/sante`) indique le nombre de matchs en cours et de joueurs en attente.
