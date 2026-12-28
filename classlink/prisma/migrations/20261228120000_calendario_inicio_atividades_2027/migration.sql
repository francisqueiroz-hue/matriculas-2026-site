-- Francis, 28/12/2026: no calendário 2027, onde se lia "colônia de férias"
-- passa a ler "início das atividades escolares" (janeiro, 04 a 29/01/2027).
-- Julho fica só "Férias escolares". Datas, tipo e contaLetivo não mudam;
-- o calendário 2026 (histórico) não é tocado.
UPDATE "CalendarioEvento"
SET "descricao" = 'Início das atividades escolares'
WHERE "ano" = 2027
  AND "inicio" = TIMESTAMP '2027-01-04 00:00:00'
  AND "fim" = TIMESTAMP '2027-01-29 00:00:00'
  AND "descricao" = 'Colônia de férias';

UPDATE "CalendarioEvento"
SET "descricao" = 'Férias escolares'
WHERE "ano" = 2027
  AND "inicio" = TIMESTAMP '2027-07-05 00:00:00'
  AND "fim" = TIMESTAMP '2027-07-16 00:00:00'
  AND "descricao" = 'Férias escolares e colônia de férias';

-- Mesmos eventos já semeados na Agenda 2027 (liberados dia 28 do mês anterior).
UPDATE "Event"
SET "title" = 'Início das atividades escolares'
WHERE "description" = 'Calendário Escolar 2027'
  AND "startsAt" = TIMESTAMP '2027-01-04 12:00:00'
  AND "title" = 'Colônia de férias';

UPDATE "Event"
SET "title" = 'Férias escolares'
WHERE "description" = 'Calendário Escolar 2027'
  AND "startsAt" = TIMESTAMP '2027-07-05 12:00:00'
  AND "title" = 'Férias escolares e colônia de férias';
