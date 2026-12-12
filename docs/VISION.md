# Vision du projet class-room

> Document de référence du projet. À relire et corriger par Rodrigue : toute décision importante doit être écrite ici.
> Dernière mise à jour : décembre 2026.

## En une phrase

Un **réseau social privé d'apprentissage** où les étudiants d'une même promotion, avec leur délégué et leur professeure coordinatrice, se forment ensemble pendant tout leur cursus.

## Ce que ce n'est pas

Ce n'est **pas** un logiciel de gestion d'établissement : pas d'emploi du temps officiel, pas de notes administratives, pas de dossier scolaire. L'application n'appartient à aucune université : elle est ouverte à plusieurs promotions, plusieurs universités, et vise une portée mondiale.

## Les rôles (définis par promotion)

| Rôle | Ce qu'il fait |
|---|---|
| Étudiant | S'inscrit avec un code d'invitation, apprend, partage, passe des quiz, gagne des XP. |
| Délégué | Valide les inscriptions, anime la promotion, modère avec la coordinatrice. |
| Coordinatrice | Encadre la promotion, valide les inscriptions, désigne le délégué, publie des contenus de référence. |
| Administrateur de plateforme | Équipe du projet : crée les universités, supervise, assiste la modération. |

Chaque acteur assume son rôle : c'est ce qui rend les données intéressantes (par exemple l'évolution de la classe sur les 30 derniers jours).

## Principes non négociables

1. **Privé par défaut** : seuls les membres validés d'une promotion voient ses contenus.
2. **Consentement** : le tableau d'honneur est en *opt-in* (seuls ceux qui acceptent apparaissent, pseudo possible).
3. **Espace personnel réellement privé** : le tuteur IA, le plan de révision et le suivi ne sont visibles que par l'étudiant concerné.
4. **Apprendre simplement** : peu d'écrans, un parcours clair, pas de fonctions inutiles.
5. **Contenus de santé fiables** : le tuteur IA s'appuie sur les cours publiés, cite ses sources et ne remplace jamais un professionnel.
6. **Modération** : signalement, règles de conduite, outils pour le délégué et la coordinatrice.
7. **Identité visuelle originale** : une direction artistique propre, pas un habillage générique.

## Les espaces

**Espace personnel (privé)** : tuteur IA (exercices, révisions, suivi de l'évolution), progression, badges.

**Espaces communs de la promotion** : cours, bibliothèque, travaux dirigés, travaux pratiques, vidéos, anatomie (schémas 2D/3D), immersion, chatbot, fil de la promotion, tableau d'honneur, statistiques de la promotion.

## Décisions prises

- Backend : Supabase (base de données, authentification, stockage privé, sécurité par règles RLS).
- Inscription libre, avec validation avant accès ; la validation est faite par le délégué **ou** la coordinatrice (le premier qui valide).
- Tableau d'honneur : opt-in, pseudo possible.
- Quiz : correction côté serveur, 10 XP par bonne réponse + 50 XP de bonus à 100 %, XP uniquement à la première tentative.
- Ordre de travail : fondations (universités, promotions, rôles) d'abord.

## Choix par défaut du CTO (à confirmer ou corriger)

- Rejoindre une promotion par **code d'invitation** donné par le délégué ou la coordinatrice (réseau privé, pas de liste publique).
- Au début, seul l'administrateur de plateforme crée universités et promotions ; l'ouverture libre viendra plus tard, avec vérification.
- Un étudiant a **une seule promotion active** à la fois (l'historique est conservé).
- Français d'abord, architecture prête pour d'autres langues.

## Questions ouvertes

- **Immersion** : que doit-elle être exactement (réalité virtuelle, cas cliniques interactifs, simulation) ?
- **Anatomie 3D** : source et licence des modèles ; poids des fichiers sur téléphone.
- **Tuteur IA** : fournisseur, budget mensuel, langues ; différence entre « chatbot » commun et tuteur privé.
- **Identité** : nom du produit, logo, palette, typographies, références visuelles.
- **Juridique** : protection des données (loi burkinabè, RGPD si utilisateurs européens), âge minimum, conditions d'utilisation.
- **Modération** : qui, avec quelles règles, et quelle réponse aux signalements.

## Feuille de route

| Phase | Contenu | Critère de fin |
|---|---|---|
| 0 | Vision et architecture écrites | Ces documents validés |
| 1 | Fondations : universités, promotions, adhésions, rôles par promotion, codes d'invitation, migration de l'existant | Tests de sécurité verts, inscription par code et validation fonctionnelles |
| 2 | Direction artistique puis refonte des écrans | Maquettes validées, écrans principaux refaits |
| 3 | Espace personnel, tableau d'honneur (opt-in), statistiques à 30 jours | Chaque rôle voit ses données |
| 4 | Sections communes (TD, TP, vidéos), fil social, modération | Publication, signalement et masquage opérationnels |
| 5 | Tuteur IA privé | Réponses sourcées sur les cours, limites d'usage actives |
| 6 | Anatomie 2D/3D, immersion | Selon les réponses aux questions ouvertes |
| 7 | Traduction, durcissement, mise en ligne | Hébergement, e-mails d'inscription, tests finaux |