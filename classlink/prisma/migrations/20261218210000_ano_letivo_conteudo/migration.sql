-- Ano letivo explícito do conteúdo postado (Francis, 18/12/2026): tudo de 2026 arquiva
-- para a família na virada e 2027 nasce limpo, sem apagar o histórico da escola.
-- Backfill: turma gravada manda; escola toda usa o ano de criação em America/Sao_Paulo.
ALTER TABLE "Post" ADD COLUMN "anoLetivo" INTEGER;
UPDATE "Post" p SET "anoLetivo" = COALESCE(
  (SELECT c."year" FROM "Class" c WHERE c."id" = p."classId"),
  EXTRACT(YEAR FROM (p."createdAt" AT TIME ZONE 'America/Sao_Paulo'))::INTEGER
);
ALTER TABLE "Post" ALTER COLUMN "anoLetivo" SET NOT NULL;
CREATE INDEX "Post_schoolId_anoLetivo_idx" ON "Post"("schoolId", "anoLetivo");

ALTER TABLE "Comunicado" ADD COLUMN "anoLetivo" INTEGER;
UPDATE "Comunicado" c SET "anoLetivo" = COALESCE(
  (SELECT t."year" FROM "Class" t WHERE t."id" = c."classId"),
  EXTRACT(YEAR FROM (c."dataCriacao" AT TIME ZONE 'America/Sao_Paulo'))::INTEGER
);
ALTER TABLE "Comunicado" ALTER COLUMN "anoLetivo" SET NOT NULL;
CREATE INDEX "Comunicado_schoolId_anoLetivo_idx" ON "Comunicado"("schoolId", "anoLetivo");

ALTER TABLE "Enquete" ADD COLUMN "anoLetivo" INTEGER;
UPDATE "Enquete" e SET "anoLetivo" = COALESCE(
  (SELECT t."year" FROM "Class" t WHERE t."id" = e."classId"),
  EXTRACT(YEAR FROM (e."dataCriacao" AT TIME ZONE 'America/Sao_Paulo'))::INTEGER
);
ALTER TABLE "Enquete" ALTER COLUMN "anoLetivo" SET NOT NULL;
CREATE INDEX "Enquete_schoolId_anoLetivo_idx" ON "Enquete"("schoolId", "anoLetivo");
