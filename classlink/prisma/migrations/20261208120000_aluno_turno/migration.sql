-- Turno do aluno (Francis, 08/12/2026): Integral, Semi-integral, Parcial ou Escolar,
-- nos horários do modelo da Planilha de Alunos. Coluna anulável: aluno existente fica
-- sem turno (em branco na coluna "Horário:" da planilha) até a secretaria preencher.

-- CreateEnum
CREATE TYPE "TurnoAluno" AS ENUM ('INTEGRAL', 'SEMI_INTEGRAL', 'PARCIAL', 'ESCOLAR');

-- AlterTable
ALTER TABLE "Student" ADD COLUMN "turno" "TurnoAluno";
