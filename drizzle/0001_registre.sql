-- Registre des points : garanties au niveau de la base de données.
-- Même si un bug ou un accès direct à la base essaie de tricher, PostgreSQL refuse.

-- 1) Le registre est en ajout seul : ni modification ni suppression.
CREATE OR REPLACE FUNCTION interdire_modification() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'La table % est en ajout seul (registre) : % interdit', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER mouvements_ajout_seul
  BEFORE UPDATE OR DELETE ON mouvements
  FOR EACH ROW EXECUTE FUNCTION interdire_modification();
--> statement-breakpoint
CREATE TRIGGER mouvements_pas_de_truncate
  BEFORE TRUNCATE ON mouvements
  FOR EACH STATEMENT EXECUTE FUNCTION interdire_modification();
--> statement-breakpoint
CREATE TRIGGER journal_ajout_seul
  BEFORE UPDATE OR DELETE ON journal
  FOR EACH ROW EXECUTE FUNCTION interdire_modification();
--> statement-breakpoint

-- 2) Le solde en cache de la carte suit le registre, dans la même transaction.
--    Le CHECK solde_non_negatif sur cartes fait échouer tout mouvement qui
--    rendrait le solde négatif (pas de double dépense).
CREATE OR REPLACE FUNCTION appliquer_mouvement() RETURNS trigger AS $$
BEGIN
  UPDATE cartes
     SET solde = solde + NEW.points,
         derniere_visite_le = CASE WHEN NEW.type IN ('gain', 'echange')
                                   THEN GREATEST(COALESCE(derniere_visite_le, NEW.cree_le), NEW.cree_le)
                                   ELSE derniere_visite_le END
   WHERE id = NEW.carte_id;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER mouvements_maj_solde
  AFTER INSERT ON mouvements
  FOR EACH ROW EXECUTE FUNCTION appliquer_mouvement();
--> statement-breakpoint

-- 3) Une annulation doit viser un mouvement de la même carte et l'inverser exactement.
CREATE OR REPLACE FUNCTION verifier_annulation() RETURNS trigger AS $$
DECLARE
  origine mouvements%ROWTYPE;
BEGIN
  IF NEW.type = 'annulation' THEN
    IF NEW.annule_mouvement_id IS NULL THEN
      RAISE EXCEPTION 'Une annulation doit indiquer le mouvement annulé';
    END IF;
    SELECT * INTO origine FROM mouvements WHERE id = NEW.annule_mouvement_id;
    IF origine.carte_id IS DISTINCT FROM NEW.carte_id THEN
      RAISE EXCEPTION 'Le mouvement annulé n''appartient pas à cette carte';
    END IF;
    IF origine.type = 'annulation' THEN
      RAISE EXCEPTION 'On n''annule pas une annulation';
    END IF;
    IF NEW.points <> -origine.points THEN
      RAISE EXCEPTION 'Une annulation doit inverser exactement les points (% attendu)', -origine.points;
    END IF;
  ELSIF NEW.annule_mouvement_id IS NOT NULL THEN
    RAISE EXCEPTION 'Seule une annulation peut viser un autre mouvement';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER mouvements_verifier_annulation
  BEFORE INSERT ON mouvements
  FOR EACH ROW EXECUTE FUNCTION verifier_annulation();
--> statement-breakpoint

-- 4) Le solde ne se modifie pas à la main : seul le trigger 2 peut le changer.
CREATE OR REPLACE FUNCTION proteger_solde() RETURNS trigger AS $$
BEGIN
  IF NEW.solde IS DISTINCT FROM OLD.solde AND pg_trigger_depth() < 2 THEN
    RAISE EXCEPTION 'Le solde ne se modifie pas directement : ajoutez un mouvement';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER cartes_proteger_solde
  BEFORE UPDATE ON cartes
  FOR EACH ROW EXECUTE FUNCTION proteger_solde();
--> statement-breakpoint

-- 5) Vue de contrôle : le cache doit toujours égaler la somme du registre.
CREATE OR REPLACE VIEW controle_soldes AS
SELECT c.id AS carte_id,
       c.solde AS solde_cache,
       COALESCE(SUM(m.points), 0)::int AS solde_registre
  FROM cartes c
  LEFT JOIN mouvements m ON m.carte_id = c.id
 GROUP BY c.id, c.solde;
