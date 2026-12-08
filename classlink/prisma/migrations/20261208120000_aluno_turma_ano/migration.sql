-- Turma do aluno em cada ano letivo (Francis, 08/12/2026). Migração aditiva: só cria a tabela e
-- a preenche; nenhuma linha existente é alterada.
-- Motivo: quem foi passado para a turma de 2027 antes de fechar 2026 sumia da tela de Notas do
-- 1º ano de 2026 (as notas continuavam no banco, mas a lista era só pela turma atual).
CREATE TABLE "AlunoTurmaAno" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "classId" TEXT NOT NULL,
    "anoLetivo" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AlunoTurmaAno_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AlunoTurmaAno_studentId_anoLetivo_key" ON "AlunoTurmaAno"("studentId", "anoLetivo");
CREATE INDEX "AlunoTurmaAno_classId_idx" ON "AlunoTurmaAno"("classId");

ALTER TABLE "AlunoTurmaAno" ADD CONSTRAINT "AlunoTurmaAno_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AlunoTurmaAno" ADD CONSTRAINT "AlunoTurmaAno_classId_fkey" FOREIGN KEY ("classId") REFERENCES "Class"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 1) Turma atual de cada aluno, no ano dela.
INSERT INTO "AlunoTurmaAno" ("id", "studentId", "classId", "anoLetivo", "updatedAt")
SELECT gen_random_uuid()::text, s."id", s."classId", c."year", CURRENT_TIMESTAMP
FROM "Student" s
JOIN "Class" c ON c."id" = s."classId";

-- 2) Turmas de anos anteriores, pelo histórico de cadastro (troca de turma grava
--    "Nome da turma (ano)" em valorAnterior). Só quando o rótulo casa com UMA turma da escola;
--    por ano, vale a última turma em que o aluno esteve. Só anos ANTERIORES ao da turma atual
--    (quem voltou para o ano anterior não fica preso à turma do ano seguinte).
INSERT INTO "AlunoTurmaAno" ("id", "studentId", "classId", "anoLetivo", "updatedAt")
SELECT gen_random_uuid()::text, x."studentId", x."classId", x."year", CURRENT_TIMESTAMP
FROM (
    SELECT DISTINCT ON (a."entidadeId", c."year")
        a."entidadeId" AS "studentId", c."id" AS "classId", c."year"
    FROM "AlteracaoCadastro" a
    JOIN "Student" s ON s."id" = a."entidadeId" AND s."schoolId" = a."schoolId"
    JOIN "Class" atual ON atual."id" = s."classId"
    JOIN "Class" c ON c."schoolId" = a."schoolId" AND (c."name" || ' (' || c."year" || ')') = a."valorAnterior"
    WHERE a."entidade" = 'ALUNO' AND a."campo" = 'turma' AND c."year" < atual."year"
      AND (SELECT COUNT(*) FROM "Class" c2
           WHERE c2."schoolId" = a."schoolId" AND (c2."name" || ' (' || c2."year" || ')') = a."valorAnterior") = 1
    ORDER BY a."entidadeId", c."year", a."criadoEm" DESC
) x
ON CONFLICT ("studentId", "anoLetivo") DO NOTHING;
