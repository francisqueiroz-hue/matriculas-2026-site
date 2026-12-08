import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { handleApiError } from "@/lib/http";
import { AuthError } from "@/lib/session";
import { ErroDeUsuario } from "@/lib/erros";
import { acessoRelatorio } from "@/lib/relatorio-acesso";
import { gerarRelatorioPdf } from "@/lib/relatorio-pdf";
import { conteudoDoBanco, nomeArquivoRelatorio, type Semestre } from "@/lib/relatorio-infantil";

/**
 * PDF do relatório individual (Francis, 04/12/2026): a família do próprio aluno baixa o relatório
 * liberado; a direção e a coordenação baixam para imprimir (também o ainda não liberado, para
 * conferir). Professora, secretaria e auxiliares não baixam (LGPD). Gerado na hora, sem cache,
 * sem link público nem cópia guardada.
 * ?ano=&semestre=
 * Para a família, só o ano corrente do calendário (`anoFamilia`): ano diferente responde o
 * mesmo 404 de relatório inexistente. Até 31/12/2026 ela baixa o de 2026 liberado, mesmo com o
 * aluno já em turma de 2027; virado o ano, o ano anterior é só da escola, mesmo com o aluno
 * matriculado — quem não baixou no ano, não baixa mais. Direção e coordenação baixam qualquer
 * ano, inclusive o anterior.
 */
export async function GET(request: NextRequest, ctx: RouteContext<"/api/alunos/[id]/relatorio/pdf">) {
  try {
    const { id } = await ctx.params;
    const { papel, aluno, anoFamilia } = await acessoRelatorio(id);
    if (papel === "PROFESSORA") throw new AuthError("O PDF do relatório é baixado pela família, pela direção e pela coordenação.", 403);
    const ano = Number(request.nextUrl.searchParams.get("ano"));
    const semestre = Number(request.nextUrl.searchParams.get("semestre"));
    if (!Number.isInteger(ano) || (semestre !== 1 && semestre !== 2)) throw new ErroDeUsuario("Informe o ano e o semestre.");
    if (papel === "FAMILIA" && ano !== anoFamilia) throw new ErroDeUsuario("Relatório não encontrado.", 404);
    const linha = await prisma.relatorioInfantil.findFirst({
      where: { studentId: id, ano, semestre, ...(papel === "FAMILIA" ? { liberadoEm: { not: null } } : {}) },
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
