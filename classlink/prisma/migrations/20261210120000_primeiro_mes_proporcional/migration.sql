-- Primeiro mês proporcional (Francis, 10/12/2026): família que entra no decorrer do mês paga
-- o primeiro boleto proporcional aos dias corridos restantes, vencendo no dia de entrada
-- (Student.diaVencimento); nos meses seguintes, mensalidade cheia nesse dia. Coluna anulável:
-- aluno existente fica sem mês proporcional e mantém o vencimento padrão dia 05.

-- AlterTable
ALTER TABLE "Student" ADD COLUMN "primeiroMesProporcional" TEXT;
