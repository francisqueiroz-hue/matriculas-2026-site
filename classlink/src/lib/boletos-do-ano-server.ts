// Boletos do ano emitidos pela própria família (servidor). A família, em Faturas, emite de uma
// vez no Banco Inter as parcelas do ano do contrato assinado (uma por mês, vencimento dia 05).
// Só acontece com tudo isto ao mesmo tempo:
// - a direção ligou a opção (School.familiaEmiteBoletosAno, desligada por padrão);
// - o Inter está configurado e o aluno está liberado no Inter (lista de piloto, quando existe);
// - quem pede é o responsável financeiro do aluno, com CPF e endereço completos;
// - o contrato do ano está completo (renovado) e tem valor de parcela, ou é o contrato da
//   renovação 2027 assinado em branco, com o valor corrigido (ver condicoesDeCobranca);
// - os anos anteriores ao do contrato estão quitados (trava de renovação).
// Nada é criado para dezembro/2026 ou meses fora do contrato; mês que a escola já lançou com
// outro valor não é tocado.
import { prisma } from "@/lib/prisma";
import { anoLetivoCorrente, ultimoAnoLiberado } from "@/lib/ano-letivo";
import { escolaEhDemonstracao } from "@/lib/escola-demonstracao";
import { alunoLiberadoNoInter, isBancoInterConfigured } from "@/lib/banco-inter";
import { camposFaltandoNoEndereco, emitirBoletoNoInter } from "@/lib/boleto-emissao";
import { destinosDosAlunos } from "@/lib/contratos-server";
import { executarComLimite } from "@/lib/concorrencia";
import { ErroDeUsuario } from "@/lib/erros";
import { STATUS_CONTRATO_COBRAVEL, condicoesDeCobranca, planoDoAno, type MesDoAno } from "@/lib/boletos-do-ano";
import { mensagemPendenciaRenovacao, pendenciasRenovacao } from "@/lib/renovacao-pendencia-server";
import { CAMPANHA_REMATRICULA } from "@/lib/rematricula";

/** Emissões simultâneas no Inter: o lote de 12 cabe no tempo da função sem forçar o banco. */
const EMISSOES_SIMULTANEAS = 3;

export interface AnoDoAluno {
  studentId: string;
  alunoNome: string;
  anoLetivo: number;
  parcela: number | null;
  /** Motivo de não poder emitir nada para este aluno (null = pode, nos meses A_EMITIR). */
  bloqueio: string | null;
  meses: MesDoAno[];
}

export interface EstadoBoletosDoAno {
  /** A opção aparece para a família (direção ligou e o Inter está configurado). */
  disponivel: boolean;
  alunos: AnoDoAluno[];
}

type Endereco = Partial<Record<"cep" | "logradouro" | "numero" | "bairro" | "cidade" | "uf", unknown>>;

export async function opcaoLigada(schoolId: string): Promise<boolean> {
  if (!isBancoInterConfigured() || (await escolaEhDemonstracao(schoolId))) return false;
  const escola = await prisma.school.findUnique({ where: { id: schoolId }, select: { familiaEmiteBoletosAno: true } });
  return Boolean(escola?.familiaEmiteBoletosAno);
}

/** O que cada filho do responsável tem para emitir no ano do contrato assinado. */
export async function estadoBoletosDoAno(guardianId: string, schoolId: string, hoje: Date): Promise<EstadoBoletosDoAno> {
  if (!(await opcaoLigada(schoolId))) return { disponivel: false, alunos: [] };

  const [responsavel, vinculos] = await Promise.all([
    prisma.user.findUnique({ where: { id: guardianId }, select: { cpf: true, enderecoCobranca: true, active: true } }),
    prisma.guardianStudent.findMany({
      where: { guardianId, student: { schoolId, deletedAt: null } },
      select: { student: { select: { id: true, name: true, bolsista: true, mensalidadeValor: true, primeiroMesProporcional: true, class: { select: { year: true } } } } },
    }),
  ]);
  const alunos = vinculos.map((v) => v.student);
  if (alunos.length === 0) return { disponivel: true, alunos: [] };

  const endereco = (responsavel?.enderecoCobranca ?? null) as Endereco | null;
  const semDados =
    !responsavel?.cpf || !endereco || camposFaltandoNoEndereco(endereco).length > 0
      ? "Cadastre CPF e endereço completos em “Editar dados de cobrança” para emitir."
      : null;

  const ids = alunos.map((a) => a.id);
  const anoAtual = hoje.getFullYear();
  // Fechamento do ano anterior: o corte é o ano da turma atual de cada aluno, não o
  // ano-calendário. Contrato futuro continua emitível (2027 >= turma 2026, rematrícula);
  // contrato de ano anterior ao da turma não gera mais boletos para a família.
  const [destinos, contratos, boletos] = await Promise.all([
    destinosDosAlunos(ids),
    prisma.contrato.findMany({
      where: {
        status: STATUS_CONTRATO_COBRAVEL,
        modelo: { not: null },
        OR: alunos.map((a) => ({ studentId: a.id, anoLetivo: { gte: Math.max(a.class.year, anoLetivoCorrente(hoje)) } })),
      },
      orderBy: [{ anoLetivo: "desc" }, { updatedAt: "desc" }],
      select: { studentId: true, anoLetivo: true, modelo: true, condicoes: true },
    }),
    prisma.boleto.findMany({
      where: { OR: alunos.map((a) => ({ studentId: a.id, mesReferencia: { gte: `${Math.max(a.class.year, anoLetivoCorrente(hoje))}-01` } })) },
      select: { studentId: true, mesReferencia: true, valor: true, status: true, codigoSolicitacao: true, porResponsavelFinanceiro: true, destinatarioId: true },
    }),
  ]);

  // Trava de renovação: contrato do ano seguinte assinado não gera boleto enquanto o
  // ano anterior não estiver quitado.
  const pendencias = await pendenciasRenovacao(
    prisma,
    schoolId,
    alunos.flatMap((a) => {
      const contrato = contratos.find((c) => c.studentId === a.id);
      return contrato && contrato.anoLetivo >= CAMPANHA_REMATRICULA.ano ? [{ studentId: a.id, anoDestino: contrato.anoLetivo }] : [];
    }),
  );

  const resultado: AnoDoAluno[] = [];
  for (const aluno of alunos) {
    // O contrato mais recente assinado deste ano letivo em diante (o de 2027, hoje).
    const contrato = contratos.find((c) => c.studentId === aluno.id);
    const vazio = { studentId: aluno.id, alunoNome: aluno.name, parcela: null, meses: [] as MesDoAno[] };
    if (!contrato) {
      // Sem contrato do ano liberado: o ano mostrado é esse (2027 em jan/2027), nunca
      // o seguinte ainda não liberado (2028 — Francis, 01/01/2027).
      resultado.push({
        ...vazio,
        anoLetivo: Math.min(Math.max(aluno.class.year, anoAtual + 1), ultimoAnoLiberado(hoje)),
        bloqueio: "O contrato do próximo ano ainda não está assinado.",
      });
      continue;
    }
    const destino = destinos.get(aluno.id);
    let bloqueio: string | null = null;
    if (pendencias.has(aluno.id)) bloqueio = mensagemPendenciaRenovacao(aluno.name, contrato.anoLetivo);
    else if (aluno.bolsista) bloqueio = "Aluno isento de mensalidade: não há boletos a emitir.";
    else if (!alunoLiberadoNoInter(aluno.id)) bloqueio = "A emissão pelo app ainda não foi liberada para este aluno.";
    else if (destino?.ids[0] !== guardianId) bloqueio = "Só o responsável financeiro do aluno emite os boletos.";
    else if (!responsavel?.active) bloqueio = "Conta desativada.";
    else if (semDados) bloqueio = semDados;

    const condicoes = condicoesDeCobranca(contrato, {
      mensalidadeValor: aluno.mensalidadeValor === null ? null : Number(aluno.mensalidadeValor),
      bolsista: aluno.bolsista,
    });
    const plano = planoDoAno(
      // O cadastro manda no proporcional (a direção pode configurar depois do contrato);
      // sem ele, vale o gravado no contrato.
      { ...condicoes, primeiroMesProporcional: aluno.primeiroMesProporcional ?? condicoes.primeiroMesProporcional },
      boletos
        .filter((b) => b.studentId === aluno.id)
        .map((b) => ({ ...b, valor: Number(b.valor) })),
      hoje,
      guardianId,
    );
    resultado.push({
      studentId: aluno.id,
      alunoNome: aluno.name,
      anoLetivo: contrato.anoLetivo,
      parcela: plano.parcela,
      bloqueio: bloqueio ?? plano.bloqueio,
      meses: plano.meses,
    });
  }
  return { disponivel: true, alunos: resultado };
}

export interface ResultadoEmissaoDoAno {
  emitidos: number;
  erros: number;
  /** Primeiro motivo de erro do Inter, para mostrar à família. */
  erro?: string;
}

/**
 * Emite no Inter os meses A_EMITIR do aluno. Recalcula tudo no servidor (não confia na tela):
 * cria o lançamento do mês que ainda não existe (com o valor do contrato) e emite; o que a
 * escola já lançou com o mesmo valor é só emitido. Emissão duplicada é barrada pela reserva de
 * `emitirBoletoNoInter` e pelo índice único (aluno, mês).
 */
export async function emitirBoletosDoAno(guardianId: string, schoolId: string, studentId: string, hoje: Date): Promise<ResultadoEmissaoDoAno> {
  const estado = await estadoBoletosDoAno(guardianId, schoolId, hoje);
  if (!estado.disponivel) throw new ErroDeUsuario("A emissão dos boletos do ano pelo app não está ligada pela escola.", 409);
  const aluno = estado.alunos.find((a) => a.studentId === studentId);
  if (!aluno) throw new ErroDeUsuario("Aluno não encontrado entre os seus.", 404);
  if (aluno.bloqueio) throw new ErroDeUsuario(aluno.bloqueio, 409);
  const aEmitir = aluno.meses.filter((m) => m.situacao === "A_EMITIR");
  if (aEmitir.length === 0) return { emitidos: 0, erros: 0 };

  const responsavel = await prisma.user.findUniqueOrThrow({ where: { id: guardianId }, select: { name: true, cpf: true, enderecoCobranca: true } });
  const resultado: ResultadoEmissaoDoAno = { emitidos: 0, erros: 0 };

  const tarefas = aEmitir.map((mes) => async () => {
    const [a, m, d] = mes.vencimento.split("-").map(Number);
    const vencimento = new Date(a, m - 1, d, 12, 0, 0);
    let boleto = await prisma.boleto.findUnique({ where: { studentId_mesReferencia: { studentId, mesReferencia: mes.mesReferencia } } });
    if (!boleto) {
      try {
        boleto = await prisma.boleto.create({
          data: {
            studentId,
            schoolId,
            mesReferencia: mes.mesReferencia,
            valor: mes.valor,
            vencimento,
            status: "PENDENTE",
            porResponsavelFinanceiro: true,
            destinatarioId: guardianId,
          },
        });
      } catch {
        // Criado agora por outra requisição (dois toques, ou o lançamento mensal da escola).
        boleto = await prisma.boleto.findUnique({ where: { studentId_mesReferencia: { studentId, mesReferencia: mes.mesReferencia } } });
      }
    }
    if (!boleto || boleto.codigoSolicitacao || Math.round(Number(boleto.valor) * 100) !== Math.round(mes.valor * 100)) return;
    const r = await emitirBoletoNoInter(boleto, aluno.alunoNome, responsavel);
    if (r.ok) resultado.emitidos++;
    else {
      resultado.erros++;
      resultado.erro ??= r.erro;
    }
  });
  await executarComLimite(tarefas, EMISSOES_SIMULTANEAS);
  console.info("boletos do ano", { studentId, ano: aluno.anoLetivo, emitidos: resultado.emitidos, erros: resultado.erros });
  return resultado;
}
