import { alunosDaFamilia, inicioDoAnoLetivo } from "@/lib/escopo-acesso";

/**
 * Fechamento do ano anterior nas mensagens da família (Francis, 07/12/2026): a família só
 * enxerga mensagens criadas no ano letivo da turma mais antiga dos filhos ou depois — a
 * conversa continua (enviar mensagem nova não é bloqueado), só o histórico anterior fecha.
 * Devolve o início desse ano, ou null quando não há filho ativo (a família não vê mensagem
 * nenhuma). A equipe (gestão) não usa este filtro e continua vendo tudo.
 */
export async function inicioPeriodoMensagensFamilia(guardianId: string): Promise<Date | null> {
  const vinculos = (await alunosDaFamilia(guardianId)).filter((v) => v.vigenteNoAno);
  if (vinculos.length === 0) return null;
  return inicioDoAnoLetivo(Math.min(...vinculos.map((v) => v.anoAcesso)));
}
