import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireDirecao } from "@/lib/session";
import { handleApiError } from "@/lib/http";
import { setMensalidadeSchema } from "@/lib/validators";
import { alteracoesFinanceiro } from "@/lib/historico-cadastro";

/**
 * Configura a mensalidade de um aluno específico, o dia de vencimento do boleto (padrão dia 05;
 * aluno novo pode ter outro dia, ex.: 10 ou o dia de entrada, com o primeiro mês proporcional)
 * ou marca o aluno como isento (bolsista), o que apaga a mensalidade. Só a direção altera.
 * Boletos já emitidos e contratos já configurados não mudam. Mudanças ficam no histórico.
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
      return atualizado;
    });
    if (!updated) return NextResponse.json({ error: "Aluno não encontrado" }, { status: 404 });

    return NextResponse.json({ student: updated });
  } catch (error) {
    return handleApiError(error);
  }
}
