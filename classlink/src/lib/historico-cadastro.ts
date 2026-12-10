/**
 * Histórico de alterações de cadastro: compara o antes e o depois e gera uma linha por campo
 * que mudou (quem alterou, quando, valor anterior e novo). Campo que não mudou não gera linha.
 */

export type EntidadeCadastro = "ALUNO";

export interface AlteracaoCampo {
  campo: string;
  valorAnterior: string | null;
  valorNovo: string | null;
}

/** Rótulo em português de cada campo, para a tela de histórico. */
export const ROTULO_CAMPO: Record<string, string> = {
  nome: "Nome",
  turma: "Turma",
  nascimento: "Data de nascimento",
  codigoInep: "Código Censo INEP",
  turno: "Período de contratação",
  mensalidade: "Mensalidade (R$)",
  bolsista: "Isento de mensalidade (bolsista)",
  diaVencimento: "Dia de vencimento do boleto",
  boletosVencimentoAjustados: "Boletos futuros ajustados ao novo vencimento",
  primeiroMesProporcional: "Primeiro mês proporcional",
  responsavelFinanceiro: "Responsável financeiro (assina o contrato)",
};

/**
 * Campos do aluno guardados no histórico. A troca de turma é detectada pelo id (duas turmas
 * podem ter o mesmo nome em anos diferentes) e gravada como "Nome (ano)", que é legível.
 * Data como AAAA-MM-DD.
 */
export interface DadosAluno {
  nome: string;
  turma: { id: string; name: string; year: number };
  nascimento: Date | null;
  /** Opcional: chamadas antigas sem o campo não registram mudança nele. */
  codigoInep?: string | null;
  /** Turno como rótulo legível ("Integral"…); opcional, idem codigoInep. */
  turno?: string | null;
}

const dataIso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const rotuloTurma = (t: DadosAluno["turma"]) => `${t.name} (${t.year})`;

export function alteracoesAluno(antes: DadosAluno, depois: DadosAluno): AlteracaoCampo[] {
  const alteracoes: AlteracaoCampo[] = [];
  if (antes.nome !== depois.nome) alteracoes.push({ campo: "nome", valorAnterior: antes.nome, valorNovo: depois.nome });
  if (antes.turma.id !== depois.turma.id) {
    alteracoes.push({ campo: "turma", valorAnterior: rotuloTurma(antes.turma), valorNovo: rotuloTurma(depois.turma) });
  }
  const [nascAntes, nascDepois] = [dataIso(antes.nascimento), dataIso(depois.nascimento)];
  if (nascAntes !== nascDepois) alteracoes.push({ campo: "nascimento", valorAnterior: nascAntes, valorNovo: nascDepois });
  if (depois.codigoInep !== undefined && (antes.codigoInep ?? null) !== (depois.codigoInep ?? null)) {
    alteracoes.push({ campo: "codigoInep", valorAnterior: antes.codigoInep ?? null, valorNovo: depois.codigoInep ?? null });
  }
  if (depois.turno !== undefined && (antes.turno ?? null) !== (depois.turno ?? null)) {
    alteracoes.push({ campo: "turno", valorAnterior: antes.turno ?? null, valorNovo: depois.turno ?? null });
  }
  return alteracoes;
}

/** Dados financeiros do aluno guardados no histórico (mensalidade em "1234.56"; bolsista "Sim"/"Não"). */
export interface FinanceiroAluno {
  mensalidade: number | null;
  bolsista: boolean;
  /** Opcional: chamadas antigas sem o campo não registram mudança nele. */
  diaVencimento?: number | null;
  primeiroMesProporcional?: string | null;
}

const valorTexto = (v: number | null) => (v === null ? null : v.toFixed(2));
const simNao = (b: boolean) => (b ? "Sim" : "Não");

export function alteracoesFinanceiro(antes: FinanceiroAluno, depois: FinanceiroAluno): AlteracaoCampo[] {
  const alteracoes: AlteracaoCampo[] = [];
  if (valorTexto(antes.mensalidade) !== valorTexto(depois.mensalidade)) {
    alteracoes.push({ campo: "mensalidade", valorAnterior: valorTexto(antes.mensalidade), valorNovo: valorTexto(depois.mensalidade) });
  }
  if (antes.bolsista !== depois.bolsista) {
    alteracoes.push({ campo: "bolsista", valorAnterior: simNao(antes.bolsista), valorNovo: simNao(depois.bolsista) });
  }
  if (depois.diaVencimento !== undefined && (antes.diaVencimento ?? null) !== (depois.diaVencimento ?? null)) {
    alteracoes.push({
      campo: "diaVencimento",
      valorAnterior: antes.diaVencimento == null ? null : String(antes.diaVencimento).padStart(2, "0"),
      valorNovo: depois.diaVencimento == null ? null : String(depois.diaVencimento).padStart(2, "0"),
    });
  }
  if (depois.primeiroMesProporcional !== undefined && (antes.primeiroMesProporcional ?? null) !== (depois.primeiroMesProporcional ?? null)) {
    alteracoes.push({ campo: "primeiroMesProporcional", valorAnterior: antes.primeiroMesProporcional ?? null, valorNovo: depois.primeiroMesProporcional ?? null });
  }
  return alteracoes;
}
