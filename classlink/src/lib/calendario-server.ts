import { prisma } from "@/lib/prisma";
import { AuthError } from "@/lib/session";
import { MENSAGEM_SO_DIRECAO_COORDENACAO_CALENDARIO, podeEditarCalendario, type PerfilAcesso } from "@/lib/equipe";
import {
  ANO_CALENDARIO_PADRAO,
  CALENDARIO_2027_SEMENTE,
  dataCalendarioParaDate,
  dateParaDataCalendario,
  diasLetivosDoCalendario,
  type CalendarioAnoDados,
  type EventoCalendario,
} from "@/lib/calendario-2027";

/**
 * Calendário escolar no servidor: leitura para toda a escola, edição só da direção e da
 * coordenação. Na primeira leitura de um ano sem calendário, semeia as datas de 2027
 * (lib/calendario-2027.ts) naquela escola — idempotente: a unicidade (schoolId, ano) segura
 * duas leituras ao mesmo tempo, e quem perde a corrida relê o que foi semeado.
 */

export async function perfilCalendario(userId: string): Promise<PerfilAcesso> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: true, funcao: true, isCoordenacao: true },
  });
  if (!user) throw new AuthError("Usuário não encontrado", 404);
  return user;
}

/** Lança 403 se quem pede não é direção nem coordenação (secretaria, professores e famílias não editam). */
export async function exigirEditaCalendario(userId: string): Promise<void> {
  if (!podeEditarCalendario(await perfilCalendario(userId))) {
    throw new AuthError(MENSAGEM_SO_DIRECAO_COORDENACAO_CALENDARIO, 403);
  }
}

type EventoBanco = {
  id: string;
  inicio: Date;
  fim: Date;
  descricao: string;
  tipo: EventoCalendario["tipo"];
  contaLetivo: boolean;
};

export function eventoParaTela(e: EventoBanco): EventoCalendario {
  return {
    id: e.id,
    inicio: dateParaDataCalendario(e.inicio),
    fim: dateParaDataCalendario(e.fim),
    descricao: e.descricao,
    tipo: e.tipo,
    contaLetivo: e.contaLetivo,
  };
}

async function lerCalendario(schoolId: string, ano: number) {
  return prisma.calendarioAno.findUnique({
    where: { schoolId_ano: { schoolId, ano } },
    include: { eventos: { orderBy: [{ inicio: "asc" }, { fim: "asc" }, { descricao: "asc" }] } },
  });
}

/**
 * Calendário do ano da escola, semeando as datas de 2027 na primeira leitura.
 * Ano diferente do padrão sem calendário cadastrado devolve null (a tela mostra o padrão).
 */
export async function calendarioDaEscola(schoolId: string, ano: number) {
  const existente = await lerCalendario(schoolId, ano);
  if (existente || ano !== ANO_CALENDARIO_PADRAO) return existente;
  try {
    return await prisma.$transaction(async (tx) => {
      const calendario = await tx.calendarioAno.create({
        data: {
          schoolId,
          ano,
          inicioLetivo: dataCalendarioParaDate(CALENDARIO_2027_SEMENTE.inicioLetivo),
          fimLetivo: dataCalendarioParaDate(CALENDARIO_2027_SEMENTE.fimLetivo),
        },
      });
      await tx.calendarioEvento.createMany({
        data: CALENDARIO_2027_SEMENTE.eventos.map((e) => ({
          schoolId,
          calendarioId: calendario.id,
          ano,
          inicio: dataCalendarioParaDate(e.inicio),
          fim: dataCalendarioParaDate(e.fim),
          descricao: e.descricao,
          tipo: e.tipo,
          contaLetivo: e.contaLetivo,
        })),
      });
      return tx.calendarioAno.findUniqueOrThrow({
        where: { id: calendario.id },
        include: { eventos: { orderBy: [{ inicio: "asc" }, { fim: "asc" }, { descricao: "asc" }] } },
      });
    });
  } catch (error) {
    // Outra leitura semeou ao mesmo tempo (unicidade schoolId+ano): relê o calendário dela.
    const semeado = await lerCalendario(schoolId, ano);
    if (semeado) return semeado;
    throw error;
  }
}

/** Formato enviado à tela, já com os dias letivos recalculados dos eventos atuais. */
export function calendarioParaTela(calendario: NonNullable<Awaited<ReturnType<typeof lerCalendario>>>) {
  const dados: CalendarioAnoDados = {
    ano: calendario.ano,
    inicioLetivo: dateParaDataCalendario(calendario.inicioLetivo),
    fimLetivo: dateParaDataCalendario(calendario.fimLetivo),
    eventos: calendario.eventos.map(eventoParaTela),
  };
  const { porMes, total } = diasLetivosDoCalendario(dados);
  return { ...dados, diasLetivosPorMes: porMes, totalDiasLetivos: total };
}
