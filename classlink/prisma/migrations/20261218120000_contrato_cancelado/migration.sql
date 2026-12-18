-- Cancelamento do envio do contrato (aluno não irá se rematricular).
-- Não apaga aluno, contrato, arquivos nem histórico; só muda o status e registra auditoria.
ALTER TYPE "ContratoStatus" ADD VALUE IF NOT EXISTS 'CANCELADO';
ALTER TYPE "ContratoEventoTipo" ADD VALUE IF NOT EXISTS 'CANCELADO';
ALTER TYPE "ContratoEventoTipo" ADD VALUE IF NOT EXISTS 'REATIVADO';

ALTER TABLE "Contrato" ADD COLUMN IF NOT EXISTS "canceladoEm" TIMESTAMP(3);
ALTER TABLE "Contrato" ADD COLUMN IF NOT EXISTS "motivoCancelamento" TEXT;
ALTER TABLE "Contrato" ADD COLUMN IF NOT EXISTS "statusAntesCancelamento" "ContratoStatus";
