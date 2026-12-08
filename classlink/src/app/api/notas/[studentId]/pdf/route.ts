import { NextRequest } from "next/server";
import { exigirDirecaoOuCoordenacao, requireRole } from "@/lib/session";
import { handleApiError } from "@/lib/http";
import { MENSAGEM_SO_DIRECAO_COORDENACAO_BOLETIM } from "@/lib/equipe";
import { alunosNoContexto, respostaBoletimPdf } from "@/lib/boletim-pdf-server";
import { exigirArea } from "@/lib/visibilidade-server";
import { exigirAlunosDoFundamental } from "@/lib/relatorio-infantil";

/** Boletim do aluno em PDF para impressão: só direção e coordenação (famílias e professores só consultam no app). */
export async function GET(request: NextRequest, ctx: RouteContext<"/api/notas/[studentId]/pdf">) {
  try {
    const session = await requireRole("ADMIN", "STAFF");
    await exigirArea(session, "NOTAS");
    await exigirDirecaoOuCoordenacao(session, MENSAGEM_SO_DIRECAO_COORDENACAO_BOLETIM);
    const { studentId } = await ctx.params;

    // ?turma=<id>: boletim do aluno naquela turma (ex.: 1º ano de 2026 de quem já passou para 2027).
    const [aluno] = await alunosNoContexto(session.schoolId, [studentId], request.nextUrl.searchParams.get("turma"));
    exigirAlunosDoFundamental([aluno]);

    return await respostaBoletimPdf(session.schoolId, [aluno], aluno.name, aluno.class.year);
  } catch (error) {
    return handleApiError(error);
  }
}
