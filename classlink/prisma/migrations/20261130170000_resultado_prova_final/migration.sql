-- Aprovado depois da prova final (por aluno e disciplina). Aditiva: tabela nova, nada muda nas notas.
-- CreateTable
CREATE TABLE "ResultadoProvaFinal" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "disciplinaId" TEXT NOT NULL,
    "lancadoPorId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ResultadoProvaFinal_pkey" PRIMARY KEY ("id")
);
-- CreateIndex
CREATE INDEX "ResultadoProvaFinal_studentId_idx" ON "ResultadoProvaFinal"("studentId");
-- CreateIndex
CREATE UNIQUE INDEX "ResultadoProvaFinal_studentId_disciplinaId_key" ON "ResultadoProvaFinal"("studentId", "disciplinaId");
-- AddForeignKey
ALTER TABLE "ResultadoProvaFinal" ADD CONSTRAINT "ResultadoProvaFinal_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "ResultadoProvaFinal" ADD CONSTRAINT "ResultadoProvaFinal_disciplinaId_fkey" FOREIGN KEY ("disciplinaId") REFERENCES "Disciplina"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "ResultadoProvaFinal" ADD CONSTRAINT "ResultadoProvaFinal_lancadoPorId_fkey" FOREIGN KEY ("lancadoPorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
