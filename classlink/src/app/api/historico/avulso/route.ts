import { NextRequest, NextResponse } from "next/server";
import { handleApiError } from "@/lib/http";
import { historicoAvulsoInicial, nomeArquivoHistorico, pedidoPdfHistoricoAvulsoSchema } from "@/lib/historico-escolar";
import { gerarHistoricoPdf } from "@/lib/historico-pdf";
import { carregarModeloHistorico, exigirQuemEmiteHistorico, validar } from "@/lib/historico-server";

/**
 * Histórico escolar avulso: para aluno que não está cadastrado no app (ex.: ex-aluno, 5º ano de
 * saída), mesma função do boletim avulso. Só direção e coordenação — a secretaria, que no
 * histórico do aluno cadastrado só visualiza, aqui não acessa. Nome, filiação, código INEP e
 * notas são digitados na tela e vão direto para o PDF: nada é gravado no banco e nenhum
 * cadastro é criado. O backup, como no boletim avulso, é um arquivo .json baixado no
 * computador da escola e reaberto na tela (lib/historico-avulso-arquivo.ts); não passa aqui.
 */

/** Ponto de partida da tela: modelo da escola e histórico em branco com componentes/anos do modelo. */
export async function GET() {
  try {
    const session = await exigirQuemEmiteHistorico();
    const modelo = await carregarModeloHistorico(session.schoolId);
    return NextResponse.json({ modelo, historico: historicoAvulsoInicial(modelo) });
  } catch (error) {
    return handleApiError(error);
  }
}

/** PDF do histórico avulso digitado na tela. Não grava nada. */
export async function POST(request: NextRequest) {
  try {
    await exigirQuemEmiteHistorico();
    const { modelo, historico } = validar(pedidoPdfHistoricoAvulsoSchema, await request.json());
    const pdf = await gerarHistoricoPdf(modelo, historico);
    return new NextResponse(new Blob([Uint8Array.from(pdf)]), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${nomeArquivoHistorico(historico.aluno.nome)}"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
