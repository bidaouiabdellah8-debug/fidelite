/**
 * Schéma de la base (semaine 1).
 *
 * Règle d'or (doc d'étude, section « Base de données ») : le solde n'est jamais
 * modifié directement. Chaque gain / échange / annulation / bonus / expiration
 * est une ligne de `mouvements` ; `cartes.solde` n'est qu'un cache, tenu à jour
 * par un trigger PostgreSQL (voir drizzle/0001_registre.sql).
 *
 * Références utilisées pour les choix :
 * - Square Loyalty : règles « au montant » ou « à la visite », récompenses
 *   « produit offert », statut de récompense émis / utilisé / supprimé,
 *   rappel SMS 14 jours avant expiration.
 * - Stamp Me : délai minimum entre deux gains, vérification du numéro par OTP,
 *   blocage d'un client ou d'un employé.
 * - Starbucks Rewards (2026) : validité glissante (prolongée par chaque visite).
 */
import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  bigserial,
  boolean,
  check,
  customType,
  doublePrecision,
  index,
  inet,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
  date,
} from "drizzle-orm/pg-core";

const bytea = customType<{ data: Buffer }>({ dataType: () => "bytea" });

// ---------- Énumérations ----------

export const langueEnum = pgEnum("langue", ["fr", "ar"]);
export const typeCommerceEnum = pgEnum("type_commerce", [
  "cafe",
  "boulangerie",
  "coiffeur",
  "snack",
  "lavage_auto",
  "restaurant",
  "boutique",
  "autre",
]);
export const formuleEnum = pgEnum("formule", ["decouverte", "standard", "pro"]);
export const statutCommercantEnum = pgEnum("statut_commercant", [
  "essai",
  "actif",
  "suspendu",
]);
export const roleEmployeEnum = pgEnum("role_employe", ["patron", "serveur"]);
/** « montant » = 1 pt par DH (défaut du doc) ; « visite » = carte tampon digitale (Square, Stamp Me). */
export const modeGainEnum = pgEnum("mode_gain", ["montant", "visite"]);
export const typeMouvementEnum = pgEnum("type_mouvement", [
  "gain",
  "echange",
  "annulation",
  "bonus",
  "expiration",
  "ajustement",
]);
export const statutEchangeEnum = pgEnum("statut_echange", [
  "en_attente",
  "valide",
  "annule",
  "expire",
]);
export const statutPaiementEnum = pgEnum("statut_paiement", [
  "gratuit",
  "en_attente",
  "paye",
  "en_retard",
]);

const horodatage = () =>
  timestamp({ withTimezone: true }).notNull().defaultNow();

// ---------- Tables ----------

/** Une personne, valable chez tous les commerçants. */
export const clients = pgTable("clients", {
  id: uuid().primaryKey().defaultRandom(),
  /** Format E.164, ex. +212612345678 */
  telephone: varchar({ length: 16 }).notNull().unique(),
  prenom: varchar({ length: 80 }),
  langue: langueEnum().notNull().default("fr"),
  /** Loi 09-08 : consentement explicite et daté pour la prospection. */
  accordMarketing: boolean().notNull().default(false),
  accordMarketingLe: timestamp({ withTimezone: true }),
  telephoneVerifieLe: timestamp({ withTimezone: true }),
  bloque: boolean().notNull().default(false),
  inscritLe: horodatage(),
  /** Droit à l'effacement : on anonymise au lieu de casser le registre. */
  supprimeLe: timestamp({ withTimezone: true }),
});

/** Un commerce abonné. */
export const commercants = pgTable("commercants", {
  id: uuid().primaryKey().defaultRandom(),
  nom: varchar({ length: 120 }).notNull(),
  /** Partie d'URL publique : /c/cafe-atlas (page d'inscription du QR comptoir). */
  slug: varchar({ length: 80 }).notNull().unique(),
  ville: varchar({ length: 80 }).notNull(),
  quartier: varchar({ length: 80 }),
  type: typeCommerceEnum().notNull().default("cafe"),
  formule: formuleEnum().notNull().default("decouverte"),
  statut: statutCommercantEnum().notNull().default("essai"),
  telephoneContact: varchar({ length: 16 }),
  /** Couleur de la carte, parmi celles de src/lib/zellige.ts. */
  couleur: varchar({ length: 20 }).notNull().default("emeraude"),
  /** Empreinte du logo (voir `logos_commerces`) ; vide : la carte montre les initiales. */
  logoVersion: varchar({ length: 16 }),
  creeLe: horodatage(),
});

/** Logo d'un commerce, à part pour ne pas charger l'image avec chaque lecture du commerce. */
export const logosCommerces = pgTable("logos_commerces", {
  commercantId: uuid().primaryKey().references(() => commercants.id, { onDelete: "cascade" }),
  /** PNG 660 × 660 (Google Wallet). */
  image: bytea().notNull(),
  /** PNG 144 × 144 (application). */
  vignette: bytea().notNull(),
  modifieLe: timestamp({ withTimezone: true }).notNull(),
});

/** Une adresse d'un commerçant (plusieurs boutiques possibles). */
export const boutiques = pgTable(
  "boutiques",
  {
    id: uuid().primaryKey().defaultRandom(),
    commercantId: uuid()
      .notNull()
      .references(() => commercants.id, { onDelete: "restrict" }),
    nom: varchar({ length: 120 }),
    adresse: text(),
    latitude: doublePrecision(),
    longitude: doublePrecision(),
    active: boolean().notNull().default(true),
    creeLe: horodatage(),
  },
  (t) => [index().on(t.commercantId)],
);

/** Savoir qui a donné chaque point. */
export const employes = pgTable(
  "employes",
  {
    id: uuid().primaryKey().defaultRandom(),
    boutiqueId: uuid()
      .notNull()
      .references(() => boutiques.id, { onDelete: "restrict" }),
    nom: varchar({ length: 80 }).notNull(),
    /** Jamais le PIN en clair : hachage scrypt (voir src/lib/pin.ts). */
    pinHash: text().notNull(),
    role: roleEmployeEnum().notNull().default("serveur"),
    actif: boolean().notNull().default(true),
    creeLe: horodatage(),
  },
  (t) => [index().on(t.boutiqueId)],
);

/** Les réglages de chaque commerce (une ligne par commerçant). */
export const reglesPoints = pgTable(
  "regles_points",
  {
    commercantId: uuid()
      .primaryKey()
      .references(() => commercants.id, { onDelete: "cascade" }),
    mode: modeGainEnum().notNull().default("montant"),
    /** Mode « montant » : points gagnés par dirham (doc : 1). */
    pointsParDirham: numeric({ precision: 6, scale: 2 }).notNull().default("1"),
    /** Mode « visite » : points (tampons) par passage. */
    pointsParVisite: integer().notNull().default(1),
    /** Pas de points sous ce montant (doc : 5 DH). */
    minimumAchatDh: numeric({ precision: 10, scale: 2 }).notNull().default("5"),
    /** Plafond de montant par ticket (anti « montant gonflé »). */
    plafondTicketDh: numeric({ precision: 10, scale: 2 }).notNull().default("500"),
    /** Plafond de points gagnés par carte et par jour. */
    plafondPointsJour: integer().notNull().default(500),
    /** Délai minimum entre deux gains d'une même carte (Stamp Me, doc : 10 min). */
    delaiEntreGainsMinutes: integer().notNull().default(10),
    /** Points perdus après N mois sans visite (doc : 6 à 12 mois ; Starbucks : 6). */
    validiteMois: integer().notNull().default(12),
    /** Rappel N jours avant expiration (Square : 14 jours). */
    rappelExpirationJours: integer().notNull().default(14),
    bonusBienvenue: integer().notNull().default(20),
    misAJourLe: horodatage(),
  },
  (t) => [
    check("regles_positives", sql`${t.pointsParDirham} > 0 AND ${t.pointsParVisite} > 0 AND ${t.validiteMois} > 0`),
  ],
);

/** Le catalogue de produits offerts. */
export const recompenses = pgTable(
  "recompenses",
  {
    id: uuid().primaryKey().defaultRandom(),
    commercantId: uuid()
      .notNull()
      .references(() => commercants.id, { onDelete: "restrict" }),
    nom: varchar({ length: 120 }).notNull(),
    nomAr: varchar({ length: 120 }),
    photoUrl: text(),
    prixPoints: integer().notNull(),
    actif: boolean().notNull().default(true),
    /** Facultatif : null = illimité. */
    stock: integer(),
    creeLe: horodatage(),
  },
  (t) => [
    index().on(t.commercantId),
    check("prix_positif", sql`${t.prixPoints} > 0`),
  ],
);

/** Un client chez un commerçant. Le solde est un cache recalculable. */
export const cartes = pgTable(
  "cartes",
  {
    id: uuid().primaryKey().defaultRandom(),
    clientId: uuid()
      .notNull()
      .references(() => clients.id, { onDelete: "restrict" }),
    commercantId: uuid()
      .notNull()
      .references(() => commercants.id, { onDelete: "restrict" }),
    /** Mis à jour uniquement par le trigger sur `mouvements`. */
    solde: integer().notNull().default(0),
    derniereVisiteLe: timestamp({ withTimezone: true }),
    /**
     * Accord pour recevoir les offres DE CE commerce (loi 09-08 : consentement
     * préalable, retirable à tout moment). La case du formulaire dit « ce commerce » :
     * l'accord se donne donc carte par carte, jamais pour tous les commerces.
     */
    accordOffres: boolean().notNull().default(false),
    /** Date du dernier changement d'accord (preuve ; l'historique complet est dans `journal`). */
    accordOffresLe: timestamp({ withTimezone: true }),
    /**
     * Code fixe de la future carte Wallet (une carte Wallet ne peut pas afficher un
     * QR qui change toutes les 2 minutes). Il ne sert qu'à GAGNER des points, et
     * seulement chez ce commerce, avec les mêmes plafonds ; l'échange d'une
     * récompense garde son QR à usage unique. Renouvelable s'il fuit.
     */
    qrFixe: varchar({ length: 40 }).unique(),
    /** Semaine 7 : le client a demandé le lien « Ajouter à Google Wallet » (la carte est alors synchronisée). */
    walletDemandeeLe: timestamp({ withTimezone: true }),
    creeLe: horodatage(),
  },
  (t) => [
    uniqueIndex().on(t.clientId, t.commercantId),
    index().on(t.commercantId),
    check("solde_non_negatif", sql`${t.solde} >= 0`),
  ],
);

/** Le registre : on ajoute, on n'efface jamais (trigger d'interdiction). */
export const mouvements = pgTable(
  "mouvements",
  {
    id: bigserial({ mode: "number" }).primaryKey(),
    carteId: uuid()
      .notNull()
      .references(() => cartes.id, { onDelete: "restrict" }),
    type: typeMouvementEnum().notNull(),
    /** + pour gain/bonus, − pour échange/expiration ; annulation = inverse du mouvement annulé. */
    points: integer().notNull(),
    montantDh: numeric({ precision: 10, scale: 2 }),
    employeId: uuid().references(() => employes.id, { onDelete: "restrict" }),
    boutiqueId: uuid().references(() => boutiques.id, { onDelete: "restrict" }),
    /** Pour une annulation : le mouvement annulé. */
    annuleMouvementId: bigint({ mode: "number" }).references((): AnyPgColumn => mouvements.id),
    echangeId: uuid().references(() => echanges.id),
    /** Clé unique envoyée par l'appareil : un achat n'est jamais compté deux fois. */
    cleUnique: varchar({ length: 64 }).notNull().unique(),
    /**
     * Semaine 8 : empreinte SHA-256 du QR signé du client. Un QR ne rapporte qu'une
     * fois, sauf si ce gain est annulé (le serveur refait alors la saisie avec le même QR).
     */
    jetonQr: varchar({ length: 64 }),
    note: text(),
    creeLe: horodatage(),
  },
  (t) => [
    index().on(t.carteId, t.creeLe),
    index().on(t.employeId, t.creeLe),
    index().on(t.jetonQr),
    uniqueIndex("mouvements_une_annulation_par_mouvement")
      .on(t.annuleMouvementId)
      .where(sql`${t.annuleMouvementId} IS NOT NULL`),
    check("points_non_nuls", sql`${t.points} <> 0`),
    check(
      "signe_coherent",
      sql`(${t.type} IN ('gain','bonus') AND ${t.points} > 0)
       OR (${t.type} IN ('echange','expiration') AND ${t.points} < 0)
       OR ${t.type} IN ('annulation','ajustement')`,
    ),
  ],
);

/** Le suivi de chaque produit offert. */
export const echanges = pgTable(
  "echanges",
  {
    id: uuid().primaryKey().defaultRandom(),
    carteId: uuid()
      .notNull()
      .references(() => cartes.id, { onDelete: "restrict" }),
    recompenseId: uuid()
      .notNull()
      .references(() => recompenses.id, { onDelete: "restrict" }),
    /** Prix figé au moment de la demande. */
    prixPoints: integer().notNull(),
    statut: statutEchangeEnum().notNull().default("en_attente"),
    /** Code pour le client sans smartphone (dicté au serveur). */
    codeConfirmation: varchar({ length: 8 }),
    /** QR d'échange valable 5 minutes. */
    expireLe: timestamp({ withTimezone: true }).notNull(),
    valideParEmployeId: uuid().references(() => employes.id),
    valideLe: timestamp({ withTimezone: true }),
    creeLe: horodatage(),
  },
  (t) => [index().on(t.carteId), index().on(t.statut, t.expireLe)],
);

/** La facturation. */
export const abonnements = pgTable(
  "abonnements",
  {
    id: uuid().primaryKey().defaultRandom(),
    commercantId: uuid()
      .notNull()
      .references(() => commercants.id, { onDelete: "restrict" }),
    formule: formuleEnum().notNull(),
    debut: date().notNull(),
    fin: date(),
    montantDh: numeric({ precision: 10, scale: 2 }).notNull().default("0"),
    statutPaiement: statutPaiementEnum().notNull().default("en_attente"),
    creeLe: horodatage(),
  },
  (t) => [index().on(t.commercantId)],
);

/** Trace de toutes les actions sensibles (append-only, comme `mouvements`). */
export const journal = pgTable(
  "journal",
  {
    id: bigserial({ mode: "number" }).primaryKey(),
    /** ex. "employe:<uuid>", "admin:abdo", "client:<uuid>", "systeme" */
    acteur: varchar({ length: 80 }).notNull(),
    action: varchar({ length: 80 }).notNull(),
    cible: varchar({ length: 120 }),
    details: jsonb(),
    adresseIp: inet(),
    appareil: text(),
    creeLe: horodatage(),
  },
  (t) => [index().on(t.creeLe), index().on(t.acteur)],
);

// ---------- Semaine 2 : comptes ----------

export const canalCodeEnum = pgEnum("canal_code", ["sms", "whatsapp"]);
export const typeSessionEnum = pgEnum("type_session", ["client", "employe", "admin"]);

/**
 * Codes de vérification à 6 chiffres (inscription / connexion client).
 * Le code n'est jamais stocké en clair (HMAC). 5 essais maximum, puis blocage
 * 15 minutes (doc d'étude, « Vol de compte client »).
 */
export const codesVerification = pgTable(
  "codes_verification",
  {
    id: uuid().primaryKey().defaultRandom(),
    telephone: varchar({ length: 16 }).notNull(),
    codeHash: varchar({ length: 64 }).notNull(),
    canal: canalCodeEnum().notNull().default("sms"),
    essais: integer().notNull().default(0),
    expireLe: timestamp({ withTimezone: true }).notNull(),
    utiliseLe: timestamp({ withTimezone: true }),
    adresseIp: inet(),
    creeLe: horodatage(),
  },
  (t) => [index().on(t.telephone, t.creeLe)],
);

/**
 * Sessions côté serveur : le navigateur ne garde qu'un jeton aléatoire
 * (cookie httpOnly) dont on stocke le hachage SHA-256. Une session employé est
 * liée à un appareil et peut être révoquée à distance (téléphone du commerce volé).
 */
export const sessions = pgTable(
  "sessions",
  {
    id: uuid().primaryKey().defaultRandom(),
    jetonHash: varchar({ length: 64 }).notNull().unique(),
    type: typeSessionEnum().notNull(),
    clientId: uuid().references(() => clients.id, { onDelete: "cascade" }),
    employeId: uuid().references(() => employes.id, { onDelete: "cascade" }),
    administrateurId: uuid().references((): AnyPgColumn => administrateurs.id, { onDelete: "cascade" }),
    appareil: text(),
    adresseIp: inet(),
    expireLe: timestamp({ withTimezone: true }).notNull(),
    revoqueLe: timestamp({ withTimezone: true }),
    derniereActiviteLe: horodatage(),
    creeLe: horodatage(),
  },
  (t) => [
    index().on(t.clientId),
    index().on(t.employeId),
    // « ::text » : la valeur 'admin' est ajoutée à l'énumération dans la même
    // migration, et PostgreSQL refuse de l'utiliser avant la fin de la transaction.
    check(
      "session_un_titulaire",
      sql`(${t.type} = 'client' AND ${t.clientId} IS NOT NULL AND ${t.employeId} IS NULL AND ${t.administrateurId} IS NULL)
       OR (${t.type} = 'employe' AND ${t.employeId} IS NOT NULL AND ${t.clientId} IS NULL AND ${t.administrateurId} IS NULL)
       OR (${t.type}::text = 'admin' AND ${t.administrateurId} IS NOT NULL AND ${t.clientId} IS NULL AND ${t.employeId} IS NULL)`,
    ),
  ],
);

/** Échecs de connexion par PIN, pour bloquer les essais en série sur un commerce. */
export const echecsPin = pgTable(
  "echecs_pin",
  {
    id: bigserial({ mode: "number" }).primaryKey(),
    commercantId: uuid()
      .notNull()
      .references(() => commercants.id, { onDelete: "cascade" }),
    adresseIp: inet(),
    creeLe: horodatage(),
  },
  (t) => [index().on(t.commercantId, t.creeLe)],
);

// ---------- Offres (après la semaine 3) ----------

/**
 * Une offre écrite une fois par le patron, avec une date de fin. Elle s'affiche
 * dans « Mes cartes » des clients qui ont accepté les offres de ce commerce
 * (et plus tard sur leur carte Google Wallet).
 */
export const offres = pgTable(
  "offres",
  {
    id: uuid().primaryKey().defaultRandom(),
    commercantId: uuid()
      .notNull()
      .references(() => commercants.id, { onDelete: "restrict" }),
    titre: varchar({ length: 60 }).notNull(),
    titreAr: varchar({ length: 60 }),
    details: varchar({ length: 280 }),
    detailsAr: varchar({ length: 280 }),
    debutLe: timestamp({ withTimezone: true }).notNull(),
    finLe: timestamp({ withTimezone: true }).notNull(),
    creeParEmployeId: uuid().references(() => employes.id, { onDelete: "restrict" }),
    /** Retirée avant la fin par le patron. */
    retireeLe: timestamp({ withTimezone: true }),
    creeLe: horodatage(),
  },
  (t) => [
    index().on(t.commercantId, t.finLe),
    check("offre_dates", sql`${t.finLe} > ${t.debutLe}`),
  ],
);

// ---------- Semaine 6 : console administrateur et alertes de fraude ----------

/**
 * Les personnes qui gèrent la plateforme (Abdo). Connexion par identifiant et
 * mot de passe (scrypt), créées en ligne de commande : `npm run admin:creer`.
 */
export const administrateurs = pgTable("administrateurs", {
  id: uuid().primaryKey().defaultRandom(),
  identifiant: varchar({ length: 40 }).notNull().unique(),
  nom: varchar({ length: 80 }).notNull(),
  motDePasseHash: text().notNull(),
  actif: boolean().notNull().default(true),
  creeLe: horodatage(),
});

export const typeAlerteEnum = pgEnum("type_alerte", [
  /** Plus de 3 gains le même jour pour une carte (doc d'étude, « Fraude »). */
  "gains_repetes",
  /** Un employé qui donne beaucoup plus de points que ses collègues. */
  "employe_genereux",
  /** Gains en pleine nuit (0 h à 5 h, heure du Maroc). */
  "gain_nuit",
  /** Un client qui échange des récompenses dans plusieurs commerces en peu de temps. */
  "echanges_multi_commerces",
]);

/** Alertes de fraude, calculées chaque nuit, à vérifier dans la console. */
export const alertes = pgTable(
  "alertes",
  {
    id: uuid().primaryKey().defaultRandom(),
    type: typeAlerteEnum().notNull(),
    commercantId: uuid().references(() => commercants.id, { onDelete: "cascade" }),
    carteId: uuid().references(() => cartes.id, { onDelete: "cascade" }),
    clientId: uuid().references(() => clients.id, { onDelete: "cascade" }),
    employeId: uuid().references(() => employes.id, { onDelete: "cascade" }),
    /** Jour concerné (heure du Maroc). */
    jour: date().notNull(),
    details: jsonb().notNull(),
    /** Une seule alerte par règle, cible et jour, même si la détection tourne deux fois. */
    cle: varchar({ length: 160 }).notNull().unique(),
    traiteeLe: timestamp({ withTimezone: true }),
    traiteeParId: uuid().references(() => administrateurs.id, { onDelete: "set null" }),
    /** « fraude » ou « normal » : ce que l'administrateur a conclu. */
    conclusion: varchar({ length: 20 }),
    creeLe: horodatage(),
  },
  (t) => [index().on(t.traiteeLe, t.creeLe), index().on(t.commercantId)],
);

// ---------- Semaine 7 : Google Wallet ----------

/**
 * Dernier état envoyé à Google pour chaque classe (commerce) et objet (carte) :
 * on n'appelle l'API que si le contenu a changé (solde, offres, positions).
 */
export const walletSynchro = pgTable("wallet_synchro", {
  /** Identifiant Google : « <issuer>.commerce-<uuid> » ou « <issuer>.carte-<uuid> ». */
  ressource: varchar({ length: 200 }).primaryKey(),
  empreinte: varchar({ length: 64 }).notNull(),
  synchroLe: horodatage(),
});

/** Une notification par offre et par carte, au plus (Google limite à 3 par carte et par 24 h). */
export const walletNotifications = pgTable(
  "wallet_notifications",
  {
    id: bigserial({ mode: "number" }).primaryKey(),
    carteId: uuid().notNull().references(() => cartes.id, { onDelete: "cascade" }),
    offreId: uuid().notNull().references(() => offres.id, { onDelete: "cascade" }),
    envoyeeLe: horodatage(),
  },
  (t) => [uniqueIndex().on(t.carteId, t.offreId)],
);
