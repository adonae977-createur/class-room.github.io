# Architecture technique

> Complète `VISION.md`. Les parties « Cible » sont des propositions à valider avant d'être construites.

## État actuel (migrations 001 à 005)

- **Comptes** : `profiles` (rôle global admin / teacher / student, statut pending / active / suspended / rejected), création automatique à l'inscription, validation par un admin via `admin_set_user_access`.
- **Promotions** : `promotions`, `enrollments` (étudiant ↔ promotion), `teacher_assignments` (formateur ↔ promotion).
- **Contenus** : `courses`, `course_promotions`, `course_files` (stockage privé `course-files`), `events`.
- **Appel** : `attendance_sessions`, `attendance_records` (logique d'établissement, à retirer ou rendre optionnel).
- **Quiz** : `quizzes`, `quiz_questions`, `quiz_choices`, `quiz_answers` (illisible côté client), `quiz_attempts`, `quiz_attempt_answers`, fonctions `start_quiz_attempt`, `answer_quiz_question`, `finish_quiz_attempt`, `save_quiz`.
- **Gamification** : `xp_events`, `badges`, `user_badges`, fonction `get_my_progress`.
- **Journal** : `audit_log`.
- **Qualité** : 222 tests de sécurité (`npm run test:db`), toutes les tables en RLS.

## Cible v2 (proposition)

### Hiérarchie et rôles

- `universities` (nom, pays, ville).
- `promotions` : ajouter `university_id`, `program` (texte libre), `invite_code` (unique, renouvelable).
- `memberships` (utilisateur, promotion, rôle `student | delegate | coordinator`, statut `pending | active | rejected | left`, décidé par, décidé le) : **le rôle dépend de la promotion**. Un utilisateur a une seule adhésion étudiante active à la fois.
- `profiles` : le rôle global disparaît ; un drapeau `platform_admin` le remplace. Ajouter `handle` (pseudo unique), `honor_opt_in`, `honor_alias`.

### Contenus et réseau social

- `resources` : cours, bibliothèque, TD, TP, vidéos, anatomie, rattachées à une promotion (le modèle `courses` actuel en est l'ancêtre).
- `posts`, `comments`, `reactions`, `reports` (signalements), `moderation_actions`.
- Vues et fonctions : `honor_board(promotion)` (seulement les opt-in, avec alias), `promotion_stats(promotion, jours)` réservée au délégué et à la coordinatrice.

### Tuteur IA (phase 5)

- `tutor_conversations`, `tutor_messages`, `study_plans`, `review_items` : **lisibles uniquement par leur propriétaire**.
- `content_chunks` avec embeddings (pgvector) pour répondre à partir des cours publiés et citer les sources.
- `ai_usage` : quotas par utilisateur ; l'appel au fournisseur d'IA se fait **uniquement depuis une fonction serveur** (Edge Function), jamais depuis le navigateur.

### Règle d'or de sécurité

L'accès découle toujours d'une **adhésion active** à la promotion concernée. Toute écriture sensible passe par une fonction serveur validée. Chaque nouvelle table arrive avec ses tests de sécurité.

## Migration de l'existant

| Aujourd'hui | Demain |
|---|---|
| `profiles.role = admin` | `platform_admin = true` |
| `teacher_assignments` | `memberships` (coordinatrice) |
| `enrollments` | `memberships` (étudiant) |
| `courses` + fichiers | `resources` (type « cours ») |
| `quiz*`, `xp_events`, `badges` | conservés, rattachés aux promotions |
| appel (`attendance_*`) | retiré ou optionnel |

## Règles de travail

- Une étape = un changement testé, vérifié visuellement, puis commit et push.
- Aucune clé secrète dans le dépôt ni dans le navigateur.
- Les tests de sécurité (`npm run test:db`) doivent rester verts avant chaque push.