import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireDirecao } from "@/lib/session";
import { handleApiError } from "@/lib/http";
import { getClientIp } from "@/lib/solicitacoes-matricula";
import { PREFIXO_BAIXA, conferirValor, podeDarBaixa } from "@/lib/contrato-modelo/conferencia";
import { MODELO_CONTRATO_2027 } from "@/lib/contrato-modelo/tipos";

const corpoSchema = z.object({
  id: z.string().min(1),
  motivo: z.string().trim().min(3, "Informe o motivo da baixa").max(500),
});

/**
 * Direção dá baixa no aviso "contrato 2027 assinado sem o valor corrigido". Só registra um evento
 * no histórico do contrato (quem, quando, motivo): condições, PDF, status e boletos não mudam.
 * A cobrança segue a regra de sempre (contrato assinado em branco usa o valor corrigido).
 */
export async function POST(request: NextRequest) {
  try {
    const session = await requireDirecao();
    const { id, motivo } = corpoSchema.parse(await request.json());

    const c = await prisma.contrato.findFirst({
      where: { id, schoolId: session.schoolId, student: { deletedAt: null } },
      select: {
        id: true,
        modelo: true,
        anoLetivo: true,
        status: true,
        condicoes: true,
        student: { select: { mensalidadeValor: true, bolsista: true } },
        arquivos: { where: { tipo: "ASSINADO" }, select: { id: true }, take: 1 },
        eventos: { where: { tipo: "PENDENCIA_VALOR_BAIXADA" }, select: { id: true }, take: 1 },
      },
    });
    if (!c) return NextResponse.json({ error: "Contrato não encontrado" }, { status: 404 });
    if (c.modelo !== MODELO_CONTRATO_2027 || c.anoLetivo !== 2027) {
      return NextResponse.json({ error: "Este contrato não tem conferência de valor." }, { status: 409 });
    }
    const conf = conferirValor(c.condicoes, {
      mensalidade: c.student.mensalidadeValor === null ? null : Number(c.student.mensalidadeValor),
      bolsista: c.student.bolsista,
    });
    const assinado = c.arquivos.length > 0 || (c.status !== "AGUARDANDO_ASSINATURA" && c.status !== "CANCELADO");
    if (!podeDarBaixa(conf.situacao, assinado)) {
      return NextResponse.json(
        { error: assinado ? "Este contrato não tem pendência de valor." : "Contrato ainda não assinado: use “Atualizar este contrato com o valor corrigido”." },
        { status: 409 },
      );
    }
    if (c.eventos.length > 0) return NextResponse.json({ ok: true, jaBaixado: true });

    await prisma.contratoEvento.create({
      data: {
        contratoId: c.id,
        tipo: "PENDENCIA_VALOR_BAIXADA",
        usuarioId: session.sub,
        ipOrigem: getClientIp(request),
        detalhe: `${PREFIXO_BAIXA}${motivo}`,
      },
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleApiError(error);
  }
}
