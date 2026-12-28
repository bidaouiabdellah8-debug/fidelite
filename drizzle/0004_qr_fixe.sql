ALTER TABLE "cartes" ADD COLUMN "qr_fixe" varchar(40);--> statement-breakpoint
ALTER TABLE "cartes" ADD CONSTRAINT "cartes_qrFixe_unique" UNIQUE("qr_fixe");