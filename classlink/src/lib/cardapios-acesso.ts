import { AuthError } from "@/lib/session";
import { perfilDoUsuario } from "@/lib/permissoes-mensagens";
import { getSignedMediaUrl } from "@/lib/firebase-storage";
import { dateParaData, type ConteudoCardapio } from "@/lib/cardapios";
import { alunosDaFamilia, turmasDaFamilia } from "@/lib/escopo-acesso";
import { anoLetivoCorrente } from "@/lib/ano-letivo";
import { turmasQueLeciona } from "@/lib/turmas-acesso";

/** Cardápios são cadastrados pela gestão (direção e coordenação). */
export async function exigirGestaoCardapio(userId: string) {
  if ((await perfilDoUsuario(userId)) !== "gestao") {
    throw new AuthError("Só a direção e a coordenação cadastram cardápios.", 403);
  }
}

/** Turmas que o usuário acompanha (família: dos filhos; professor: em que dá aula). null = todas. */
export async function turmasVisiveis(session: { sub: string; role: string }): Promise<string[] | null> {
  if (session.role === "GUARDIAN") return turmasDaFamilia(session.sub);
  // Coordenação (gestão) vê os cardápios de todas as turmas; professor só os das suas.
  if (session.role === "STAFF" && (await perfilDoUsuario(session.sub)) !== "gestao") return turmasQueLeciona(session.sub);
  return null;
}

/**
 * Escopo dos cardápios com o fechamento do ano anterior para a família (Francis, 07/12/2026):
 * cardápio da escola toda (`classId` null) só aparece se a semana começa no ano da turma mais
 * antiga dos filhos ou depois (`desdeEscola`, só-data à meia-noite UTC, como `semanaInicio` é
 * gravado); sem filho ativo, nenhum cardápio. Equipe: `desdeEscola` null e turmas como antes.
 */
export async function escopoVisivelCardapios(
  session: { sub: string; role: string },
): Promise<{ turmas: string[] | null; desdeEscola: Date | null; semFilhoAtivo: boolean }> {
  if (session.role === "GUARDIAN") {
    const vinculos = (await alunosDaFamilia(session.sub)).filter((v) => v.vigenteNoAno);
    if (vinculos.length === 0) return { turmas: [], desdeEscola: null, semFilhoAtivo: true };
    return {
      turmas: [...new Set(vinculos.map((v) => v.classId))],
      desdeEscola: new Date(Date.UTC(Math.max(anoLetivoCorrente(), Math.min(...vinculos.map((v) => v.anoAcesso))), 0, 1)),
      semFilhoAtivo: false,
    };
  }
  return { turmas: await turmasVisiveis(session), desdeEscola: null, semFilhoAtivo: false };
}

type CardapioComTurma = {
  id: string;
  semanaInicio: Date;
  classId: string | null;
  class: { name: string } | null;
  conteudo: unknown;
  observacoes: string | null;
  imagemPath: string | null;
  status: "AGENDADO" | "PUBLICADO";
  publicadoEm: Date | null;
};

/** Formato enviado à tela (foto com link assinado, que expira). */
export async function paraTela(c: CardapioComTurma) {
  let imagemUrl: string | null = null;
  if (c.imagemPath) {
    imagemUrl = await getSignedMediaUrl(c.imagemPath).catch(() => null);
  }
  return {
    id: c.id,
    semanaInicio: dateParaData(c.semanaInicio),
    classId: c.classId,
    turma: c.class?.name ?? null,
    conteudo: c.conteudo as ConteudoCardapio,
    observacoes: c.observacoes,
    imagemPath: c.imagemPath,
    imagemUrl,
    status: c.status,
    publicadoEm: c.publicadoEm,
  };
}
