ALTER TABLE "mouvements" ADD COLUMN "jeton_qr" varchar(64);--> statement-breakpoint
CREATE INDEX "mouvements_jeton_qr_index" ON "mouvements" USING btree ("jeton_qr");