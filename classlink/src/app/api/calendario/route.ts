import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/session";
import { handleApiError } from "@/lib/http";
import { podeEditarCalendario } from "@/lib/equipe";
import { exigirArea } from "@/lib/visibilidade-server";
import {
  ANO_CALENDARIO_PADRAO,
  ANOS_CALENDARIO,
  podeVerCalendarioAno,
  dataCalendarioParaDate,
  salvarCalendarioAnoSchema,
  salvarEventoCalendarioSchema,
} from "@/lib/calendario-2027";
import {
  calendarioDaEscola,
  calendarioParaTela,
  eventoParaTela,
  exigirEditaCalendario,
  perfilCalendario,
} from "@/lib/calendario-server";

const SEM_CACHE = { "Cache-Control": "no-store" };

function anoPedido(request: NextRequest): number {
  const ano = Number(request.nextUrl.searchParams.get("ano"));
  return Number.isInteger(ano) && ano > 2000 ? ano : ANO_CALENDARIO_PADRAO;
}

/**
 * Calendário escolar do ano (Educação Infantil e Fundamental I), para equipe e famílias.
 * Na primeira leitura, semeia as datas de 2027 na escola. `podeEditar` diz se a tela mostra
 * os botões de edição (direção e coordenação); a escrita é barrada de novo em cada rota.
 */
export async function GET(request: NextRequest) {
  try {
    const session = await requireSession();
    await exigirArea(session, "CALENDARIO");
    const ano = anoPedido(request);
    const perfil = await perfilCalendario(session.sub);
    const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
    const anosVisiveis = ANOS_CALENDARIO.filter((a) => podeVerCalendarioAno(perfil, a, hoje));
    if (!podeVerCalendarioAno(perfil, ano, hoje)) {
      return NextResponse.json(
        { error: "O calendário de 2026 não está mais disponível.", anosVisiveis },
        { status: 403, headers: SEM_CACHE },
      );
    }
    const calendario = await calendarioDaEscola(session.schoolId, ano);
    const podeEditar = podeEditarCalendario(perfil);
    return NextResponse.json(
      { podeEditar, anosVisiveis, calendario: calendario ? calendarioParaTela(calendario) : null },
      { headers: SEM_CACHE },
    );
  } catch (error) {
    return handleApiError(error);
  }
}

/** Nova data no calendário do ano. Só direção e coordenação. */
export async function POST(request: NextRequest) {
  try {
    const session = await requireSession();
    await exigirArea(session, "CALENDARIO");
    await exigirEditaCalendario(session.sub);
    const ano = anoPedido(request);
    const body = salvarEventoCalendarioSchema.parse(await request.json());
    const calendario = await calendarioDaEscola(session.schoolId, ano);
    if (!calendario) {
      return NextResponse.json({ error: "Calendário desse ano ainda não foi criado." }, { status: 404 });
    }
    const criado = await prisma.calendarioEvento.create({
      data: {
        schoolId: session.schoolId,
        calendarioId: calendario.id,
        ano,
        inicio: dataCalendarioParaDate(body.inicio),
        fim: dataCalendarioParaDate(body.fim),
        descricao: body.descricao,
        tipo: body.tipo,
        contaLetivo: body.contaLetivo,
      },
    });
    return NextResponse.json({ evento: eventoParaTela(criado) }, { status: 201, headers: SEM_CACHE });
  } catch (error) {
    return handleApiError(error);
  }
}

/** Início e encerramento do ano letivo. Só direção e coordenação. */
export async function PATCH(request: NextRequest) {
  try {
    const session = await requireSession();
    await exigirArea(session, "CALENDARIO");
    await exigirEditaCalendario(session.sub);
    const ano = anoPedido(request);
    const body = salvarCalendarioAnoSchema.parse(await request.json());
    const calendario = await calendarioDaEscola(session.schoolId, ano);
    if (!calendario) {
      return NextResponse.json({ error: "Calendário desse ano ainda não foi criado." }, { status: 404 });
    }
    const atualizado = await prisma.calendarioAno.update({
      where: { id: calendario.id },
      data: {
        inicioLetivo: dataCalendarioParaDate(body.inicioLetivo),
        fimLetivo: dataCalendarioParaDate(body.fimLetivo),
      },
      include: { eventos: { orderBy: [{ inicio: "asc" }, { fim: "asc" }, { descricao: "asc" }] } },
    });
    return NextResponse.json({ calendario: calendarioParaTela(atualizado) }, { headers: SEM_CACHE });
  } catch (error) {
    return handleApiError(error);
  }
}
