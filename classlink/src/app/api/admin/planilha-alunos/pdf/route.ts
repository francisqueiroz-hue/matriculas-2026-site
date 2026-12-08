import { NextRequest, NextResponse } from "next/server";
import { requireRole } from "@/lib/session";
import { handleApiError } from "@/lib/http";
import { ErroDeUsuario } from "@/lib/erros";
import { nomeArquivoPlanilha } from "@/lib/planilha-alunos";
import { buscarPlanilha } from "@/lib/planilha-alunos-server";
import { gerarPlanilhaAlunosPdf } from "@/lib/planilha-alunos-pdf";

/**
 * Planilha de Alunos em PDF (modelo da escola): ?ano=2027 imprime o ano inteiro;
 * ?turmaId=... imprime só aquela turma. Só equipe (direção, coordenação e o
 * professor nas turmas dele); família não acessa.
 */
export async function GET(request: NextRequest) {
  try {
    const session = await requireRole("ADMIN", "STAFF");
    const turmaId = request.nextUrl.searchParams.get("turmaId");
    const anoParam = request.nextUrl.searchParams.get("ano");

    let planilha;
    if (turmaId) {
      planilha = await buscarPlanilha(session, { turmaId });
    } else {
      const ano = Number(anoParam);
      if (!Number.isInteger(ano) || ano < 2000 || ano > 2100) {
        throw new ErroDeUsuario("Informe o ano letivo da planilha.", 400);
      }
      planilha = await buscarPlanilha(session, { ano });
    }

    const pdf = await gerarPlanilhaAlunosPdf(planilha);
    return new NextResponse(new Blob([Uint8Array.from(pdf)]), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${nomeArquivoPlanilha(planilha.ano)}"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
