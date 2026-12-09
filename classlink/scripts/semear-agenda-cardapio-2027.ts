import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { dateParaData, type ConteudoCardapio } from "../src/lib/cardapios";
import {
  montarCardapios2027,
  montarEventosAgenda2027,
  segmentoDaTurma,
  semanasLetivas2027,
  type ModeloCardapio2026,
  type SegmentoCardapio,
} from "../src/lib/semear-2027";

/**
 * Semeadura programada de 2027 (Francis, 08/12/2026), para rodar DEPOIS do merge da
 * visualização programada da agenda:
 *
 *   npm run semear:2027            → só simula e relata (não grava nada)
 *   npm run semear:2027 -- --aplicar → grava, de forma idempotente
 *
 * - Agenda: datas do Calendário Escolar 2027 como eventos de toda a escola,
 *   liberados no dia 28 do mês anterior ao mês do evento (janeiro a partir de
 *   28/12/2026; famílias/professores só veem a partir da liberação).
 * - Cardápio: cada semana de aula de 2027 com cardápio AGENDADO por turma de 2027,
 *   em rodízio dos dois conteúdos reais de out/2026 por segmento; a publicação
 *   automática de segunda-feira (cron + abertura do app) lança cada semana.
 *
 * Idempotente: evento já existente (mesma escola, título, início e escola toda) e
 * cardápio já existente (mesma escola, turma e semana) são pulados, nunca
 * sobrescritos — rodar de novo não duplica nem apaga edição da coordenação.
 */

const aplicar = process.argv.includes("--aplicar");
const schoolId = process.argv.find((a) => a.startsWith("--school-id="))?.split("=")[1] ?? "seed-school";
const ANO = 2027;
/** Semanas de 2026 com os dois conteúdos distintos por segmento (rodízio A/B). */
const SEMANAS_MODELO = ["2026-10-12", "2026-10-19"];

const adapter = new PrismaPg(process.env.DATABASE_URL ?? "");
const prisma = new PrismaClient({ adapter });

async function main() {
  const escola = await prisma.school.findUnique({ where: { id: schoolId }, select: { id: true, name: true } });
  if (!escola) throw new Error(`Escola ${schoolId} não encontrada.`);

  // Autor: direção existente (nunca inventa usuário).
  const autor =
    (await prisma.user.findFirst({
      where: { schoolId, role: "ADMIN", funcao: "DIRECAO", active: true, deletedAt: null },
      select: { id: true, name: true },
    })) ??
    (await prisma.user.findFirst({
      where: { schoolId, role: "ADMIN", funcao: null, active: true, deletedAt: null },
      select: { id: true, name: true },
    }));
  if (!autor) throw new Error("Nenhum usuário direção ativo encontrado para assinar a semeadura.");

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
  const inicioLetivo = dateParaData(calendario.inicioLetivo);
  const fimLetivo = dateParaData(calendario.fimLetivo);

  // ─── Agenda 2027 ────────────────────────────────────────────────────────────
  const eventosAgenda = montarEventosAgenda2027(eventosCalendario);
  const existentes = await prisma.event.findMany({
    where: { schoolId, classId: null, startsAt: { gte: new Date(`${ANO}-01-01T00:00:00.000Z`) } },
    select: { title: true, startsAt: true },
  });
  const chaveExistente = new Set(existentes.map((e) => `${e.title}|${e.startsAt.toISOString()}`));
  const eventosNovos = eventosAgenda.filter((e) => !chaveExistente.has(`${e.title}|${e.startsAt.toISOString()}`));

  // ─── Cardápio 2027 ──────────────────────────────────────────────────────────
  const turmas2027 = await prisma.class.findMany({
    where: { schoolId, year: ANO },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  if (turmas2027.length === 0) throw new Error(`Nenhuma turma de ${ANO} montada.`);

  const modelos = {} as Record<SegmentoCardapio, [ModeloCardapio2026, ModeloCardapio2026]>;
  for (const [indice, semana] of SEMANAS_MODELO.entries()) {
    const daSemana = await prisma.cardapio.findMany({
      where: { schoolId, semanaInicio: new Date(`${semana}T00:00:00.000Z`) },
      include: { class: { select: { name: true } } },
    });
    // Modelo de cada segmento vem da turma típica dele: o PRE, do Pré (não do
    // Maternal II, que em 2026 recebeu o cardápio do Maternal I por engano).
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

  const semanas = semanasLetivas2027(eventosCalendario, inicioLetivo, fimLetivo);
  const cardapios = montarCardapios2027(semanas, turmas2027, modelos);
  const cardapiosExistentes = await prisma.cardapio.findMany({
    where: { schoolId, semanaInicio: { gte: new Date(`${ANO}-01-01T00:00:00.000Z`) } },
    select: { classId: true, semanaInicio: true },
  });
  const chaveCardapio = new Set(cardapiosExistentes.map((c) => `${c.classId}|${dateParaData(c.semanaInicio)}`));
  const cardapiosNovos = cardapios.filter((c) => !chaveCardapio.has(`${c.classId}|${c.semanaInicio}`));

  console.log(`Escola: ${escola.name} (${schoolId}) · autor: ${autor.name}`);
  console.log(
    `Agenda ${ANO}: ${eventosAgenda.length} eventos do calendário, ${eventosNovos.length} novos, ` +
      `${eventosAgenda.length - eventosNovos.length} já existentes (pulados). Liberação no dia 28 do mês anterior.`,
  );
  console.log(
    `Cardápio ${ANO}: ${semanas.length} semanas de aula (${semanas[0].semanaInicio} a ${semanas.at(-1)!.semanaInicio}) × ` +
      `${turmas2027.length} turmas = ${cardapios.length} cardápios AGENDADOS, ${cardapiosNovos.length} novos, ` +
      `${cardapios.length - cardapiosNovos.length} já existentes (pulados).`,
  );
  console.log("Turmas:", turmas2027.map((t) => t.name).join(", "));

  if (!aplicar) {
    console.log("\nSimulação apenas — nada foi gravado. Rode com --aplicar para semear.");
    return;
  }

  for (const evento of eventosNovos) {
    await prisma.event.create({
      data: { ...evento, classId: null, schoolId, authorId: autor.id },
    });
  }
  for (const cardapio of cardapiosNovos) {
    await prisma.cardapio.create({
      data: {
        schoolId,
        classId: cardapio.classId,
        semanaInicio: new Date(`${cardapio.semanaInicio}T00:00:00.000Z`),
        conteudo: cardapio.conteudo,
        observacoes: cardapio.observacoes,
        status: "AGENDADO",
        criadoPorId: autor.id,
      },
    });
  }
  console.log(`\nGravado: ${eventosNovos.length} eventos de agenda e ${cardapiosNovos.length} cardápios agendados.`);
}

main()
  .catch((erro) => {
    console.error(erro instanceof Error ? erro.message : erro);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
