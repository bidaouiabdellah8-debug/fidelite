/**
 * Semaine 6 : alertes de fraude (section « Fraude » du doc d'étude).
 *
 * Les quatre règles :
 * 1. gains_repetes : plus de 3 gains le même jour pour une carte ;
 * 2. employe_genereux : un employé qui donne au moins 3 fois plus de points que
 *    la moyenne de ses collègues sur 7 jours (comme le contrôle « par employé »
 *    de Stamp Me, qui relie chaque tampon à un employé) ;
 * 3. gain_nuit : un gain entre 0 h et 5 h, heure du Maroc ;
 * 4. echanges_multi_commerces : un client qui échange des récompenses dans
 *    3 commerces ou plus en 24 h (cartes « farmées » puis vidées).
 *
 * Une alerte n'est jamais une sanction : l'administrateur regarde, puis la
 * classe « normal » ou « fraude ». La détection peut tourner plusieurs fois :
 * la clé unique (règle + cible + jour) évite les doublons.
 */
import { and, desc, eq, isNull, isNotNull, sql } from "drizzle-orm";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import { FUSEAU } from "./points";

export const SEUILS_ALERTES = {
  gainsParJour: 3,
  facteurEmploye: 3,
  /** En dessous, l'écart entre employés n'a pas de sens (petit commerce, peu de passages). */
  gainsMinEmploye: 10,
  joursEmploye: 7,
  heureNuitFin: 5,
  commercesEchanges: 3,
};

type Nouvelle = Omit<typeof s.alertes.$inferInsert, "id" | "creeLe">;

const gainsValides = sql`
  SELECT m.*, c.commercant_id, c.client_id, (m.cree_le AT TIME ZONE ${FUSEAU}) AS heure_locale
    FROM mouvements m JOIN cartes c ON c.id = m.carte_id
   WHERE m.type = 'gain' AND NOT EXISTS (SELECT 1 FROM mouvements a WHERE a.annule_mouvement_id = m.id)`;

/**
 * Cherche les cas suspects des `jours` derniers jours (2 par défaut : la tâche de
 * nuit revoit la veille et le jour même). Renvoie le nombre de nouvelles alertes.
 */
export async function detecterAlertes(db: Db, ctx: { maintenant: Date; jours?: number }) {
  const maintenant = ctx.maintenant.toISOString();
  const depuis = sql`(${maintenant}::timestamptz - make_interval(days => ${ctx.jours ?? 2}))`;
  const S = SEUILS_ALERTES;
  const nouvelles: Nouvelle[] = [];

  const repetes = await db.execute<{ carte_id: string; commercant_id: string; client_id: string; jour: string; n: number; points: number }>(sql`
    WITH g AS (${gainsValides})
    SELECT carte_id, commercant_id, client_id, heure_locale::date::text AS jour, count(*)::int AS n, sum(points)::int AS points
      FROM g WHERE cree_le >= ${depuis}
     GROUP BY carte_id, commercant_id, client_id, heure_locale::date
    HAVING count(*) > ${S.gainsParJour}`);
  for (const r of repetes.rows) {
    nouvelles.push({
      type: "gains_repetes", commercantId: r.commercant_id, carteId: r.carte_id, clientId: r.client_id, jour: r.jour,
      details: { gains: r.n, points: r.points, seuil: S.gainsParJour }, cle: `gains_repetes:${r.carte_id}:${r.jour}`,
    });
  }

  const nuit = await db.execute<{ id: number; carte_id: string; commercant_id: string; client_id: string; employe_id: string | null; jour: string; heure: string; points: number }>(sql`
    WITH g AS (${gainsValides})
    SELECT id, carte_id, commercant_id, client_id, employe_id, heure_locale::date::text AS jour,
           to_char(heure_locale, 'HH24:MI') AS heure, points
      FROM g WHERE cree_le >= ${depuis} AND extract(hour FROM heure_locale) < ${S.heureNuitFin}`);
  for (const r of nuit.rows) {
    nouvelles.push({
      type: "gain_nuit", commercantId: r.commercant_id, carteId: r.carte_id, clientId: r.client_id, employeId: r.employe_id, jour: r.jour,
      details: { mouvementId: r.id, heure: r.heure, points: r.points }, cle: `gain_nuit:${r.id}`,
    });
  }

  const genereux = await db.execute<{ employe_id: string; commercant_id: string; nom: string; gains: number; points: number; moyenne_autres: number; jour: string }>(sql`
    WITH g AS (${gainsValides}),
         par_employe AS (
           SELECT employe_id, commercant_id, count(*)::int AS gains, sum(points)::int AS points
             FROM g WHERE employe_id IS NOT NULL
              AND cree_le >= ${maintenant}::timestamptz - make_interval(days => ${S.joursEmploye})
            GROUP BY employe_id, commercant_id),
         compare AS (
           SELECT p.*, (SELECT avg(o.points) FROM par_employe o
                         WHERE o.commercant_id = p.commercant_id AND o.employe_id <> p.employe_id) AS moyenne_autres
             FROM par_employe p)
    SELECT c.employe_id, c.commercant_id, e.nom, c.gains, c.points, round(c.moyenne_autres)::int AS moyenne_autres,
           (${maintenant}::timestamptz AT TIME ZONE ${FUSEAU})::date::text AS jour
      FROM compare c JOIN employes e ON e.id = c.employe_id
     WHERE c.moyenne_autres IS NOT NULL AND c.gains >= ${S.gainsMinEmploye}
       AND c.points >= ${S.facteurEmploye} * c.moyenne_autres`);
  for (const r of genereux.rows) {
    nouvelles.push({
      type: "employe_genereux", commercantId: r.commercant_id, employeId: r.employe_id, jour: r.jour,
      details: { employe: r.nom, gains: r.gains, points: r.points, moyenneAutres: r.moyenne_autres, jours: S.joursEmploye },
      // Une alerte par employé et par semaine glissante, pas tous les jours.
      cle: `employe_genereux:${r.employe_id}:${semaine(r.jour)}`,
    });
  }

  const multi = await db.execute<{ client_id: string; jour: string; commerces: number; echanges: number; noms: string[] }>(sql`
    SELECT ca.client_id, (max(e.valide_le) AT TIME ZONE ${FUSEAU})::date::text AS jour,
           count(DISTINCT ca.commercant_id)::int AS commerces, count(*)::int AS echanges,
           array_agg(DISTINCT co.nom) AS noms
      FROM echanges e JOIN cartes ca ON ca.id = e.carte_id JOIN commercants co ON co.id = ca.commercant_id
     WHERE e.statut = 'valide' AND e.valide_le >= ${maintenant}::timestamptz - interval '24 hours'
     GROUP BY ca.client_id
    HAVING count(DISTINCT ca.commercant_id) >= ${S.commercesEchanges}`);
  for (const r of multi.rows) {
    nouvelles.push({
      type: "echanges_multi_commerces", clientId: r.client_id, jour: r.jour,
      details: { commerces: r.commerces, echanges: r.echanges, noms: r.noms }, cle: `echanges_multi:${r.client_id}:${r.jour}`,
    });
  }

  if (!nouvelles.length) return 0;
  const ins = await db.insert(s.alertes).values(nouvelles.map((a) => ({ ...a, creeLe: ctx.maintenant })))
    .onConflictDoNothing().returning({ id: s.alertes.id });
  return ins.length;
}

/** Lundi de la semaine ISO d'un jour AAAA-MM-JJ. */
function semaine(jour: string) {
  const d = new Date(`${jour}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

export async function listerAlertes(db: Db, p: { traitees: boolean; limite?: number }) {
  return db.select({
    a: s.alertes, commerce: s.commercants.nom, employe: s.employes.nom, telephone: s.clients.telephone,
  }).from(s.alertes)
    .leftJoin(s.commercants, eq(s.commercants.id, s.alertes.commercantId))
    .leftJoin(s.employes, eq(s.employes.id, s.alertes.employeId))
    .leftJoin(s.clients, eq(s.clients.id, s.alertes.clientId))
    .where(p.traitees ? isNotNull(s.alertes.traiteeLe) : isNull(s.alertes.traiteeLe))
    .orderBy(desc(s.alertes.creeLe)).limit(p.limite ?? 100)
    .then((r) => r.map(({ a, ...x }) => ({
      id: a.id, type: a.type, jour: a.jour, details: a.details, creeLe: a.creeLe, conclusion: a.conclusion,
      commerce: x.commerce, employe: x.employe, telephone: x.telephone,
    })));
}

export async function traiterAlerte(
  db: Db, p: { alerteId: string; administrateurId: string; conclusion: "normal" | "fraude" }, ctx: { maintenant: Date },
) {
  const [a] = await db.update(s.alertes)
    .set({ traiteeLe: ctx.maintenant, traiteeParId: p.administrateurId, conclusion: p.conclusion })
    .where(and(eq(s.alertes.id, p.alerteId), isNull(s.alertes.traiteeLe))).returning();
  if (a) {
    await db.insert(s.journal).values({
      acteur: `admin:${p.administrateurId}`, action: "alerte.traitee", cible: `alerte:${a.id}`,
      details: { type: a.type, conclusion: p.conclusion }, creeLe: ctx.maintenant,
    });
  }
  return a ?? null;
}
