# Contrôle des frais BSL Portage

Page web qui vérifie les notes de frais des portés à partir d'un fichier Excel ou CSV.

- **Contrôle** : lignes à vérifier, alertes par consultant, validation, export Excel.
- **Règles** : contrôles de base (seuils modifiables) et règles écrites en français, traduites puis montrées avant d'être appliquées.
- **Fichiers** : import des frais et du CA mensuel, sauvegarde.

## Accès et données

Ce dépôt est **public** : n'y déposer aucun fichier de frais.
Connexion par e-mail et mot de passe, puis code à usage unique (obligatoire). Chacun peut demander un accès ; seules les adresses acceptées (table `bsl_equipe`) entrent. L'administrateur décide dans l'onglet « Accès ».
Les données sont dans le projet Supabase `ht-portage` (tables `bsl_*`), protégées par les règles de `supabase/bsl.sql`. Les comptes sont communs avec le pilotage Mecalux.
L'adresse du site doit être autorisée dans le widget Cloudflare Turnstile.

## Code

| Fichier | Rôle |
|---|---|
| `js/moteur.js` | contrôles et lecture des règles écrites |
| `js/import.js` | lecture Excel/CSV, repérage des colonnes |
| `js/app.js` | écrans et enregistrement |
| `js/session.js`, `js/connexion.js` | session, connexion, double authentification |
| `supabase/` | tables, règles d'accès, fonction `bsl-acces` |
| `js/exemple.js` | données inventées |
| `vendor/` | SheetJS 0.20.3 |

Les contrôles de base reprennent ceux de l'espace HT Portage (`espace-frais-admin.js`).

Tests : `node test/test.js`. Aucune étape de construction : GitHub Pages sert le dossier tel quel.
