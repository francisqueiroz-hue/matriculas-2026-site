import { prisma } from "@/lib/prisma";
import { corteArquivamentoAutomatico } from "@/lib/conversas-arquivo";

/** Arquiva (sem apagar) conversas sem atividade desde antes de 1º/jan do ano corrente. */
export async function arquivarConversasDeAnosEncerrados(schoolId: string, agora = new Date()) {
  const corte = corteArquivamentoAutomatico(agora);
  await Promise.all([
    prisma.conversation.updateMany({
      where: { archivedAt: null, staff: { schoolId }, messages: { none: { createdAt: { gte: corte } } }, createdAt: { lt: corte } },
      data: { archivedAt: agora },
    }),
    prisma.teamConversation.updateMany({
      where: { schoolId, archivedAt: null, messages: { none: { createdAt: { gte: corte } } }, createdAt: { lt: corte } },
      data: { archivedAt: agora },
    }),
    prisma.mensagemEquipe.updateMany({
      where: { schoolId, archivedAt: null, ultimaAtividadeEm: { lt: corte } },
      data: { archivedAt: agora },
    }),
  ]);
}
