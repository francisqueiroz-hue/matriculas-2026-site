import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { dateParaData, type ConteudoCardapio } from "../src/lib/cardapios";
import {
  montarCardapios2027,
  segmentoDaTurma,
  semanasLetivas2027,
  type ModeloCardapio2026,
  type SegmentoCardapio,
} from "../src/lib/semear-2027";

/**
 * Correção dos cardápios AGENDADOS de 2027 (Francis, 09/12/2026): a semeadura
 * original agrupou o Maternal II com o Maternal I (o cardápio da nutricionista
 * coloca o Maternal II na Educação Infantil, junto com o Pré) e copiou a
 * quinta-feira em branco do modelo de 12/10/2026 para dias de aula de 2027.
 * A semeadura é idempotente e pula existentes, então a correção é esta
 * atualização dirigida: recalcula o conteúdo esperado com o código corrigido
 * e atualiza só os registros AGENDADOS de 2027 que diferem. Cardápios
 * publicados de 2026 e a agenda não são tocados.
 *
 *   npm run corrigir:cardapios-2027            → simula e relata
 *   npm run corrigir:cardapios-2027 -- --aplicar → grava
 */

const aplicar = process.argv.includes("--aplicar");
const schoolId = process.argv.find((a) => a.startsWith("--school-id="))?.split("=")[1] ?? "seed-school";
const ANO = 2027;
const SEMANAS_MODELO = ["2026-10-12", "2026-10-19"];

const adapter = new PrismaPg(process.env.DATABASE_URL ?? "");
const prisma = new PrismaClient({ adapter });

async function main() {
  const calendario = await prisma.calendarioAno.findUnique({
    where: { schoolId_ano: { schoolId, ano: ANO } },
    include: { eventos: { orderBy: { inicio: "asc" } } },
  });
  if (!calendario) throw new Error(`Calendário Escolar ${ANO} não encontrado para ${schoolId}.`);
  const eventosCalendario = calendario.eventos.map((e) => ({
    inicio: dateParaData(e.inicio),
    fim: dateParaData(e.fim),
    descricao: e.descricao,
    tipo: e.tipo as string,
    contaLetivo: e.contaLetivo,
  }));

  const turmas2027 = await prisma.class.findMany({
    where: { schoolId, year: ANO },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });

  const modelos = {} as Record<SegmentoCardapio, [ModeloCardapio2026, ModeloCardapio2026]>;
  for (const [indice, semana] of SEMANAS_MODELO.entries()) {
    const daSemana = await prisma.cardapio.findMany({
      where: { schoolId, semanaInicio: new Date(`${semana}T00:00:00.000Z`) },
      include: { class: { select: { name: true } } },
    });
    // Modelo do PRE vem do Pré, não do Maternal II (em 2026 ele recebeu o
    // cardápio do Maternal I por engano).
    const preferencia = (nome: string) =>
      /^pré|^pre/i.test(nome) ? 0 : /^maternalzinho|^maternal\s+(i|1)\b/i.test(nome) ? 0 : 1;
    daSemana.sort((a, b) => preferencia(a.class?.name ?? "") - preferencia(b.class?.name ?? ""));
    for (const cardapio of daSemana) {
      const segmento = cardapio.class ? segmentoDaTurma(cardapio.class.name) : null;
      if (!segmento) continue;
      modelos[segmento] ??= [null, null] as unknown as [ModeloCardapio2026, ModeloCardapio2026];
      modelos[segmento][indice] ??= {
        conteudo: cardapio.conteudo as ConteudoCardapio,
        observacoes: cardapio.observacoes,
      };
    }
  }
  for (const segmento of ["BERCARIO", "MATERNAL", "PRE", "FUNDAMENTAL"] as SegmentoCardapio[]) {
    if (!modelos[segmento]?.[0] || !modelos[segmento]?.[1]) {
      throw new Error(`Modelo de cardápio de 2026 incompleto para o segmento ${segmento}.`);
    }
  }

  const semanas = semanasLetivas2027(
    eventosCalendario,
    dateParaData(calendario.inicioLetivo),
    dateParaData(calendario.fimLetivo),
  );
  const esperados = montarCardapios2027(semanas, turmas2027, modelos);
  const esperadoPorChave = new Map(esperados.map((c) => [`${c.classId}|${c.semanaInicio}`, c]));

  const agendados = await prisma.cardapio.findMany({
    where: {
      schoolId,
      status: "AGENDADO",
      semanaInicio: { gte: new Date(`${ANO}-01-01T00:00:00.000Z`) },
      class: { year: ANO },
    },
    include: { class: { select: { name: true } } },
  });

  const divergentes = agendados.filter((k) => {
    const esperado = esperadoPorChave.get(`${k.classId}|${dateParaData(k.semanaInicio)}`);
    return esperado && JSON.stringify(k.conteudo) !== JSON.stringify(esperado.conteudo);
  });
  const porTurma = new Map<string, number>();
  for (const k of divergentes) porTurma.set(k.class?.name ?? "?", (porTurma.get(k.class?.name ?? "?") ?? 0) + 1);

  console.log(
    `Cardápios AGENDADOS de ${ANO}: ${agendados.length}; divergentes do esperado: ${divergentes.length}` +
      (divergentes.length ? ` (${[...porTurma.entries()].map(([t, n]) => `${t}: ${n}`).join(", ")})` : ""),
  );
  if (!aplicar) {
    console.log("\nSimulação apenas — nada foi gravado. Rode com --aplicar para corrigir.");
    return;
  }
  for (const k of divergentes) {
    const esperado = esperadoPorChave.get(`${k.classId}|${dateParaData(k.semanaInicio)}`)!;
    await prisma.cardapio.update({ where: { id: k.id }, data: { conteudo: esperado.conteudo } });
  }
  console.log(`\nCorrigidos: ${divergentes.length} cardápios agendados de ${ANO}.`);
}

main()
  .catch((erro) => {
    console.error(erro instanceof Error ? erro.message : erro);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
