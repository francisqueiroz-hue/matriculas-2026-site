import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { handleApiError } from "@/lib/http";
import { AuthError } from "@/lib/session";
import { ErroDeUsuario } from "@/lib/erros";
import { acessoRelatorio } from "@/lib/relatorio-acesso";
import { gerarRelatorioPdf } from "@/lib/relatorio-pdf";
import { conteudoDoBanco, nomeArquivoRelatorio, type Semestre } from "@/lib/relatorio-infantil";

/**
 * PDF do relatório individual para a família baixar (LGPD, pedido do Francis em 04/12/2026): só
 * a família do próprio aluno, só relatório liberado, gerado na hora e sem cache. Não existe link
 * público nem cópia guardada; a equipe confere o texto na tela do app.
 * ?ano=&semestre=
 */
export async function GET(request: NextRequest, ctx: RouteContext<"/api/alunos/[id]/relatorio/pdf">) {
  try {
    const { id } = await ctx.params;
    const { papel, aluno } = await acessoRelatorio(id);
    if (papel !== "FAMILIA") throw new AuthError("O PDF do relatório é baixado só pela família do aluno.", 403);
    const ano = Number(request.nextUrl.searchParams.get("ano"));
    const semestre = Number(request.nextUrl.searchParams.get("semestre"));
    if (!Number.isInteger(ano) || (semestre !== 1 && semestre !== 2)) throw new ErroDeUsuario("Informe o ano e o semestre.");
    const linha = await prisma.relatorioInfantil.findFirst({
      where: { studentId: id, ano, semestre, liberadoEm: { not: null } },
      select: { conteudo: true },
    });
    if (!linha) throw new ErroDeUsuario("Relatório não encontrado.", 404);
    const pdf = await gerarRelatorioPdf({ nomeAluno: aluno.name, ano, semestre: semestre as Semestre, conteudo: conteudoDoBanco(linha.conteudo) });
    return new NextResponse(new Blob([Uint8Array.from(pdf)]), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${nomeArquivoRelatorio(aluno.name, ano, semestre as Semestre)}"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
