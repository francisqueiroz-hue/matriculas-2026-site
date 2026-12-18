import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { AuthError, perfilDaSessao, requireRole } from "@/lib/session";
import { handleApiError } from "@/lib/http";
import { cancelamentoContratoSchema } from "@/lib/validators";
import { ContratoErro, proximoStatus } from "@/lib/contratos";
import { getClientIp } from "@/lib/solicitacoes-matricula";
import { avisadosDoContrato } from "@/lib/contratos-server";
import { notifyUsers } from "@/lib/push";

/**
 * Cancela (ou reativa) o ENVIO do contrato de aluno que não irá se rematricular.
 *
 * Direção e secretaria (ADMIN) — nunca família/coordenação/professor. Diferente da tela de
 * Contratos (só direção, porque tem valores), esta rota não devolve valor nenhum: só muda o
 * status, para a secretaria poder marcar a não rematrícula sem ver financeiro.
 *
 * Não apaga aluno, contrato, arquivos nem histórico 2026. Só cancela contrato aguardando a
 * família (AGUARDANDO_ASSINATURA/DEVOLVIDO); contrato já enviado em conferência, aguardando
 * original ou completo é prova e não se cancela por aqui. Quem/quando/motivo ficam no
 * ContratoEvento (auditoria) e nos campos canceladoEm/motivoCancelamento.
 */
export async function PATCH(request: NextRequest, ctx: RouteContext<"/api/admin/contratos/[id]/cancelamento">) {
  try {
    const session = await requireRole("ADMIN");
    const perfil = await perfilDaSessao(session);
    if (perfil.funcao !== null && perfil.funcao !== "DIRECAO" && perfil.funcao !== "SECRETARIA") {
      throw new AuthError("Somente a direção e a secretaria podem cancelar ou reativar o envio do contrato.", 403);
    }
    const { id } = await ctx.params;
    const body = cancelamentoContratoSchema.parse(await request.json());

    const contrato = await prisma.contrato.findFirst({
      where: { id, schoolId: session.schoolId, student: { deletedAt: null } },
      select: {
        id: true,
        status: true,
        statusAntesCancelamento: true,
        anoLetivo: true,
        studentId: true,
        porResponsavelFinanceiro: true,
        destinatarioId: true,
        student: { select: { name: true } },
      },
    });
    if (!contrato) return NextResponse.json({ error: "Contrato não encontrado" }, { status: 404 });

    let novoStatus;
    try {
      novoStatus = proximoStatus(contrato.status, body.acao, null, contrato.statusAntesCancelamento);
    } catch (e) {
      if (e instanceof ContratoErro) return NextResponse.json({ error: e.message }, { status: 409 });
      throw e;
    }

    const cancelando = body.acao === "CANCELAR";
    const motivo = cancelando ? body.motivo : null;
    const ipOrigem = getClientIp(request);
    const agora = new Date();

    const atualizado = await prisma.$transaction(async (tx) => {
      const { count } = await tx.contrato.updateMany({
        where: { id, status: contrato.status },
        data: cancelando
          ? {
              status: novoStatus,
              canceladoEm: agora,
              motivoCancelamento: motivo,
              statusAntesCancelamento: contrato.status,
            }
          : {
              status: novoStatus,
              canceladoEm: null,
              motivoCancelamento: null,
              statusAntesCancelamento: null,
            },
      });
      if (count === 0) {
        throw new ContratoErro("O contrato foi alterado por outra pessoa. Atualize a página e tente de novo.");
      }
      await tx.contratoEvento.create({
        data: {
          contratoId: id,
          tipo: cancelando ? "CANCELADO" : "REATIVADO",
          usuarioId: session.sub,
          ipOrigem,
          detalhe: cancelando
            ? `Envio cancelado: aluno não irá se rematricular${motivo ? ` — ${motivo}` : ""}`
            : "Contrato reenviado pela escola com os dados já guardados (sem redigitar); voltou a aguardar a família",
        },
      });
      return tx.contrato.findUniqueOrThrow({
        where: { id },
        select: { id: true, status: true, canceladoEm: true, motivoCancelamento: true },
      });
    });

    if (!cancelando) {
      // Reenvio reaproveita o MESMO contrato: cadastro do aluno, dados preenchidos pela
      // família, condições e PDFs guardados continuam valendo — nada para redigitar.
      await notifyUsers(await avisadosDoContrato(contrato), {
        title: `Contrato de matrícula ${contrato.anoLetivo} disponível`,
        body: `O contrato de ${contrato.student.name.split(" ")[0]} voltou a ficar disponível para assinatura no ClassLink, com os dados já guardados.`,
        url: "/dashboard/contratos",
      }).catch((err) => console.error("push notify failed", err));
    }

    return NextResponse.json({ contrato: atualizado, aluno: contrato.student.name });
  } catch (error) {
    if (error instanceof ContratoErro) return NextResponse.json({ error: error.message }, { status: 409 });
    return handleApiError(error);
  }
}
