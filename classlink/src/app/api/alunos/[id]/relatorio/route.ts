import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { handleApiError } from "@/lib/http";
import { ErroDeUsuario } from "@/lib/erros";
import { notifyUsers } from "@/lib/push";
import { acessoRelatorio, exigirEscola, exigirEscreve, podeGravarTextoIgual, responsaveisDoAluno } from "@/lib/relatorio-acesso";
import {
  CODIGO_TEXTO_IGUAL_CONFIRMAVEL,
  ROTULO_SEMESTRE,
  acaoRelatorioSchema,
  anoAtualNaEscola,
  anoPermitido,
  avisoRelatorioFamilia,
  conteudoDoBanco,
  pendenciasParaLiberar,
  relatorioDoBanco,
  relatorioTemTexto,
  salvarRelatorioSchema,
  trechosRepetidos,
  type Semestre,
} from "@/lib/relatorio-infantil";

const SEM_CACHE = { "Cache-Control": "private, no-store" };

const SELECT_RELATORIO = {
  ano: true,
  semestre: true,
  conteudo: true,
  lancadoPorNome: true,
  liberadoEm: true,
  liberadoPorNome: true,
  atualizadoEm: true,
} as const;

/** Lê o corpo como JSON; a tela recebe a frase da regra, não "Dados inválidos". */
async function lerCorpo<T>(request: NextRequest, schema: { safeParse: (v: unknown) => { success: true; data: T } | { success: false; error: { issues: { message: string }[] } } }): Promise<T> {
  let corpo: unknown;
  try {
    corpo = await request.json();
  } catch {
    throw new ErroDeUsuario("Dados inválidos");
  }
  const lido = schema.safeParse(corpo);
  if (!lido.success) throw new ErroDeUsuario(lido.error.issues[0]?.message ?? "Dados inválidos");
  return lido.data;
}

/**
 * A escola escreve até o ano seguinte. Em ano anterior, só completa/edita ano que já tem
 * relatório lançado na escola (o mesmo critério do seletor): ano anterior vazio não é criado
 * pela API. Liberar/recolher/excluir já pressupõem um relatório existente.
 */
async function exigirAnoDeEscrita(ano: number, schoolId: string, criarSeNaoExistir = false) {
  if (!anoPermitido(ano)) {
    throw new ErroDeUsuario("Ano letivo inválido: lance o relatório até o ano seguinte.");
  }
  if (criarSeNaoExistir && ano < anoAtualNaEscola()) {
    const lancado = await prisma.relatorioInfantil.findFirst({
      where: { schoolId, ano },
      select: { id: true },
    });
    if (!lancado) {
      throw new ErroDeUsuario("Ano anterior sem relatório lançado não está disponível para lançamento.");
    }
  }
}

/**
 * Relatórios do aluno, do mais recente para o mais antigo. Direção, coordenação e a professora da
 * turma veem todos os anos (inclusive os ainda não liberados e os de ano anterior, que a
 * escola pode completar e editar); a família vê só os liberados do próprio filho e só os do
 * ano corrente do calendário (`anoFamilia`) — até 31/12/2026, o de 2026, mesmo com o aluno já
 * em turma de 2027; virado o ano, o ano anterior não volta para a família, mesmo com o aluno
 * matriculado.
 */
export async function GET(_request: NextRequest, ctx: RouteContext<"/api/alunos/[id]/relatorio">) {
  try {
    const { id } = await ctx.params;
    const { papel, aluno, anoFamilia } = await acessoRelatorio(id);
    const linhas = await prisma.relatorioInfantil.findMany({
      where: {
        studentId: id,
        ...(papel === "FAMILIA" ? { liberadoEm: { not: null }, ano: anoFamilia } : {}),
      },
      orderBy: [{ ano: "desc" }, { semestre: "desc" }],
      select: SELECT_RELATORIO,
    });
    return NextResponse.json(
      { papel, aluno: { id: aluno.id, name: aluno.name, turma: aluno.class?.name ?? null }, relatorios: linhas.map(relatorioDoBanco) },
      { headers: SEM_CACHE },
    );
  } catch (error) {
    return handleApiError(error);
  }
}

/**
 * Lança ou corrige o relatório de UM aluno em um semestre. A professora da turma digita o
 * rascunho (só enquanto não foi liberado); direção e coordenação corrigem a qualquer tempo. Não existe
 * lançamento em grupo: a rota recebe um aluno pelo caminho, o corpo não aceita lista de alunos, e
 * texto igual ao de outro aluno no mesmo semestre é recusado (409). Exceção (Francis, 07/12/2026):
 * a direção pode gravar mesmo assim, confirmando na tela (`confirmarTextoIgual`).
 */
export async function PUT(request: NextRequest, ctx: RouteContext<"/api/alunos/[id]/relatorio">) {
  try {
    const { id } = await ctx.params;
    const { session, papel, aluno } = await acessoRelatorio(id);
    exigirEscreve(papel);
    const { ano, semestre, conteudo, confirmarTextoIgual } = await lerCorpo(request, salvarRelatorioSchema);
    await exigirAnoDeEscrita(ano, session.schoolId, true);
    if (!relatorioTemTexto(conteudo)) throw new ErroDeUsuario("Escreva ao menos um campo de experiência ou as considerações finais antes de salvar.");

    const outros = await prisma.relatorioInfantil.findMany({
      where: { schoolId: session.schoolId, ano, semestre, studentId: { not: id } },
      select: { conteudo: true, student: { select: { name: true } } },
    });
    for (const outro of outros) {
      const repetidos = trechosRepetidos(
        { nome: aluno.name, conteudo },
        { nome: outro.student.name, conteudo: conteudoDoBanco(outro.conteudo) },
      );
      if (repetidos.length) {
        const mensagem = `O texto de "${repetidos[0]}" é igual ao do relatório de ${outro.student.name}.`;
        if (await podeGravarTextoIgual(session)) {
          if (confirmarTextoIgual) break;
          return NextResponse.json(
            { error: `${mensagem} Gravar mesmo assim?`, codigo: CODIGO_TEXTO_IGUAL_CONFIRMAVEL },
            { status: 409, headers: SEM_CACHE },
          );
        }
        throw new ErroDeUsuario(`${mensagem} O relatório é individual: escreva o texto de cada criança.`, 409);
      }
    }

    // Já liberado: a família vê a correção na hora, então o relatório continua completo.
    const existente = await prisma.relatorioInfantil.findUnique({
      where: { studentId_ano_semestre: { studentId: id, ano, semestre } },
      select: { liberadoEm: true },
    });
    if (existente?.liberadoEm && papel !== "ESCOLA") {
      throw new ErroDeUsuario("Este relatório já foi liberado para a família. Correções agora só pela direção ou pela coordenação.", 403);
    }
    const faltas = existente?.liberadoEm ? pendenciasParaLiberar(conteudo) : [];
    if (faltas.length) throw new ErroDeUsuario(`Este relatório já está liberado para a família. Preencha: ${faltas.join("; ")}.`);

    const lancadoPorNome = session.name || "Escola";
    const salvo = await prisma.relatorioInfantil.upsert({
      where: { studentId_ano_semestre: { studentId: id, ano, semestre } },
      create: { schoolId: session.schoolId, studentId: id, ano, semestre, conteudo, lancadoPorNome },
      update: { conteudo, lancadoPorNome },
      select: SELECT_RELATORIO,
    });
    return NextResponse.json({ relatorio: relatorioDoBanco(salvo) }, { headers: SEM_CACHE });
  } catch (error) {
    return handleApiError(error);
  }
}

/**
 * Libera o relatório para a família (ou recolhe, se foi liberado por engano). Só direção e
 * coordenação. Na primeira liberação a família recebe um aviso no app, sem o conteúdo.
 */
export async function PATCH(request: NextRequest, ctx: RouteContext<"/api/alunos/[id]/relatorio">) {
  try {
    const { id } = await ctx.params;
    const { session, papel, aluno } = await acessoRelatorio(id);
    exigirEscola(papel);
    const { ano, semestre, acao } = await lerCorpo(request, acaoRelatorioSchema);
    await exigirAnoDeEscrita(ano, session.schoolId);
    const chave = { studentId_ano_semestre: { studentId: id, ano, semestre } };
    const atual = await prisma.relatorioInfantil.findUnique({ where: chave, select: { conteudo: true, liberadoEm: true, familiaAvisadaEm: true } });
    if (!atual) throw new ErroDeUsuario(`Não há relatório lançado no ${ROTULO_SEMESTRE[semestre as Semestre]} de ${ano}.`, 404);

    if (acao === "RECOLHER") {
      const salvo = await prisma.relatorioInfantil.update({ where: chave, data: { liberadoEm: null, liberadoPorNome: null }, select: SELECT_RELATORIO });
      return NextResponse.json({ relatorio: relatorioDoBanco(salvo), familiaAvisada: false }, { headers: SEM_CACHE });
    }

    const faltas = pendenciasParaLiberar(conteudoDoBanco(atual.conteudo));
    if (faltas.length) throw new ErroDeUsuario(`Antes de liberar, preencha: ${faltas.join("; ")}.`);
    const salvo = await prisma.relatorioInfantil.update({
      where: chave,
      data: { liberadoEm: atual.liberadoEm ?? new Date(), liberadoPorNome: session.name || "Escola" },
      select: SELECT_RELATORIO,
    });

    let familiaAvisada = false;
    // A família só vê o relatório do ano corrente: liberar ano anterior (só a escola acessa) ou
    // ano seguinte (ela só abre quando o calendário virar) não gera aviso de algo que ela ainda
    // não consegue abrir.
    if (ano === anoAtualNaEscola() && !atual.familiaAvisadaEm) {
      // Marca antes de enviar: dois cliques ao mesmo tempo não avisam duas vezes.
      const marcado = await prisma.relatorioInfantil.updateMany({
        where: { studentId: id, ano, semestre, familiaAvisadaEm: null },
        data: { familiaAvisadaEm: new Date() },
      });
      if (marcado.count > 0) {
        familiaAvisada = true;
        try {
          const ids = await responsaveisDoAluno(id);
          await notifyUsers(ids, { ...avisoRelatorioFamilia(aluno.name, ano, semestre as Semestre), url: `/dashboard/relatorio?aluno=${id}` });
        } catch (err) {
          // O aviso não pode desfazer a liberação.
          console.error("Falha ao avisar a família sobre o relatório", err);
        }
      }
    }
    return NextResponse.json({ relatorio: relatorioDoBanco(salvo), familiaAvisada }, { headers: SEM_CACHE });
  } catch (error) {
    return handleApiError(error);
  }
}

/** Apaga um relatório lançado por engano, desde que ainda não liberado. ?ano=&semestre= */
export async function DELETE(request: NextRequest, ctx: RouteContext<"/api/alunos/[id]/relatorio">) {
  try {
    const { id } = await ctx.params;
    const { session, papel } = await acessoRelatorio(id);
    exigirEscola(papel);
    const ano = Number(request.nextUrl.searchParams.get("ano"));
    const semestre = Number(request.nextUrl.searchParams.get("semestre"));
    if (!Number.isInteger(ano) || (semestre !== 1 && semestre !== 2)) throw new ErroDeUsuario("Informe o ano e o semestre.");
    await exigirAnoDeEscrita(ano, session.schoolId);
    const { count } = await prisma.relatorioInfantil.deleteMany({ where: { studentId: id, ano, semestre, liberadoEm: null } });
    if (count === 0) throw new ErroDeUsuario("Não há rascunho para apagar (relatório liberado precisa ser recolhido antes).", 404);
    return NextResponse.json({ ok: true }, { headers: SEM_CACHE });
  } catch (error) {
    return handleApiError(error);
  }
}
