CREATE TYPE "public"."type_alerte" AS ENUM('gains_repetes', 'employe_genereux', 'gain_nuit', 'echanges_multi_commerces');--> statement-breakpoint
ALTER TYPE "public"."type_session" ADD VALUE 'admin';--> statement-breakpoint
CREATE TABLE "administrateurs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"identifiant" varchar(40) NOT NULL,
	"nom" varchar(80) NOT NULL,
	"mot_de_passe_hash" text NOT NULL,
	"actif" boolean DEFAULT true NOT NULL,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "administrateurs_identifiant_unique" UNIQUE("identifiant")
);
--> statement-breakpoint
CREATE TABLE "alertes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"type" "type_alerte" NOT NULL,
	"commercant_id" uuid,
	"carte_id" uuid,
	"client_id" uuid,
	"employe_id" uuid,
	"jour" date NOT NULL,
	"details" jsonb NOT NULL,
	"cle" varchar(160) NOT NULL,
	"traitee_le" timestamp with time zone,
	"traitee_par_id" uuid,
	"conclusion" varchar(20),
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "alertes_cle_unique" UNIQUE("cle")
);
--> statement-breakpoint
ALTER TABLE "sessions" DROP CONSTRAINT "session_un_titulaire";--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "administrateur_id" uuid;--> statement-breakpoint
ALTER TABLE "alertes" ADD CONSTRAINT "alertes_commercant_id_commercants_id_fk" FOREIGN KEY ("commercant_id") REFERENCES "public"."commercants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "alertes" ADD CONSTRAINT "alertes_carte_id_cartes_id_fk" FOREIGN KEY ("carte_id") REFERENCES "public"."cartes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "alertes" ADD CONSTRAINT "alertes_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "alertes" ADD CONSTRAINT "alertes_employe_id_employes_id_fk" FOREIGN KEY ("employe_id") REFERENCES "public"."employes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "alertes" ADD CONSTRAINT "alertes_traitee_par_id_administrateurs_id_fk" FOREIGN KEY ("traitee_par_id") REFERENCES "public"."administrateurs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "alertes_traitee_le_cree_le_index" ON "alertes" USING btree ("traitee_le","cree_le");--> statement-breakpoint
CREATE INDEX "alertes_commercant_id_index" ON "alertes" USING btree ("commercant_id");--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_administrateur_id_administrateurs_id_fk" FOREIGN KEY ("administrateur_id") REFERENCES "public"."administrateurs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "session_un_titulaire" CHECK (("sessions"."type" = 'client' AND "sessions"."client_id" IS NOT NULL AND "sessions"."employe_id" IS NULL AND "sessions"."administrateur_id" IS NULL)
       OR ("sessions"."type" = 'employe' AND "sessions"."employe_id" IS NOT NULL AND "sessions"."client_id" IS NULL AND "sessions"."administrateur_id" IS NULL)
       OR ("sessions"."type"::text = 'admin' AND "sessions"."administrateur_id" IS NOT NULL AND "sessions"."client_id" IS NULL AND "sessions"."employe_id" IS NULL));