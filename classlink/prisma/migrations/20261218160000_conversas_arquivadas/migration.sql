ALTER TABLE "Conversation" ADD COLUMN "archivedAt" TIMESTAMP(3);
ALTER TABLE "TeamConversation" ADD COLUMN "archivedAt" TIMESTAMP(3);
ALTER TABLE "MensagemEquipe" ADD COLUMN "archivedAt" TIMESTAMP(3);
