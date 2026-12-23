/**
 * Travas contra exclusão em cascata e contra a tomada da conta de uma família
 * (auditoria de permissões, Francis, 18/12/2026).
 */

/** Excluir turma: recusado se houver qualquer aluno ligado a ela (apagaria tudo do aluno). */
export const MENSAGEM_TURMA_COM_ALUNOS =
  "Esta turma tem alunos (atuais, excluídos ou de anos anteriores). Excluir a turma apagaria esses alunos com boletos, contratos, notas e frequência, por isso não é permitido. Mova os alunos para outra turma antes.";

/** Excluir disciplina: recusado se houver nota ou prova final lançada (apagaria todas). */
export const MENSAGEM_DISCIPLINA_COM_NOTAS =
  "Esta disciplina tem notas lançadas. Excluí-la apagaria as notas e as provas finais de todos os alunos, por isso não é permitido.";

/** Trocar o celular e gerar senha nova no mesmo pedido: só a direção. */
export const MENSAGEM_CELULAR_E_SENHA_JUNTOS =
  "Troque o celular e gere a senha nova em momentos separados. Se precisar fazer os dois agora, peça à direção.";

/** Gerar senha logo depois de outra pessoa (não direção) trocar o celular: só a direção. */
export const MENSAGEM_CELULAR_TROCADO_HA_POUCO =
  "O celular desta pessoa foi trocado nas últimas 24 horas. Por segurança, só a direção gera a senha nova agora.";

/** Responsável sem celular: a senha não teria como chegar a ele; só a direção gera e entrega. */
export const MENSAGEM_RESPONSAVEL_SEM_CELULAR =
  "Este responsável não tem celular cadastrado, então a senha nova não teria como chegar a ele. Cadastre o celular ou peça à direção.";

/** A secretaria não escolhe a senha de um responsável novo: o app gera e envia. */
export const MENSAGEM_SENHA_RESPONSAVEL_SO_DIRECAO =
  "Só a direção pode definir a senha de um responsável. Deixe em branco: o app gera e envia pelo WhatsApp.";

/** Janela em que um celular trocado por quem não é direção impede gerar senha nova. */
export const JANELA_CELULAR_TROCADO_MS = 24 * 60 * 60 * 1000;

/** Entidade e campos do histórico (AlteracaoCadastro) para o cadastro de pessoas (login). */
export const ENTIDADE_USUARIO = "USUARIO";
export const CAMPO_CELULAR = "celular";
export const CAMPO_SENHA = "senha";

/**
 * A senha provisória de um responsável só aparece no painel para a direção. Para quem não é
 * direção (secretaria), se o WhatsApp falhar a senha não volta na resposta: com ela, a pessoa
 * entraria como a família e veria boletos e contrato, que são só da direção. Senha de equipe
 * (professor, auxiliar) segue aparecendo para quem pode editar aquele cadastro.
 */
export function mostraSenhaNoPainel(quemEhDirecao: boolean, alvoRole: "ADMIN" | "STAFF" | "GUARDIAN"): boolean {
  return quemEhDirecao || alvoRole !== "GUARDIAN";
}

/** Texto da tela quando o envio falhou: com a senha (direção) ou pedindo a direção. */
export function textoSenhaNaoEnviada(motivo: string | undefined, senha: string | undefined, complemento: string): string {
  const inicio = (motivo ?? "").trim();
  if (senha) return `${inicio} Senha provisória: ${senha} — ${complemento}`.trim();
  return `${inicio} A senha não aparece aqui por segurança: peça à direção para gerar e entregar a senha.`.trim();
}

/**
 * Histórico (AlteracaoCadastro) de quem da escola registrou ou revogou um consentimento LGPD na
 * ficha da matrícula. entidadeId = aluno; campo = finalidade.
 */
export const ENTIDADE_CONSENTIMENTO = "ALUNO_CONSENTIMENTO";
