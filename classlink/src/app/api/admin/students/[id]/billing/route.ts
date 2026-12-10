import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireDirecao } from "@/lib/session";
import { handleApiError } from "@/lib/http";
import { setMensalidadeSchema } from "@/lib/validators";
import { alteracoesFinanceiro } from "@/lib/historico-cadastro";
import { ajustarVencimentosFuturos, agoraNoFusoDaEscola, diaVencimentoDoAluno } from "@/lib/billing";

/**
 * Configura a mensalidade de um aluno específico, o dia de vencimento do boleto (padrão dia 05;
 * aluno novo pode ter outro dia, ex.: 10 ou o dia de entrada, com o primeiro mês proporcional)
 * ou marca o aluno como isento (bolsista), o que apaga a mensalidade. Só a direção altera.
 * Ao trocar o dia, boletos futuros ainda não emitidos no Banco Inter têm o vencimento
 * recalculado para o novo dia (se ele já passou naquele mês, o vencimento atual fica e a
 * resposta informa quantos ficaram assim). Boletos já emitidos/pagos/vencidos e contratos já
 * configurados não mudam. Mudanças ficam no histórico.
 */
export async function PUT(request: NextRequest, ctx: RouteContext<"/api/admin/students/[id]/billing">) {
  try {
    const session = await requireDirecao();
    const { id } = await ctx.params;
    const body = setMensalidadeSchema.parse(await request.json());

    const updated = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Student" WHERE "id" = ${id} FOR UPDATE`;
      const student = await tx.student.findFirst({
        where: { id, schoolId: session.schoolId },
        select: { mensalidadeValor: true, bolsista: true, diaVencimento: true, primeiroMesProporcional: true },
      });
      if (!student) return null;

      const bolsista = body.bolsista ?? student.bolsista;
      const mensalidadeValor = bolsista ? null : body.mensalidadeValor;
      // Ausente = mantém o que está; null = volta ao padrão (dia 05, sem mês proporcional).
      const diaVencimento = body.diaVencimento === undefined ? student.diaVencimento : body.diaVencimento;
      const primeiroMesProporcional =
        body.primeiroMesProporcional === undefined ? student.primeiroMesProporcional : body.primeiroMesProporcional;
      const alteracoes = alteracoesFinanceiro(
        {
          mensalidade: student.mensalidadeValor === null ? null : Number(student.mensalidadeValor),
          bolsista: student.bolsista,
          diaVencimento: student.diaVencimento,
          primeiroMesProporcional: student.primeiroMesProporcional,
        },
        { mensalidade: mensalidadeValor, bolsista, diaVencimento, primeiroMesProporcional },
      );

      const atualizado = await tx.student.update({
        where: { id },
        data: {
          mensalidadeValor,
          bolsista,
          diaVencimento,
          primeiroMesProporcional,
        },
        select: { id: true, mensalidadeValor: true, diaVencimento: true, primeiroMesProporcional: true, bolsista: true },
      });
      // Troca efetiva do dia: ajusta os boletos futuros ainda não emitidos no Inter.
      const diaAntes = diaVencimentoDoAluno(student.diaVencimento);
      const diaDepois = diaVencimentoDoAluno(diaVencimento);
      let boletosAjustados = 0;
      let boletosMantidosNovoDiaPassado = 0;
      let boletosEmitidosDiaAntigo: { mesReferencia: string; vencimento: string }[] = [];
      if (diaAntes !== diaDepois) {
        // Todos os pendentes: os não emitidos são ajustados; os já emitidos no Inter (ex.:
        // família emitiu o ano todo) não têm o vencimento alterado — são reportados para a
        // direção cancelar/reemitir manualmente, pois não há cancelamento na integração.
        const candidatos = await tx.boleto.findMany({
          where: { studentId: id, schoolId: session.schoolId, status: "PENDENTE", pagoEm: null },
          select: {
            id: true,
            mesReferencia: true,
            vencimento: true,
            status: true,
            codigoSolicitacao: true,
            nossoNumero: true,
            linhaDigitavel: true,
            pixCopiaCola: true,
            pagoEm: true,
          },
        });
        const ajuste = ajustarVencimentosFuturos(candidatos, diaDepois, agoraNoFusoDaEscola());
        for (const a of ajuste.ajustes) {
          await tx.boleto.update({ where: { id: a.id }, data: { vencimento: a.vencimento } });
        }
        boletosAjustados = ajuste.ajustes.length;
        boletosMantidosNovoDiaPassado = ajuste.mantidosNovoDiaPassado;
        boletosEmitidosDiaAntigo = ajuste.emitidosDiaAntigo.map((b) => ({
          mesReferencia: b.mesReferencia,
          vencimento: b.vencimento.toISOString().slice(0, 10),
        }));
        if (boletosAjustados > 0 || boletosMantidosNovoDiaPassado > 0 || boletosEmitidosDiaAntigo.length > 0) {
          alteracoes.push({
            campo: "boletosVencimentoAjustados",
            valorAnterior: `dia ${String(diaAntes).padStart(2, "0")}`,
            valorNovo:
              `dia ${String(diaDepois).padStart(2, "0")}: ${boletosAjustados} boleto(s) futuro(s) não emitido(s) ajustado(s)` +
              (boletosMantidosNovoDiaPassado > 0
                ? `; ${boletosMantidosNovoDiaPassado} mantido(s) (novo dia já passou no mês)`
                : "") +
              (boletosEmitidosDiaAntigo.length > 0
                ? `; ${boletosEmitidosDiaAntigo.length} já emitido(s) no Inter com dia antigo (${boletosEmitidosDiaAntigo
                    .map((b) => b.mesReferencia)
                    .join(", ")}) para cancelar/reemitir manualmente`
                : ""),
          });
        }
      }
      if (alteracoes.length > 0) {
        await tx.alteracaoCadastro.createMany({
          data: alteracoes.map((a) => ({
            ...a,
            schoolId: session.schoolId,
            entidade: "ALUNO",
            entidadeId: id,
            porUserId: session.sub,
            porNome: session.name,
          })),
        });
      }
      return { student: atualizado, boletosAjustados, boletosMantidosNovoDiaPassado, boletosEmitidosDiaAntigo };
    });
    if (!updated) return NextResponse.json({ error: "Aluno não encontrado" }, { status: 404 });

    return NextResponse.json(updated);
  } catch (error) {
    return handleApiError(error);
  }
}
