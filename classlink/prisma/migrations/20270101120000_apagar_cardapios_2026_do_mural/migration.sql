-- Francis, 01/01/2027: no mural de avisos apareciam os cardápios de 2026;
-- apagar os posts de cardápio de 2026 do mural e ajustar para não aparecerem.
-- Apaga só a cópia no mural (Post gerado pelo cardápio, anoLetivo 2026): as
-- leituras (PostRead) vão junto por CASCADE e o vínculo Cardapio.postId vira
-- NULL por SET NULL. O registro do cardápio em si (tela Cardápio) e os demais
-- avisos de 2026 arquivados não são tocados.
DELETE FROM "Post"
WHERE "anoLetivo" = 2026
  AND "id" IN (
    SELECT "postId"
    FROM "Cardapio"
    WHERE "postId" IS NOT NULL
      AND EXTRACT(YEAR FROM "semanaInicio") = 2026
  );
