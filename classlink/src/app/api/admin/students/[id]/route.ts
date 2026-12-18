import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireDirecao, requireRole } from "@/lib/session";
import { excluirAluno } from "@/lib/exclusao";
import { handleApiError } from "@/lib/http";
import { updateStudentSchema } from "@/lib/validators";
import { alteracoesAluno } from "@/lib/historico-cadastro";
import { rotuloTurno } from "@/lib/turno-aluno";
import { registrarTrocaDeTurma } from "@/lib/turma-no-ano";
import {
  CODIGO_CONTRATO_ANTERIOR_NAO_QUITADO,
  mensagemPendenciaRenovacao,
  pendenciaRenovacaoAluno,
} from "@/lib/renovacao-pendencia-server";

export async function PATCH(request: NextRequest, ctx: RouteContext<"/api/admin/students/[id]">) {
  try {
    const session = await requireRole("ADMIN");
    const { id } = await ctx.params;
    const body = updateStudentSchema.parse(await request.json());

    // A turma precisa ser da mesma escola — o id vem do cliente.
    const novaTurma = body.classId
      ? await prisma.class.findFirst({ where: { id: body.classId, schoolId: session.schoolId }, select: { id: true, name: true, year: true } })
      : null;
    if (body.classId && !novaTurma) return NextResponse.json({ error: "Turma não encontrada" }, { status: 404 });

    // Leitura, atualização e histórico na mesma transação, com o aluno travado (FOR UPDATE):
    // duas edições simultâneas não comparam com o mesmo "antes", e não há alteração sem rastro.
    const student = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Student" WHERE "id" = ${id} FOR UPDATE`;
      const existing = await tx.student.findFirst({
        where: { id, schoolId: session.schoolId, deletedAt: null },
        include: { class: { select: { id: true, name: true, year: true } } },
      });
      if (!existing) return null;

      // Trava de renovação: passar o aluno para turma de ano seguinte é renovar. Sem o
      // contrato do ano anterior quitado, não passa (mesmo ano/ano anterior: livre).
      if (novaTurma && novaTurma.year > existing.class.year) {
        const pendencia = await pendenciaRenovacaoAluno(tx, session.schoolId, id, novaTurma.year);
        if (pendencia) return { bloqueio: mensagemPendenciaRenovacao(existing.name, novaTurma.year) };
      }

      const novoNascimento = body.birthDate ? new Date(body.birthDate) : existing.birthDate;
      const novoInep = body.codigoInep === undefined ? existing.codigoInep : body.codigoInep || null;
      const novoTurno = body.turno === undefined ? existing.turno : body.turno;

      // Período de contratação obrigatório (Francis, 08/12/2026): salvar a edição do
      // cadastro exige um dos quatro períodos. Aluno antigo ainda sem período só salva
      // escolhendo um — é assim que a secretaria preenche os que faltam. A troca de
      // turma sozinha (só classId) não é edição do cadastro e não fica bloqueada.
      const edicaoDoCadastro =
        body.name !== undefined || body.birthDate !== undefined || body.codigoInep !== undefined || body.turno !== undefined;
      if (edicaoDoCadastro && !novoTurno) {
        return { semPeriodo: "Informe o período de contratação do aluno (Integral, Semi-integral, Parcial ou Escolar)." };
      }
      const alteracoes = alteracoesAluno(
        {
          nome: existing.name,
          turma: existing.class,
          nascimento: existing.birthDate,
          codigoInep: existing.codigoInep,
          turno: rotuloTurno(existing.turno) || null,
        },
        {
          nome: body.name || existing.name,
          turma: novaTurma ?? existing.class,
          nascimento: novoNascimento,
          codigoInep: novoInep,
          turno: rotuloTurno(novoTurno) || null,
        },
      );

      const atualizado = await tx.student.update({
        where: { id },
        data: {
          ...(body.name ? { name: body.name } : {}),
          ...(body.classId ? { classId: body.classId } : {}),
          ...(body.birthDate ? { birthDate: novoNascimento } : {}),
          ...(body.codigoInep !== undefined ? { codigoInep: novoInep } : {}),
          ...(body.turno !== undefined ? { turno: novoTurno } : {}),
        },
      });
      // A turma de onde sai fica como a turma dele naquele ano (Notas/boletim do ano anterior).
      if (novaTurma) await registrarTrocaDeTurma(tx, id, existing.class, novaTurma);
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
    if (!student) return NextResponse.json({ error: "Aluno não encontrado" }, { status: 404 });
    if ("semPeriodo" in student) return NextResponse.json({ error: student.semPeriodo }, { status: 400 });
    if ("bloqueio" in student) {
      return NextResponse.json({ error: student.bloqueio, codigo: CODIGO_CONTRATO_ANTERIOR_NAO_QUITADO }, { status: 409 });
    }
    return NextResponse.json({ student });
  } catch (error) {
    return handleApiError(error);
  }
}

/** Exclusão lógica — mantém histórico de frequência/posts já vinculados. */
export async function DELETE(request: NextRequest, ctx: RouteContext<"/api/admin/students/[id]">) {
  try {
    // Excluir aluno (e acesso dos responsáveis) é destrutivo: só a direção.
    const session = await requireDirecao();
    const { id } = await ctx.params;
    // Padrão: exclui também o acesso dos responsáveis sem outro aluno na escola.
    const excluirResponsaveis = request.nextUrl.searchParams.get("responsaveis") !== "manter";

    const resultado = await excluirAluno(id, session.schoolId, excluirResponsaveis);
    if (!resultado) return NextResponse.json({ error: "Aluno não encontrado" }, { status: 404 });
    return NextResponse.json({ ok: true, ...resultado });
  } catch (error) {
    return handleApiError(error);
  }
}
