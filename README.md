# JARVIS HQ

Bureau en direct des bots Grok d’Emmanuel. La page est statique : HTML, CSS et JavaScript, sans build. Three.js est chargé depuis un CDN. Le bureau est une pièce 3D, un étage à la fois.

Aucun code de fil, aucun nom réel obligatoire, aucun secret n’est écrit dans ce dépôt. Le navigateur parle directement à ntfy.sh.

## Adresse

Une fois GitHub Pages activé, le bureau est ici :

`https://trouveemmanuel67-eng.github.io/jarvis-hq/#CODE`

`CODE` est le nom du topic ntfy, le même que dans `https://ntfy.sh/CODE`. Il reste dans le hash de l’URL : la page le lit au chargement et ne le stocke ni dans le dépôt, ni dans `localStorage`.

Sans hash, la page demande simplement le lien privé.

Le code fait 1 à 64 caractères : lettres, chiffres, tirets et underscores.

## Activer GitHub Pages

Dans le dépôt : **Settings → Pages → Build and deployment → Deploy from a branch**. Choisir la branche `main` et le dossier **`/ (root)`**, puis **Save**.

L’adresse publique est `https://trouveemmanuel67-eng.github.io/jarvis-hq/`. La première mise en ligne peut prendre une minute.

## Mode exemple

Pour voir le bureau sans topic :

- `https://trouveemmanuel67-eng.github.io/jarvis-hq/#demo`
- ou `demo.html`, qui ouvre le même mode

Un bandeau **Exemple** indique que les noms, les statuts et les chiffres sont fictifs. Rien n’est envoyé à ntfy.

## Messages

Les bots publient sur `https://ntfy.sh/$TOPIC`. Le champ `message` de chaque événement ntfy contient le JSON du bot.

Au chargement, la page lit l’historique :

`GET https://ntfy.sh/CODE/json?poll=1&since=12h`

Puis elle reste en direct avec `EventSource` sur `https://ntfy.sh/CODE/sse`. Si le flux SSE se ferme, elle passe par le WebSocket `wss://ntfy.sh/CODE/ws`.

Les lignes qui ne sont pas du JSON valide sont ignorées. Plusieurs objets JSON peuvent tenir dans un seul message, un par ligne : ils sont fusionnés.

### Statut

```json
{"bot":"POLA","status":"working","step":"rédige un post"}
```

`status` : `working` (en cours), `done` (terminé), `idle` (en attente), `waiting_user` (attend Manu), `error` (erreur). Le dernier statut d’un bot remplace le précédent. L’heure affichée (« il y a 3 min ») est celle du message, en heure de Paris.

### Effectif

```json
{"roster":["Aria","POLA"]}
```

Le dernier message qui contient `roster` remplace la liste. Plusieurs lignes `roster` dans le même message sont réunies, sans doublon.

### Équipes

```json
{"groups":{"Aria":"Air Glow","POLA":"Famille"}}
```

Une équipe = un étage. Du rez-de-chaussée vers le haut : Famille, Perso, Air Glow, Ops, puis les autres équipes par ordre alphabétique. « Sans équipe » est tout en haut. Le numéro 1 est en bas.

### Chats

```json
{"chat":{"Aria":"grokbot://app/v1/agent?id=..."}}
```

Seuls les liens `grokbot://` deviennent un bouton **Ouvrir le chat**.

### Apparence

```json
{"looks":{"Aria":{"shape":"sphere","color":"#E5484D","accessory":"glasses"}}}
```

Formes : `sphere`, `cloud`, `rounded_square`, `star4`, `star6`, `clover`, `bubble`, `flower`, `drop`, `pill`, `triangle`, `pentagon`, `hexagon`, `cone`, `trio`.

Accessoires : `none`, `glasses`, `antenna`, `stem`, `bow`.

La couleur est un hexadécimal `#RGB` ou `#RRGGBB`. Une forme ou un accessoire inconnu est ignoré, le reste du look est conservé.

### Routines

```json
{"routines":{"bot":"JARVIS","items":[{"name":"Brief du matin","schedule":"lun–ven · 07:30","next_run":"2026-11-30T06:30:00.000Z"}]}}
```

`next_run` est une date ISO, affichée en heure de Paris. Dans un même message, les listes d’un bot sont ajoutées les unes aux autres. Un message suivant remplace les routines de ce bot.

### Conso

```json
{"type":"usage","total_used_pct":37,"resets_at":"2026-11-30T08:00:00.000Z","bots":{"Aria":4.1}}
```

`total_used_pct` est la part utilisée de la limite hebdomadaire. `resets_at` est la remise à zéro. `bots` donne la part de chaque bot. La dernière valeur reçue pour chaque clé l’emporte.

### Tâches

```json
{"tasks":{"bot":"Aria","items":[{"title":"rédige un post","status":"working"}]}}
```

`status` vaut `working` (en cours), `waiting_user` (attend Manu) ou `queued` (en file). Le dernier message pour un bot remplace toute sa liste. Au survol du personnage, ou au toucher sur mobile, une carte montre ces tâches. S’il n’y en a pas, la carte reprend l’étape du statut. Les routines du bot (nom, horaire, prochain passage) sont sur la même carte.

Les bots connus ont un avatar low-poly dans `avatars.js` (Aria, POLA, BOBY, Prometheus, APEX, JARVIS, Riri, Famille). Le mode `#demo` garde les formes génériques du message `looks`. Un nom absent de ce fichier utilise aussi `looks`.

### Vérification

```json
{"check":{"bots":["Aria","POLA"]}}
```

Affiché comme « Vérification lancée ». Le message peut être ignoré sans effet sur le bureau.

## Règles de fusion

- Dans un même message ntfy, plusieurs lignes du même format sont fusionnées.
- D’un message à l’autre, la dernière valeur d’une clé gagne.
- Statut : dernière valeur par bot.
- `roster` : la dernière liste remplace la précédente.
- `groups`, `chat`, `looks` et la conso : fusion par clé, sans effacer les clés absentes du dernier message.
- Routines : remplacement par bot.
- Tâches : remplacement par bot.

## Publier depuis un bot

Le topic reste dans l’environnement du bot, par exemple `TOPIC`. Ne le commitez pas.

```bash
curl -s \
  -d '{"bot":"POLA","status":"working","step":"rédige un post"}' \
  "https://ntfy.sh/$TOPIC"
```

Message découpé en plusieurs lignes :

```bash
printf '%s\n' \
  '{"groups":{"Aria":"Air Glow"}}' \
  '{"groups":{"POLA":"Famille"}}' \
  | curl -s --data-binary @- "https://ntfy.sh/$TOPIC"
```

## Vie privée

Le code du fil n’est pas dans le dépôt. Il transite du navigateur vers ntfy.sh, pas vers GitHub. La page ne garde pas de copie dans le stockage local.

Les tests de fusion, optionnels, se lancent avec `node --test test/hq.test.mjs`. Ils ne sont pas nécessaires pour afficher le bureau.
