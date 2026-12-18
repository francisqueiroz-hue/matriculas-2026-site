-- Ciência dos Termos de Uso e da Política de Privacidade (versão, data e IP do "Li e concordo").
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "termosVersao" TEXT;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "termosAceitosEm" TIMESTAMP(3);
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "termosAceitosIp" TEXT;
