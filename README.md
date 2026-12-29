# Contrôle des frais BSL Portage

Page web qui vérifie les notes de frais des portés à partir d'un fichier Excel ou CSV.

- **Contrôle** : lignes à vérifier, alertes par consultant, validation, export Excel.
- **Règles** : contrôles de base (seuils modifiables) et règles écrites en français, traduites puis montrées avant d'être appliquées.
- **Fichiers** : import des frais et du CA mensuel, sauvegarde.

## Données

Ce dépôt est **public** : n'y déposer aucun fichier de frais.
Les fichiers sont lus dans le navigateur et gardés dans IndexedDB. La page n'a pas le droit d'envoyer de données (`connect-src 'none'`).

## Code

| Fichier | Rôle |
|---|---|
| `js/moteur.js` | contrôles et lecture des règles écrites |
| `js/import.js` | lecture Excel/CSV, repérage des colonnes |
| `js/app.js` | écrans et enregistrement |
| `js/exemple.js` | données inventées |
| `vendor/` | SheetJS 0.20.3 |

Les contrôles de base reprennent ceux de l'espace HT Portage (`espace-frais-admin.js`).

Tests : `node test/test.js`. Aucune étape de construction : GitHub Pages sert le dossier tel quel.
