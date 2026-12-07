-- Ano letivo nas notas e no resultado da prova final (fechamento do ano anterior para a
-- família, Francis, 07/12/2026): sem o ano na chave, a nota lançada na turma de 2027
-- sobrescreveria a de 2026 e o boletim misturaria os dois anos.
-- Backfill pelo ano de criação da linha ("createdAt"), NÃO pelo ano da turma atual do aluno:
-- quem já foi movido para a turma de 2027 teve as notas lançadas em 2026, e atribuí-las a
-- 2027 apagaria o boletim de 2026 e sujaria o de 2027.

-- AlterTable: coluna nova, ainda anulável para o backfill.
ALTER TABLE "Nota" ADD COLUMN "anoLetivo" INTEGER;
ALTER TABLE "ResultadoProvaFinal" ADD COLUMN "anoLetivo" INTEGER;

-- Backfill: ano em que a nota / o resultado foi lançado pela primeira vez.
UPDATE "Nota" SET "anoLetivo" = EXTRACT(YEAR FROM "createdAt")::INTEGER;
UPDATE "ResultadoProvaFinal" SET "anoLetivo" = EXTRACT(YEAR FROM "createdAt")::INTEGER;

-- AlterTable: a partir daqui, toda linha tem ano letivo.
ALTER TABLE "Nota" ALTER COLUMN "anoLetivo" SET NOT NULL;
ALTER TABLE "ResultadoProvaFinal" ALTER COLUMN "anoLetivo" SET NOT NULL;

-- DropIndex: as chaves únicas antigas, sem o ano.
DROP INDEX "Nota_studentId_disciplinaId_trimestre_key";
DROP INDEX "ResultadoProvaFinal_studentId_disciplinaId_key";

-- CreateIndex: as mesmas chaves, agora por ano letivo.
CREATE UNIQUE INDEX "Nota_studentId_disciplinaId_trimestre_anoLetivo_key" ON "Nota"("studentId", "disciplinaId", "trimestre", "anoLetivo");
CREATE UNIQUE INDEX "ResultadoProvaFinal_studentId_disciplinaId_anoLetivo_key" ON "ResultadoProvaFinal"("studentId", "disciplinaId", "anoLetivo");
