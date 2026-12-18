import type { FuncaoEquipe, Role } from "@prisma/client";

export const FUNCOES_EQUIPE: FuncaoEquipe[] = ["DIRECAO", "SECRETARIA", "COORDENACAO", "PROFESSOR", "AUXILIAR"];

export const FUNCAO_LABEL: Record<FuncaoEquipe, string> = {
  DIRECAO: "Direção",
  SECRETARIA: "Secretaria",
  COORDENACAO: "Coordenação",
  PROFESSOR: "Professor(a)",
  AUXILIAR: "Auxiliar",
};

/**
 * Perfil de acesso correspondente à função: direção e secretaria administram a escola
 * (a secretaria sem financeiro e contratos, ver `ehDirecao`); coordenação lança notas.
 */
export function perfilDaFuncao(funcao: FuncaoEquipe): { role: Role; isCoordenacao: boolean } {
  if (funcao === "DIRECAO" || funcao === "SECRETARIA") return { role: "ADMIN", isCoordenacao: false };
  return { role: "STAFF", isCoordenacao: funcao === "COORDENACAO" };
}

/** Função para exibir — cadastros antigos (sem função) deduzem pelo perfil. */
export function funcaoDoUsuario(user: { funcao: FuncaoEquipe | null; role: Role; isCoordenacao: boolean }): FuncaoEquipe | null {
  if (user.funcao) return user.funcao;
  if (user.role === "ADMIN") return "DIRECAO";
  if (user.role === "STAFF") return user.isCoordenacao ? "COORDENACAO" : "PROFESSOR";
  return null;
}

/**
 * Direção: a única função com acesso ao financeiro (mensalidades, boletos, baixas, conferência),
 * aos contratos (com valores), aos lembretes de cobrança e à configuração técnica do aplicativo
 * (avisos/Firebase/WhatsApp e saúde do sistema — Francis, 18/12/2026). Perfil ADMIN com função Direção ou
 * sem função (cadastro antigo de diretor). A Secretaria é ADMIN, mas não é Direção.
 */
export function ehDirecao(user: { role: Role; funcao: FuncaoEquipe | null }): boolean {
  return user.role === "ADMIN" && (user.funcao === null || user.funcao === "DIRECAO");
}

export const MENSAGEM_SO_DIRECAO =
  "Somente a direção tem acesso ao financeiro, às mensalidades, aos contratos e à configuração do aplicativo. Peça à direção.";

/** Secretaria: administra cadastros (ADMIN), mas não é direção. */
export function ehSecretaria(user: { role: Role; funcao: FuncaoEquipe | null }): boolean {
  return user.role === "ADMIN" && user.funcao === "SECRETARIA";
}

/**
 * Contatos/cadastro da equipe (regra do Francis, 18/12/2026): a secretaria só edita
 * professores e auxiliares — não direção, não coordenação e nem outra secretaria (inclusive
 * ela mesma pela tela Equipe; o próprio celular/nome ela ajusta na própria conta). Sem isso,
 * ela trocaria celular/senha de um superior ou de uma colega e travaria o acesso deles.
 * Vale para editar, redefinir/enviar acesso e cadastrar: criar coordenação ou secretaria, ou
 * promover um professor a essas funções, seria o mesmo desvio por outra porta. Desativar ou
 * excluir qualquer pessoa da equipe — inclusive professor/auxiliar — a secretaria também não
 * faz (Francis, 18/12/2026: evitar exclusão proposital); só a direção. A direção edita toda a
 * equipe; a coordenação continua sem acesso à tela Equipe (regra atual).
 */
export const FUNCOES_QUE_SECRETARIA_EDITA: FuncaoEquipe[] = ["PROFESSOR", "AUXILIAR"];

export function secretariaPodeEditarFuncao(funcao: FuncaoEquipe | null | undefined): boolean {
  return funcao != null && FUNCOES_QUE_SECRETARIA_EDITA.includes(funcao);
}

/** Pode mexer no cadastro de alguém da equipe (alvo já deduzido p/ cadastros antigos). */
export function podeEditarCadastroEquipe(
  quem: { role: Role; funcao: FuncaoEquipe | null },
  alvo: { role: Role; funcao: FuncaoEquipe | null; isCoordenacao: boolean },
  novaFuncao?: FuncaoEquipe | null,
): boolean {
  if (ehDirecao(quem)) return true;
  if (!ehSecretaria(quem)) return false;
  return secretariaPodeEditarFuncao(funcaoDoUsuario(alvo)) && (novaFuncao == null || secretariaPodeEditarFuncao(novaFuncao));
}

export const MENSAGEM_SECRETARIA_SO_PROFESSORES_AUXILIARES =
  "A secretaria só edita o cadastro de professores e auxiliares. Para direção, coordenação ou secretaria, peça à direção.";

/** Desativar/excluir alguém da equipe: só a direção (secretaria cadastra e edita, não apaga). */
export function podeDesativarOuExcluirCadastroEquipe(quem: { role: Role; funcao: FuncaoEquipe | null }): boolean {
  return ehDirecao(quem);
}

/** Excluir/desativar cadastro (aluno, responsável, solicitação, disciplina, conversa): só direção. */
export const MENSAGEM_SO_DIRECAO_EXCLUI =
  "Somente a direção pode excluir ou desativar cadastros. A secretaria cadastra e edita; peça à direção.";
export const MENSAGEM_VINCULAR_RESPONSAVEL_EXISTENTE =
  "Vincular um responsável que já existe a outro aluno é só da direção. A secretaria cadastra responsável novo; peça à direção.";
export const MENSAGEM_CELULAR_RESPONSAVEL_SO_DIRECAO =
  "Trocar o celular de um responsável é só da direção (o celular é o login da família). Peça à direção.";

export const MENSAGEM_SO_DIRECAO_DESATIVA_EXCLUI_EQUIPE =
  "Somente a direção pode desativar ou excluir alguém da equipe. A secretaria cadastra e edita professores e auxiliares.";

/** Dados do perfil usados nas regras de acesso (lidos do banco, nunca só do token). */
export interface PerfilAcesso {
  role: Role;
  funcao: FuncaoEquipe | null;
  isCoordenacao: boolean;
}

/** Coordenação pedagógica: equipe (STAFF) marcada como coordenação. */
export function ehCoordenacao(user: PerfilAcesso): boolean {
  return user.role === "STAFF" && user.isCoordenacao;
}

/** Auxiliar: equipe com a função Auxiliar (sem coordenação). */
export function ehAuxiliar(user: PerfilAcesso): boolean {
  return user.role === "STAFF" && !user.isCoordenacao && user.funcao === "AUXILIAR";
}

/**
 * Gestão da escola: direção, secretaria (ADMIN) e coordenação. Publica para a escola toda e em
 * qualquer turma, marca frequência de qualquer turma e cuida do que as outras pessoas da equipe
 * criaram. Financeiro, contratos e lembretes continuam só com a direção (`ehDirecao`).
 */
export function ehGestao(user: PerfilAcesso): boolean {
  return user.role === "ADMIN" || ehCoordenacao(user);
}

/** Lançar notas (e cadastrar disciplinas): só direção e coordenação. A secretaria não lança. */
export function podeLancarNotas(user: PerfilAcesso): boolean {
  return ehDirecao(user) || ehCoordenacao(user);
}

/**
 * Professores publicam no mural, comunicados, enquetes e agenda das próprias turmas?
 * Matriz da escola (18/11/2026): professores e auxiliares só veem; quem publica é a gestão.
 * Auxiliares nunca publicam, qualquer que seja este valor.
 */
export const PROFESSORES_PUBLICAM = false;

/** Pode publicar no mural, comunicados, enquetes e agenda (a turma ainda é conferida na rota). */
export function podePublicar(user: PerfilAcesso): boolean {
  if (ehGestao(user)) return true;
  return PROFESSORES_PUBLICAM && user.role === "STAFF" && !ehAuxiliar(user);
}

export const MENSAGEM_SO_NOTAS = "Somente a direção e a coordenação lançam notas.";
export const MENSAGEM_SO_GESTAO_PUBLICA = "Somente a direção, a secretaria e a coordenação publicam aqui.";
export const MENSAGEM_SO_GESTAO_ESCOLA = "Somente a direção, a secretaria e a coordenação publicam para toda a escola.";

/** Perfil a partir do usuário da tela (UserContext) ou de um cadastro com campos opcionais. */
export function perfilAcessoDe(user: { role: string; funcao?: FuncaoEquipe | null; isCoordenacao?: boolean | null }): PerfilAcesso {
  return { role: user.role as Role, funcao: user.funcao ?? null, isCoordenacao: Boolean(user.isCoordenacao) };
}

/** Direção (sem a secretaria) ou coordenação. */
export function ehDirecaoOuCoordenacao(user: PerfilAcesso): boolean {
  return ehDirecao(user) || ehCoordenacao(user);
}

/**
 * Responde as enquetes internas (regra do Francis, 18/11/2026): professores, auxiliares,
 * coordenação e secretaria. A direção cria e acompanha; quem criou a enquete não responde a
 * própria (ver `respondeEstaEnquete`).
 */
export function respondeEnqueteInterna(user: PerfilAcesso): boolean {
  if (user.role === "STAFF") return user.funcao !== "DIRECAO";
  if (user.role === "ADMIN") return user.funcao === "SECRETARIA";
  return false;
}

/** Criar enquete interna (para a equipe): só direção e coordenação. */
export const podeCriarEnqueteInterna = ehDirecaoOuCoordenacao;

/** Escrever para toda a equipe (Mensagens): só direção e coordenação; todos da equipe respondem. */
export const podeEscreverParaEquipe = ehDirecaoOuCoordenacao;

/** Exportar o boletim em PDF para impressão: só direção e coordenação (famílias e professores só consultam). */
export const podeExportarBoletim = ehDirecaoOuCoordenacao;

export const MENSAGEM_SO_DIRECAO_COORDENACAO_ENQUETE_INTERNA = "Somente a direção e a coordenação criam enquetes para a equipe.";
export const MENSAGEM_SO_DIRECAO_COORDENACAO_EQUIPE = "Somente a direção e a coordenação escrevem para toda a equipe.";
export const MENSAGEM_SO_DIRECAO_COORDENACAO_BOLETIM = "Somente a direção e a coordenação exportam o boletim para impressão.";

/**
 * Histórico escolar (regra do Francis, 26/11/2026): direção e coordenação emitem (preenchem,
 * salvam e geram o PDF); a secretaria só visualiza. Professores, auxiliares e famílias não
 * acessam (o histórico traz notas de todos os anos e dados pessoais).
 */
export const podeVerHistorico = ehGestao;
export const podeEmitirHistorico = ehDirecaoOuCoordenacao;

/**
 * Calendário escolar (regra do Francis, 08/12/2026): direção e coordenação editam as datas no
 * próprio aplicativo; secretaria, professores, auxiliares e famílias só visualizam e imprimem.
 */
export const podeEditarCalendario = ehDirecaoOuCoordenacao;
export const MENSAGEM_SO_DIRECAO_COORDENACAO_CALENDARIO =
  "Somente a direção e a coordenação editam o calendário escolar.";
export const MENSAGEM_SO_GESTAO_HISTORICO = "Somente a direção, a secretaria e a coordenação acessam o histórico escolar.";
export const MENSAGEM_SO_DIRECAO_COORDENACAO_HISTORICO = "Somente a direção e a coordenação emitem o histórico escolar. A secretaria só visualiza.";
