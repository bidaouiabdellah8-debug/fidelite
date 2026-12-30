# Systèmes de référence étudiés et ce qu'on en reprend

Chaque choix du schéma s'appuie sur un système qui marche déjà chez de vrais commerçants.

| Référence | Ce qu'elle fait | Ce qu'on reprend | Où dans le code |
|---|---|---|---|
| [Square Loyalty](https://squareup.com/help/gb/en/article/5744) | Inscription par numéro de mobile ; programme « au montant », « à la visite », par article ou catégorie ; récompense « produit offert » ; expiration au bout de N mois avec SMS 14 jours avant | Deux modes de gain (`montant`, `visite`), récompenses = produits offerts, rappel 14 jours avant expiration | `regles_points.mode`, `rappel_expiration_jours` |
| [Square Loyalty API](https://developer.squareup.com/docs/loyalty-api/loyalty-rewards) | Une récompense passe par les états émise → utilisée ou supprimée ; les points sont réservés à la création et rendus si elle est supprimée | Cycle de vie de l'échange (`en_attente` → `valide` / `annule` / `expire`), prix figé au moment de la demande | `echanges.statut`, `echanges.prix_points` |
| [Stamp Me](https://help.stampme.com/en/articles/6204197-how-to-prevent-misuse-with-stamping-and-reward-redemptions) | Carte tampon digitale pour cafés : OTP à l'inscription, codes à usage unique, bons animés et horodatés contre les captures d'écran, délai minimum entre deux tampons, blocage d'un client ou d'un employé | Délai entre deux gains, téléphone vérifié, blocage client, QR d'échange à usage unique et limité dans le temps | `delai_entre_gains_minutes`, `clients.telephone_verifie_le`, `clients.bloque`, `echanges.expire_le` |
| [Starbucks Rewards 2026](https://about.starbucks.com/press/2026/starbucks-unveils-reimagined-loyalty-program-to-deliver-more-meaningful-value-personalization-and-engagement-to-members/) | 1 étoile par dollar ; paliers de récompenses à 25, 60, 100, 200, 300, 400 étoiles ; étoiles valables 6 mois, prolongées par chaque activité ; niveaux Green / Gold / Reserve | Catalogue en paliers (café 120, jus 150, petit-déjeuner 300), validité glissante depuis la dernière visite. Les niveaux viendront après le pilote | `recompenses.prix_points`, `cartes.derniere_visite_le`, `regles_points.validite_mois` |
| [Loyverse](https://help.loyverse.com/help/how-customer-loyalty-program) | Caisse gratuite : points = pourcentage de l'achat, 1 point = 1 unité de remise | Écarté : c'est du cashback (comme Kenz'up). Notre choix reste « points contre produits » | — |
| [Kenz'up](https://apps.apple.com/ma/app/kenzup/id1518977114) (Maroc) | Cashback 1 point = 1 DH sur un grand réseau | Notre différence : le commerçant choisit ses produits offerts et garde son programme | — |

## Semaine 2 (comptes)
- **Stamp Me** : vérification du numéro par code à usage unique pour empêcher les comptes en double ; blocage d'un client ou d'un employé → `codes_verification`, `clients.bloque`, `employes.actif`.
- **Square Loyalty** : le client s'inscrit avec son seul numéro de mobile, au moment de payer → formulaire en une étape sur la page du QR comptoir.
- **Document d'étude** (« Vol de compte client », « Téléphone du commerce volé ») : 5 essais puis 15 minutes de blocage ; session liée à l'appareil et révocable → `sessions.revoque_le`.

## Semaine 3 (gagner des points)
- **Stamp Me** : bons animés et horodatés pour qu'une capture d'écran ne serve à rien, délai minimum entre deux tampons → QR signé (HMAC) qui expire au bout de 2 minutes et se renouvelle tout seul (`src/lib/qr.ts`), `delai_entre_gains_minutes`.
- **Square Loyalty** : le caissier retrouve le client par son numéro de mobile → mode « Taper le numéro » de la caisse, pour le client sans smartphone.
- **Document d'étude** (« Comment une opération se passe en caisse ») : le serveur ne fait que scanner et taper le montant, tout est vérifié par le serveur central ; le patron annule une erreur dans la journée et le serveur la refait aussitôt.
- **Heure légale** : le Maroc est revenu définitivement à l'heure GMT le 20 septembre 2026 ([Le360](https://fr.le360.ma/societe/retour-definitif-a-lheure-gmt-dimanche-20-septembre-2026_ZI5T7JUP7VG7ZLP7KJVY3CGA3E/)). Les plafonds « du jour » utilisent le fuseau `Africa/Casablanca` de la base, jamais un décalage écrit en dur.

## Offres (appli web)
- **Étude « Offres et notifications à 100 m »** : le commerçant écrit son offre une fois avec une date de fin ; elle s'affiche dans « Mes cartes » des clients qui ont accepté. On promet « quand le client passe à proximité », jamais « à 100 m ».
- **[Fiche CNDP sur la prospection](https://www.cndp.ma/wp-content/uploads/2025/07/fiche_CNDP_Prospection_RT_fr.pdf)** : consentement préalable, refus possible à tout moment et sans frais → accord enregistré carte par carte (`cartes.accord_offres`), bouton de retrait sur chaque carte, chaque changement tracé dans `journal`.
- **[TROHET](https://trohet.app/)** (concurrent marocain) : offres et carte Wallet « À proximité » sans recevoir la position des clients. Même principe ici : la plateforme ne reçoit ni ne stocke aucune position.

## Semaine 4 (préparer la carte Wallet)
- **Étude « Offres et notifications à 100 m »** : une carte Wallet affiche un code fixe, alors que le QR de l'appli change toutes les 2 minutes. Le code fixe (`cartes.qr_fixe`) sert uniquement à gagner des points, seulement chez ce commerce, avec les mêmes plafonds ; l'échange d'une récompense gardera son QR à usage unique. Il est renouvelable s'il fuit.
- **Google Wallet et Apple Wallet** : 10 adresses au plus par carte, et c'est le téléphone qui compare sa position à celle de la boutique ([Google](https://developers.google.com/wallet/retail/loyalty-cards/use-cases/trigger-push-notifications), [Apple](https://developer.apple.com/documentation/walletpasses/showing-a-pass-on-the-lock-screen)) → le patron enregistre la position de sa boutique, arrondie à environ 1 m.

## Semaine 5 (récompenses)
- **Square Loyalty API** : une récompense passe par les états émise → utilisée ou supprimée, et son prix est figé → `echanges` (`en_attente` → `valide` / `annule` / `expire`), `echanges.prix_points` figé à la demande.
- **Stamp Me** : bons à usage unique, horodatés → QR d'échange signé, valable 5 minutes, utilisable une seule fois (verrou en base : deux serveurs qui scannent le même code, un seul sert).
- **Square Loyalty** : expiration après N mois, rappel 14 jours avant → `expirerPoints` et `cartesARappeler` (tâche de nuit `npm run taches:nuit`).
- **Starbucks Rewards 2026** : étoiles valables 6 mois, prolongées par chaque activité → l'échéance part de la dernière visite (gain ou échange).

## Semaine 6 (tableaux de bord et fraude)
- **[Square Loyalty, rapports](https://squareup.com/help/us/en/article/6467-view-your-square-loyalty-metrics)** : visites fidélité, clients inscrits, récompenses utilisées, dépenses des membres → tuiles du patron (inscrits, visites, récompenses servies, achats saisis) et visites par jour.
- **[Square, Customer insights](https://squareup.com/help/au/en/article/5418-use-customer-insights)** : clients nouveaux et clients qui reviennent → « taux de retour » (clients venus dans la période qui sont revenus un autre jour).
- **[Stamp Me, éviter les abus](https://help.stampme.com/en/articles/6204197-how-to-prevent-misuse-with-stamping-and-reward-redemptions)** : chaque tampon relié à un employé, délai entre deux tampons, suivi des récompenses → activité par employé dans les statistiques et alerte « employé très généreux ».
- **[Clover, réduire la fraude fidélité](https://blog.clover.com/how-to-reduce-loyalty-program-fraud)** et **[Paystone](https://paystone.com/blog/3-types-of-loyalty-fraud-and-how-to-prevent-them)** : fraude interne (employé qui crédite ses proches) et comptes « farmés » puis vidés → alertes « employé très généreux » et « échanges dans plusieurs commerces ».
- **Document d'étude** (« Fraude ») : plus de 3 gains par jour, gains la nuit, alerte vérifiée par une personne avant toute sanction → alertes à classer « normal » ou « fraude », aucun blocage automatique.

## Semaine 7 (Google Wallet)
- **[Google Wallet, JWT](https://developers.google.com/wallet/retail/loyalty-cards/use-cases/jwt)** : lien `https://pay.google.com/gp/v/save/<jwt>`, signé RS256 par le compte de service, `aud: "google"`, `typ: "savetowallet"`, classe et objet dans le jeton → `src/lib/google-wallet.ts`, sans dépendance.
- **[Google Wallet, notifications](https://developers.google.com/wallet/retail/loyalty-cards/use-cases/trigger-push-notifications)** : `merchantLocations` (10 par classe), distance et texte choisis par Google, position « toujours » à autoriser par le client ; messages `TEXT_AND_NOTIFY` limités à 3 par carte et par 24 h → une seule notification par offre et par carte (`wallet_notifications`), les mises à jour de solde se font sans notification.
- **[TROHET](https://trohet.app/)** et **Stamp Me** : carte Wallet avec le code de la carte et le solde, mis à jour à chaque passage → synchronisation toutes les 5 minutes, seulement si le contenu a changé (`wallet_synchro`).

## Semaine 8 (caisse hors connexion)
- **[Loyverse POS, mode hors ligne](https://help.loyverse.com/help/offline-work-of-pos)** : les tickets faits sans internet restent sur l'appareil (« non synchronisés ») et partent seuls au retour de la connexion ; remboursements et création de clients bloqués hors ligne → file d'attente de la caisse dans le stockage du téléphone, envoi automatique ; l'échange de récompense reste impossible sans réseau.
- **[Square, paiements hors ligne](https://squareup.com/help/us/en/article/7777-process-offline-payments)** : les paiements non envoyés expirent au bout de 72 h, envoi conseillé sous 24 h → ici 12 h au plus entre le scan et l'envoi, plus court car le QR du client sert de preuve de passage.
- **Stamp Me** (bons à usage unique) → chaque QR signé ne rapporte qu'une fois, même envoyé plus tard avec une autre clé.
- **[CNDP, loi 09-08](https://www.cndp.ma/)** : informer la personne (responsable, finalité, durée, droits d'accès, de rectification et d'opposition, numéro de déclaration) → page `/fr/conditions`, liée depuis l'inscription.

## Semaine 9 (finitions)
- **CNDP, loi 09-08** : droit d'accès, de rectification et d'opposition → téléchargement des données et suppression du compte depuis l'espace client, tracés dans `journal`.
- **Square Loyalty** et **Stamp Me** : affiche ou présentoir de comptoir avec le QR d'inscription → affiche imprimable générée pour chaque commerce.
- **Chrome DevTools, profil « 3G lente »** (400 ms de latence, environ 400 kbit/s) et ralentissement du processeur × 4 pour imiter un Android bon marché → mesure des pages client, inscription et caisse.

## Carte dans Apple Wallet sans abonnement (décembre 2026)
- **[Apple, créer une carte dans Cartes](https://support.apple.com/fr-fr/127821)** (iOS 27) : l'iPhone crée une carte à partir d'une capture d'écran d'un QR (iPhone 15 Pro ou plus récent, Apple Intelligence) ou à la main ; les codes qui changent ne conviennent pas → page `/fr/moi/apple/{id}` avec le code fixe.
- **[Six Colors](https://sixcolors.com/post/2026/08/add-your-own-stuff-to-apple-wallet/)** : à la main, « Add Code » scanne le code avec l'appareil photo, sans Apple Intelligence → explication pour les autres iPhone.

## Carte de base « Zellige » (décembre 2026)
- **[Google Wallet, règles de marque](https://developers.google.com/wallet/retail/loyalty-cards/resources/brand-guidelines)** : logo carré d'au moins 660 px, affiché dans un rond, avec une marge de 15 % ; image principale conseillée de 1032 × 812 px, sans texte → logo préparé en 660 px sur fond blanc, image `/api/zellige/…`.
- **[Google Wallet, LoyaltyObject](https://developers.google.com/wallet/reference/rest/v1/loyaltyobject)** : `heroImage` propre à chaque carte → les carreaux suivent le solde du client.

## Ce qui n'est pas repris (et pourquoi)
- **[WalletWallet](https://www.walletwallet.dev/terms/)** (cartes Apple signées par un tiers) : l'offre gratuite est réservée à un usage personnel et non commercial (article 5.2) ; pour un commerce, il faut l'essai de 7 jours ou la formule à 39 $ par mois, plus chère que le compte Apple Developer (99 $ par an).
- **Réserver les points dès la demande d'échange (Square)** : le doc d'étude retire les points seulement au scan du serveur. On garde ce choix : si le client ne se présente pas, rien n'est bloqué. La double dépense est empêchée par la base (solde jamais négatif, test « deux échanges simultanés »).
- **Matériel NFC (StampPod de Stamp Me)** : coût et logistique trop lourds pour un pilote ; un QR signé suffit.
