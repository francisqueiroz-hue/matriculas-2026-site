-- Relatório individual da Educação Infantil (um por aluno e semestre). Migração aditiva: nada
-- existente é alterado (as notas já lançadas continuam no banco).
CREATE TABLE "RelatorioInfantil" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "ano" INTEGER NOT NULL,
    "semestre" INTEGER NOT NULL,
    "conteudo" JSONB NOT NULL,
    "lancadoPorNome" TEXT NOT NULL,
    "liberadoEm" TIMESTAMP(3),
    "liberadoPorNome" TEXT,
    "familiaAvisadaEm" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RelatorioInfantil_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "RelatorioInfantil_semestre_check" CHECK ("semestre" IN (1, 2))
);

CREATE UNIQUE INDEX "RelatorioInfantil_studentId_ano_semestre_key" ON "RelatorioInfantil"("studentId", "ano", "semestre");
CREATE INDEX "RelatorioInfantil_schoolId_ano_semestre_idx" ON "RelatorioInfantil"("schoolId", "ano", "semestre");

ALTER TABLE "RelatorioInfantil" ADD CONSTRAINT "RelatorioInfantil_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RelatorioInfantil" ADD CONSTRAINT "RelatorioInfantil_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;
