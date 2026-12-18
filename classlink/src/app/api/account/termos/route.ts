import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/session";
import { handleApiError } from "@/lib/http";
import { ipDaRequisicao } from "@/lib/ip-requisicao";
import { VERSAO_TERMOS } from "@/lib/termos";

const corpoSchema = z.object({ versao: z.string().max(40) });

/**
 * "Li e concordo com os Termos de Uso e a Política de Privacidade": grava a versão aceita, a
 * data/hora e o IP de quem confirmou. Só aceita a versão vigente, para que uma tela antiga
 * aberta no celular não registre ciência de um texto que já mudou.
 */
export async function POST(request: NextRequest) {
  try {
    const session = await requireSession();
    const { versao } = corpoSchema.parse(await request.json());
    if (versao !== VERSAO_TERMOS) {
      return NextResponse.json(
        { error: "Os termos foram atualizados. Recarregue a página e confira a versão nova." },
        { status: 409 },
      );
    }
    await prisma.user.update({
      where: { id: session.sub },
      data: { termosVersao: VERSAO_TERMOS, termosAceitosEm: new Date(), termosAceitosIp: ipDaRequisicao(request.headers) },
    });
    return NextResponse.json({ ok: true, versao: VERSAO_TERMOS });
  } catch (error) {
    return handleApiError(error);
  }
}
