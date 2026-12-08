import { NextRequest, NextResponse } from "next/server";
import { exigirDirecaoOuCoordenacao, requireRole } from "@/lib/session";
import { handleApiError } from "@/lib/http";
import { ErroDeUsuario } from "@/lib/erros";
import { MENSAGEM_SO_DIRECAO_COORDENACAO_BOLETIM } from "@/lib/equipe";
import { exigirArea } from "@/lib/visibilidade-server";
import { disciplinasDaEscola } from "@/lib/boletim";
import { alinharBoletimAvulso, avulsoParaEditavel, errosDoBoletimAvulso, localDataPadrao, pedidoAvulsoSchema } from "@/lib/boletim-modelo";
import { carregarModeloBoletim, respostaPdf } from "@/lib/boletim-pdf-server";

/**
 * Boletim avulso: para alunos que não estão cadastrados no app (ex.: 5º ano de saída).
 * Só direção e coordenação. Nome do aluno e notas são digitados na tela e vão direto para o PDF:
 * nada é gravado no banco e nenhum cadastro é criado.
 */
async function exigirQuemImprime() {
  const session = await requireRole("ADMIN", "STAFF");
  await exigirArea(session, "NOTAS");
  await exigirDirecaoOuCoordenacao(session, MENSAGEM_SO_DIRECAO_COORDENACAO_BOLETIM);
  return session;
}

/** Ponto de partida da tela: modelo da escola, disciplinas cadastradas e local/data de hoje. */
export async function GET() {
  try {
    const session = await exigirQuemImprime();
    const [modelo, disciplinas] = await Promise.all([carregarModeloBoletim(session.schoolId), disciplinasDaEscola(session.schoolId)]);
    const agora = new Date();
    return NextResponse.json({
      modelo,
      ano: Number(agora.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", year: "numeric" })),
      disciplinas: disciplinas.map((d) => d.nome),
      localData: localDataPadrao(modelo.cidade, agora),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

/**
 * PDF dos boletins avulsos digitados na tela. Não grava nada. As disciplinas saem com os nomes e a
 * ordem do app (as cadastradas em Notas), igual ao boletim dos alunos matriculados.
 */
export async function POST(request: NextRequest) {
  try {
    const session = await exigirQuemImprime();
    const pedido = pedidoAvulsoSchema.parse(await request.json());
    const doApp = (await disciplinasDaEscola(session.schoolId)).map((d) => d.nome);
    const { modelo, ano } = pedido;
    const boletins = pedido.boletins.map((b) => alinharBoletimAvulso(b, doApp));
    for (const b of boletins) {
      const erros = errosDoBoletimAvulso(b);
      if (erros.length) throw new ErroDeUsuario(boletins.length > 1 ? `${b.aluno || "Aluno sem nome"}: ${erros[0]}` : erros[0]);
    }
    const impressao = boletins.map((b, i) => avulsoParaEditavel(b, `avulso-${i + 1}`));
    const nomeBase = impressao.length === 1 ? impressao[0].aluno : `avulsos-${impressao[0].turma || "turma"}`;
    return await respostaPdf(modelo, ano, impressao, nomeBase);
  } catch (error) {
    return handleApiError(error);
  }
}
