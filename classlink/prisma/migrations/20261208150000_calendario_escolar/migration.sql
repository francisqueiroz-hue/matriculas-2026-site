-- Calendário escolar editável (aba Calendário): ano letivo e suas datas principais.
-- Migração aditiva: só cria tabelas novas; as datas de 2027 são semeadas pelo servidor na
-- primeira leitura (lib/calendario-2027.ts), por escola.
CREATE TYPE "TipoEventoCalendario" AS ENUM ('AULAS', 'FERIADO', 'RECESSO', 'FERIAS', 'REUNIAO', 'AVALIACAO', 'FESTA', 'CONSELHO', 'OUTRO');

CREATE TABLE "CalendarioAno" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "ano" INTEGER NOT NULL,
    "inicioLetivo" DATE NOT NULL,
    "fimLetivo" DATE NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CalendarioAno_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CalendarioEvento" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "calendarioId" TEXT NOT NULL,
    "ano" INTEGER NOT NULL,
    "inicio" DATE NOT NULL,
    "fim" DATE NOT NULL,
    "descricao" TEXT NOT NULL,
    "tipo" "TipoEventoCalendario" NOT NULL,
    "contaLetivo" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CalendarioEvento_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CalendarioAno_schoolId_ano_key" ON "CalendarioAno"("schoolId", "ano");
CREATE INDEX "CalendarioEvento_schoolId_ano_inicio_idx" ON "CalendarioEvento"("schoolId", "ano", "inicio");

ALTER TABLE "CalendarioAno" ADD CONSTRAINT "CalendarioAno_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CalendarioEvento" ADD CONSTRAINT "CalendarioEvento_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CalendarioEvento" ADD CONSTRAINT "CalendarioEvento_calendarioId_fkey" FOREIGN KEY ("calendarioId") REFERENCES "CalendarioAno"("id") ON DELETE CASCADE ON UPDATE CASCADE;
