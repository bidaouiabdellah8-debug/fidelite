CREATE TYPE "public"."canal_code" AS ENUM('sms', 'whatsapp');--> statement-breakpoint
CREATE TYPE "public"."type_session" AS ENUM('client', 'employe');--> statement-breakpoint
CREATE TABLE "codes_verification" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"telephone" varchar(16) NOT NULL,
	"code_hash" varchar(64) NOT NULL,
	"canal" "canal_code" DEFAULT 'sms' NOT NULL,
	"essais" integer DEFAULT 0 NOT NULL,
	"expire_le" timestamp with time zone NOT NULL,
	"utilise_le" timestamp with time zone,
	"adresse_ip" "inet",
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "echecs_pin" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"commercant_id" uuid NOT NULL,
	"adresse_ip" "inet",
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"jeton_hash" varchar(64) NOT NULL,
	"type" "type_session" NOT NULL,
	"client_id" uuid,
	"employe_id" uuid,
	"appareil" text,
	"adresse_ip" "inet",
	"expire_le" timestamp with time zone NOT NULL,
	"revoque_le" timestamp with time zone,
	"derniere_activite_le" timestamp with time zone DEFAULT now() NOT NULL,
	"cree_le" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sessions_jetonHash_unique" UNIQUE("jeton_hash"),
	CONSTRAINT "session_un_titulaire" CHECK (("sessions"."type" = 'client' AND "sessions"."client_id" IS NOT NULL AND "sessions"."employe_id" IS NULL)
       OR ("sessions"."type" = 'employe' AND "sessions"."employe_id" IS NOT NULL AND "sessions"."client_id" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "echecs_pin" ADD CONSTRAINT "echecs_pin_commercant_id_commercants_id_fk" FOREIGN KEY ("commercant_id") REFERENCES "public"."commercants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_employe_id_employes_id_fk" FOREIGN KEY ("employe_id") REFERENCES "public"."employes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "codes_verification_telephone_cree_le_index" ON "codes_verification" USING btree ("telephone","cree_le");--> statement-breakpoint
CREATE INDEX "echecs_pin_commercant_id_cree_le_index" ON "echecs_pin" USING btree ("commercant_id","cree_le");--> statement-breakpoint
CREATE INDEX "sessions_client_id_index" ON "sessions" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "sessions_employe_id_index" ON "sessions" USING btree ("employe_id");