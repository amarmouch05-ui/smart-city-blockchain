# Smart City & Blockchain — Plateforme de signalements urbains

DApp de gestion des signalements urbains : un citoyen déclare un problème, la municipalité l'affecte à une équipe et fait avancer son statut, chaque étape est tracée sur la blockchain.

Stack : **Solidity + Hardhat** · **React + Vite + wagmi/viem** · **SheetJS** (import Excel/CSV) · **MetaMask**.

```
smart-city-blockchain/
├── contracts/UrbanIssueRegistry.sol     # le smart contract
├── test/UrbanIssueRegistry.test.js      # 19 tests Hardhat
├── scripts/deploy.js                    # déploie + exporte ABI/adresse vers le frontend
├── scripts/seed.js                      # 3 signalements de démo (réseau local)
├── scripts/make-samples.cjs             # régénère les fichiers Excel d'exemple
├── sample/                              # urban_issues.xlsx / .csv / _avec_erreurs.xlsx
├── docs/                                # captures d'écran (à ajouter)
└── frontend/                            # app React (3 onglets)
```

## 1. Fonctionnement

**Cycle de vie** : `Reported → Assigned → InProgress → Resolved → Closed`

| Acteur | Ce qu'il peut faire |
|---|---|
| Citoyen (tout compte) | Déclarer un signalement ; consulter tout (sans wallet) |
| Agent municipal (owner ou agent ajouté) | Affecter / réaffecter une équipe, faire avancer le statut, importer un fichier Excel |
| Owner (déployeur) | Tout ce que fait un agent + ajouter/retirer des agents (`setAgent`) |

**Smart contract `UrbanIssueRegistry`**
- `createIssue(IssueInput)` : ouvert à tous. Crée un signalement (id auto 1, 2, 3…, statut `Reported`).
- `batchCreateIssues(IssueInput[])` : import en lot (agents, max 30, atomique).
- `assignIssue(id, team, comment)` : affecte une équipe → statut `Assigned`.
- `updateStatus(id, newStatus, comment)` : avance d'**une seule étape** (`Assigned → InProgress → Resolved → Closed`). Sauts et retours arrière refusés.
- `getIssue(id)`, `getIssues(start, count)`, `getHistory(id)`, `findByCode(code)` : lectures `view`, gratuites.
- Événements : `IssueCreated`, `IssueAssigned`, `StatusUpdated`, `AgentUpdated`.
- **Historique** : chaque action ajoute une entrée `{date, adresse de l'acteur, action, statut, équipe, commentaire}`.

**Choix de conception**
- Le `issueId` du fichier Excel (ex. `CITY-2026-001`) devient `issueCode` dans le contrat : il est **unique** (anti-doublon). L'identifiant technique `id` (1, 2, 3…) est généré par le contrat.
- Si `assignedTo` est renseigné dans le fichier, le signalement est créé puis affecté dans la même transaction (2 entrées d'historique). La colonne `status` d'import doit valoir `Reported` : le suivi se fait ensuite dans l'application.
- **Aucune donnée personnelle on-chain** : `reportedBy` est un pseudonyme (« Citizen01 »). Le frontend refuse les e-mails et numéros de téléphone.
- Un lot de 10 signalements consomme ≈ 3,7 M de gas (mesuré en local) ; lots de 5/10/15 proposés.
- Aucune clé privée dans le frontend : tout est signé par MetaMask.

## 2. Prérequis
- **Node.js ≥ 18** (testé avec Node 22) — https://nodejs.org
- Extension navigateur **MetaMask** — https://metamask.io

## 3. Installation
```bash
npm install                 # contrat (Hardhat)
cd frontend && npm install  # frontend
```

## 4. Tests du contrat
```bash
npx hardhat test
```
19 tests : création, champs vides/trop longs, doublon de code, droits (citoyen/agent/owner), affectation, cycle de vie complet, transitions invalides, clôture, batch (succès, droits, vide, trop grand, atomicité), gestion des agents, lectures et pagination.

## 5. Lancer en local (3 terminaux)

**Terminal 1** — blockchain locale (laisser ouvert) :
```bash
npx hardhat node
```
**Terminal 2** — déploiement + données de démo :
```bash
npm run deploy:local
npm run seed:local        # facultatif : 3 signalements fictifs pour la démo
```
→ l'adresse du contrat s'affiche et le frontend la lit automatiquement (`frontend/src/contract/`).

**Terminal 3** — frontend :
```bash
cd frontend
npm run dev               # http://localhost:5173
```

## 6. Connecter MetaMask au réseau local

### 6.1 Ajouter le réseau
MetaMask → réseaux → **Ajouter un réseau manuellement** :

| Champ | Valeur |
|---|---|
| Nom du réseau | Hardhat Local |
| URL RPC | `http://127.0.0.1:8545` |
| ID de chaîne | `31337` |
| Symbole | `ETH` |

### 6.2 Importer des comptes de test
`npx hardhat node` affiche 20 comptes avec leurs clés privées. MetaMask → **Importer un compte** :
- **Compte #0 (owner / agent municipal)** : `0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80`
- **Compte #1 (citoyen)** : `0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d`

> ⚠️ Ces clés sont **publiques** (identiques pour tout le monde). À utiliser **uniquement** sur le réseau local, jamais avec de vrais fonds.

### 6.3 Problèmes fréquents
- **« Nonce too high »** après avoir relancé `hardhat node` : MetaMask → Paramètres → Avancé → **Effacer les données d'activité et de nonce**, puis relancez `npm run deploy:local`.
- **« Pas un agent municipal »** : vous n'êtes pas sur le compte #0 (ou un agent ajouté par `setAgent`).
- **Contrat introuvable** : après redémarrage du nœud, redéployez.

## 7. Utilisation

1. **Signalements** (public, sans wallet) : liste filtrable, clic sur une ligne → détail + **historique complet** (date, statut, équipe, commentaire, adresse de l'acteur). Lien partageable `?issue=3`.
2. **Déclarer un problème** (compte citoyen) : type, priorité, localisation, description → *Envoyer* → confirmer dans MetaMask. L'identifiant du signalement et le hash s'affichent.
3. **Municipalité** (compte #0) : sélectionner un signalement → saisir un commentaire → *Affecter l'équipe* → puis *Passer à « En cours »*, *« Résolu »*, *« Clôturé »*. Les erreurs (compte non agent, transition invalide…) sont traduites en messages lisibles.
4. **Import Excel/CSV** (onglet Municipalité) : choisir `sample/urban_issues.xlsx` → aperçu avec validation de chaque ligne **avant toute transaction** (champs obligatoires, date `AAAA-MM-JJ`, priorité, e-mail/téléphone, doublons dans le fichier **et** déjà sur la blockchain) → cocher les lignes → *Enregistrer*. `sample/urban_issues_avec_erreurs.xlsx` sert à tester la validation.

Format du fichier (1re feuille, 1re ligne = en-têtes) :
`issueId, issueType, location, description, reportDate, priority, reportedBy, assignedTo, status`
Priorités : `Low`, `Medium`, `High`, `Critical`. Régénérer les exemples : `node scripts/make-samples.cjs`.

## 8. Déployer sur Sepolia (optionnel)
1. Créez un wallet MetaMask **de test**, récupérez du SepoliaETH (faucet) et une URL RPC (Alchemy / Infura).
2. Copiez `.env.example` → `.env` et renseignez `SEPOLIA_RPC_URL` et `DEPLOYER_PRIVATE_KEY` (`.env` est ignoré par Git ; la clé reste côté Hardhat).
3. `npm run deploy:sepolia`
4. Dans MetaMask, passez sur **Sepolia** avec le compte déployeur, puis relancez le frontend.

## 9. Livrables
- **Adresse du contrat déployé** : _à compléter_ → `0x...` (local : `0x5FbDB2315678afecb367f032d93F642f64180aa3` au premier déploiement du compte #0)
- **Captures d'écran** : à placer dans `docs/` — liste des signalements, détail + historique, déclaration, affectation, changement de statut, import Excel (aperçu avec erreurs puis enregistrement), transaction MetaMask.
- **Vidéo de démonstration** — scénario suggéré (3 min) :
  1. Lancer nœud + déploiement + frontend. 2. Compte citoyen : déclarer « panne d'éclairage ». 3. Compte #0 : affecter `UrbanTeam01`, passer *En cours* → *Résolu* → *Clôturé*. 4. Onglet Signalements : montrer l'historique complet avec les adresses des acteurs. 5. Importer `urban_issues_avec_erreurs.xlsx` (montrer les erreurs) puis `urban_issues.xlsx`. 6. Montrer un refus (compte citoyen qui tente d'affecter).
