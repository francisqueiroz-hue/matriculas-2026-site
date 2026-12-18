import type { ComunicadoTipo, RespostaTipo } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { publicoDoItem } from "@/lib/publico-ano";

/** Respostas válidas por tipo de comunicado — determina os botões exibidos ao responsável. */
export const RESPOSTAS_PERMITIDAS: Record<ComunicadoTipo, RespostaTipo[]> = {
  AUTORIZACAO_PASSEIO: ["AUTORIZADO", "NAO_AUTORIZADO"],
  CONFIRMACAO_REUNIAO: ["CONFIRMADO", "NAO_COMPARECERA"],
  CIRCULAR: ["LIDO"],
};

/** Pares responsável/aluno do público, pela turma vigente e pelo ano letivo do comunicado. */
export async function getPublicoAlvo(comunicadoId: string) {
  const comunicado = await prisma.comunicado.findUniqueOrThrow({
    where: { id: comunicadoId },
    select: { schoolId: true, audience: true, anoLetivo: true, classId: true, alunoId: true },
  });
  return publicoDoItem(comunicado);
}
