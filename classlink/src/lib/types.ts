import type { FuncaoEquipe, Role } from "@prisma/client";

export interface SessionUser {
  id: string;
  name: string;
  email: string | null;
  role: Role;
  schoolId: string;
  schoolName: string;
  isCoordenacao: boolean;
  /** Áreas desligadas pela direção para este perfil (tela Configurações). Some do menu e da tela. */
  areasBloqueadas?: string[];
  /** Função na equipe (Direção, Secretaria...). Só a Direção vê financeiro e contratos. */
  funcao?: FuncaoEquipe | null;
  /** Entrou com senha provisória: o app sugere trocar por uma senha da própria pessoa. */
  senhaProvisoria?: boolean;
  /** Ainda não confirmou "Li e concordo" com a versão vigente dos Termos e da Política. */
  precisaAceitarTermos?: boolean;
  /**
   * Etapas que a pessoa acompanha (turmas da escola, das que leciona ou dos filhos). Notas e
   * Boletim aparecem só com Fundamental I; o Relatório individual, só com Educação Infantil.
   * Sem este campo (telas antigas/testes), o menu mostra as duas abas.
   */
  etapas?: { fundamental: boolean; infantil: boolean };
}
