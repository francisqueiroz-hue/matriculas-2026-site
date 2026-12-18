ALTER TABLE "Conversation" ADD COLUMN "archivedAt" TIMESTAMP(3);
ALTER TABLE "TeamConversation" ADD COLUMN "archivedAt" TIMESTAMP(3);
ALTER TABLE "MensagemEquipe" ADD COLUMN "archivedAt" TIMESTAMP(3);
ALTER TABLE "Conversation" ADD COLUMN "anoLetivo" INTEGER;
UPDATE "Conversation" c SET "anoLetivo" = COALESCE(
  (SELECT EXTRACT(YEAR FROM MAX(m."createdAt" AT TIME ZONE 'America/Sao_Paulo'))::INTEGER FROM "Message" m WHERE m."conversationId" = c.id),
  EXTRACT(YEAR FROM c."createdAt" AT TIME ZONE 'America/Sao_Paulo')::INTEGER
);
ALTER TABLE "Conversation" ALTER COLUMN "anoLetivo" SET NOT NULL;
DROP INDEX "Conversation_staffId_guardianId_key";
CREATE UNIQUE INDEX "Conversation_staffId_guardianId_anoLetivo_key" ON "Conversation"("staffId", "guardianId", "anoLetivo");
