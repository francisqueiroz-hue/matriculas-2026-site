-- Visualização programada na agenda (Francis, 08/12/2026): evento com visibleFrom no
-- futuro só aparece para famílias e professores a partir dessa data; direção, secretaria
-- e coordenação veem e gerenciam antes. Null = visível imediatamente (como sempre foi).
ALTER TABLE "Event" ADD COLUMN "visibleFrom" TIMESTAMP(3);

CREATE INDEX "Event_schoolId_visibleFrom_idx" ON "Event"("schoolId", "visibleFrom");
