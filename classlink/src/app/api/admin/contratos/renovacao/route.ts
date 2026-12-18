import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireDirecao } from "@/lib/session";
import { handleApiError } from "@/lib/http";
import { confirmarRenovacaoDiretoSchema, confirmarRenovacaoSchema } from "@/lib/validators";
import {
  CONTRATO_LIMITE_ENVIO_SERVIDOR,
  CONTRATO_MAX_BYTES,
  ContratoErro,
  METODO_LABEL,
  alunoDoCaminhoRenovacao,
  dataIsoParaBr,
  nomeArquivoPdfSeguro,
  MOTIVO_SUBSTITUICAO_MIN,
  ehSubstituicaoDeAssinado,
  recusaConfirmacaoSemPdf,
  statusAposConfirmacaoEscola,
  validarPdf,
} from "@/lib/contratos";
import { avisadosDoContrato, destinoDoAluno, lerPdfDoBlob, sha256Hex } from "@/lib/contratos-server";
import { apagarDoBlob } from "@/lib/blob-storage";
import { getClientIp } from "@/lib/solicitacoes-matricula";
import { notifyUsers } from "@/lib/push";
import {
  CODIGO_CONTRATO_ANTERIOR_NAO_QUITADO,
  mensagemPendenciaRenovacao,
  pendenciaRenovacaoAluno,
} from "@/lib/renovacao-pendencia-server";
import { CAMPANHA_REMATRICULA } from "@/lib/rematricula";

const CAMPOS = ["studentId", "contratoId", "anoLetivo", "titulo", "metodo", "originalNaEscola", "dataAssinatura", "observacao", "declaracao", "semPdf"] as const;

/** Lê os campos do formulário como texto; campos vazios ficam de fora (opcionais). */
function camposDoForm(form: FormData) {
  const dados: Record<string, string> = {};
  for (const c of CAMPOS) {
    const v = form.get(c);
    if (typeof v === "string" && v !== "") dados[c] = v;
  }
  return dados;
}

/**
 * Direção confirma a renovação de um contrato assinado FORA do app (papel na secretaria, PDF do
 * gov.br recebido por WhatsApp ou e-mail…) anexando o documento, para o registro ficar completo
 * no app. Quem confirmou, data/hora, IP e o SHA-256 do arquivo vêm sempre do servidor e entram
 * na trilha de auditoria. Com `contratoId`, completa o contrato já enviado à família; sem ele,
 * registra um contrato novo para o aluno (renovação que nunca passou pelo app).
 *
 * Mesmos dois formatos do envio da família: multipart com o PDF (até 4 MB, no banco) ou JSON
 * com o caminho do PDF que o navegador já mandou ao Blob privado (até 20 MB; ver ./envio).
 *
 * Assinado em papel e sem o PDF à mão: multipart com `semPdf=true` e sem arquivo. A renovação
 * fica confirmada (contrato completo, lembretes param) e o contrato fica marcado com
 * `pdfAssinadoPendente` até a direção anexar o PDF digitalizado por esta mesma rota.
 */
export async function POST(request: NextRequest) {
  let blobPath: string | null = null;
  try {
    const session = await requireDirecao();

    let bruto: Record<string, unknown>;
    let nomeArquivo: string;
    let bytes: Uint8Array<ArrayBuffer> | null = null;

    if (request.headers.get("content-type")?.includes("application/json")) {
      bruto = (await request.json()) as Record<string, unknown>;
      const direto = confirmarRenovacaoDiretoSchema.parse(bruto);
      const alunoDoCaminho = alunoDoCaminhoRenovacao(direto.path, session.schoolId);
      if (!alunoDoCaminho || alunoDoCaminho !== bruto.studentId) {
        return NextResponse.json({ error: "Caminho de arquivo inválido." }, { status: 400 });
      }
      blobPath = direto.path;
      nomeArquivo = direto.nomeArquivo;
    } else {
      const form = await request.formData();
      bruto = camposDoForm(form);
      const arquivo = form.get("file");
      if (arquivo instanceof File) {
        bytes = new Uint8Array(await arquivo.arrayBuffer());
        nomeArquivo = arquivo.name;
        delete bruto.semPdf; // veio o arquivo: é confirmação com PDF
      } else if (bruto.semPdf === "true") {
        nomeArquivo = "";
      } else {
        return NextResponse.json({ error: "Anexe o PDF do contrato assinado" }, { status: 400 });
      }
    }

    const dados = confirmarRenovacaoSchema.parse(bruto);
    const semPdf = dados.semPdf && !blobPath && !bytes;

    const aluno = await prisma.student.findFirst({
      where: { id: dados.studentId, schoolId: session.schoolId, deletedAt: null },
      select: { id: true, name: true },
    });
    if (!aluno) throw new ErroRecusa("Aluno não encontrado", 404);

    // Contrato já enviado pelo app: a direção anexa o assinado em qualquer situação; em contrato
    // completo que já tem PDF assinado é uma substituição, que exige motivo.
    const existente = dados.contratoId
      ? await prisma.contrato.findFirst({
          where: { id: dados.contratoId, schoolId: session.schoolId, studentId: aluno.id },
          select: {
            id: true,
            status: true,
            anoLetivo: true,
            titulo: true,
            porResponsavelFinanceiro: true,
            destinatarioId: true,
            pdfAssinadoPendente: true,
            _count: { select: { arquivos: { where: { tipo: "ASSINADO" } } } } },
        })
      : null;
    if (dados.contratoId) {
      if (!existente) throw new ErroRecusa("Contrato não encontrado", 404);
      if (existente.status === "CANCELADO") {
        throw new ErroRecusa("Este contrato foi cancelado porque o aluno não irá se rematricular. Reative o envio antes de confirmar uma renovação.", 409);
      }
      if (semPdf && existente.pdfAssinadoPendente) {
        throw new ErroRecusa("A renovação deste contrato já foi confirmada. Falta só anexar o PDF assinado.", 409);
      }
      if (!semPdf && substituiAssinado(existente) && (dados.observacao ?? "").length < MOTIVO_SUBSTITUICAO_MIN) {
        throw new ErroRecusa("Informe o motivo da substituição do contrato assinado (ex.: o arquivo aprovado não tinha assinatura).", 400);
      }
    } else {
      // Renovação sem contrato no app: se o aluno já tem contrato do ano, o documento vai no
      // cartão desse contrato (evita duplicar e deixar lembretes rodando).
      const jaTem = await prisma.contrato.findFirst({
        where: { schoolId: session.schoolId, studentId: aluno.id, anoLetivo: dados.anoLetivo },
        select: { id: true, status: true },
      });
      if (jaTem) {
        throw new ErroRecusa(
          jaTem.status === "CANCELADO"
            ? `O contrato ${dados.anoLetivo} de ${aluno.name} foi cancelado porque o aluno não irá se rematricular. Reative o envio antes de confirmar uma renovação.`
            : `${aluno.name} já tem contrato ${dados.anoLetivo} no app. Anexe o documento pelo botão no cartão desse contrato.`,
          409,
        );
      }
    }

    // Trava de renovação: confirmar a renovação (criar/completar o contrato do ano)
    // exige o ano anterior quitado. Anexar/substituir o PDF de contrato já COMPLETO
    // não renova de novo: continua livre.
    const anoDestino = existente?.anoLetivo ?? dados.anoLetivo;
    if (existente?.status !== "COMPLETO" && anoDestino >= CAMPANHA_REMATRICULA.ano) {
      const pendencia = await pendenciaRenovacaoAluno(prisma, session.schoolId, aluno.id, anoDestino);
      if (pendencia) {
        throw new ErroRecusa(mensagemPendenciaRenovacao(aluno.name, anoDestino), 409, CODIGO_CONTRATO_ANTERIOR_NAO_QUITADO);
      }
    }

    if (semPdf) {
      const recusa = recusaConfirmacaoSemPdf(existente?.status ?? null, dados.metodo, dados.originalNaEscola);
      if (recusa) throw new ErroRecusa(recusa, 400);
    }

    if (blobPath) {
      bytes = await lerPdfDoBlob(blobPath, CONTRATO_MAX_BYTES);
      if (!bytes) throw new ErroRecusa("O arquivo não chegou ao armazenamento. Envie de novo.", 404);
    }
    if (!semPdf) validarPdf(bytes!, blobPath ? CONTRATO_MAX_BYTES : CONTRATO_LIMITE_ENVIO_SERVIDOR);

    const pdf = semPdf ? null : bytes!;
    const sha256 = pdf ? sha256Hex(pdf) : null;
    const ipOrigem = getClientIp(request);
    const agora = new Date();
    // Contrato já aprovado (só faltava o PDF guardado) continua completo: anexar não reabre pendência.
    const novoStatus = existente?.status === "COMPLETO" ? "COMPLETO" : statusAposConfirmacaoEscola(dados.metodo, dados.originalNaEscola);
    const substituicao = !semPdf && !!existente && substituiAssinado(existente);
    // Renovação já confirmada em papel: agora chega o PDF que faltava.
    const completaPendente = !semPdf && !!existente?.pdfAssinadoPendente;
    const detalhe = [
      substituicao ? "Substitui o PDF assinado anterior (que continua guardado)" : null,
      completaPendente ? "PDF do contrato assinado em papel anexado (estava pendente)" : null,
      `${METODO_LABEL[dados.metodo]} · assinado em ${dataIsoParaBr(dados.dataAssinatura)}`,
      dados.metodo === "MANUSCRITA" ? (dados.originalNaEscola ? "via original arquivada na escola" : "falta a via original") : null,
      semPdf ? "sem PDF anexado: a direção anexa o contrato digitalizado depois" : null,
      dados.observacao ? `${substituicao ? "Motivo" : "Obs."}: ${dados.observacao}` : null,
    ]
      .filter(Boolean)
      .join(" · ");

    // Contrato novo registrado pela escola já segue a regra do responsável financeiro.
    const regra = existente
      ? { porResponsavelFinanceiro: existente.porResponsavelFinanceiro, destinatarioId: existente.destinatarioId }
      : { porResponsavelFinanceiro: true, destinatarioId: (await destinoDoAluno(aluno.id)).ids[0] ?? null };
    const contrato = await prisma.$transaction(async (tx) => {
      const camposStatus = {
        status: novoStatus,
        metodoAssinatura: dados.metodo,
        assinadoEnviadoEm: agora,
        motivoDevolucao: null,
        confirmadoPelaEscola: true,
        pdfAssinadoPendente: semPdf,
      };
      let contratoId: string;
      if (existente) {
        // Só se o status ainda for o lido acima (a família pode ter enviado nesse meio-tempo).
        const { count } = await tx.contrato.updateMany({ where: { id: existente.id, status: existente.status }, data: camposStatus });
        if (count === 0) throw new ErroRecusa("O contrato acabou de ser atualizado (a família pode ter enviado). Recarregue a página.", 409);
        contratoId = existente.id;
      } else {
        const criado = await tx.contrato.create({
          data: {
            schoolId: session.schoolId,
            studentId: aluno.id,
            anoLetivo: dados.anoLetivo,
            titulo: dados.titulo!,
            criadoPorId: session.sub,
            ...regra,
            ...camposStatus,
          },
          select: { id: true },
        });
        contratoId = criado.id;
      }
      if (pdf && sha256) {
        await tx.contratoArquivo.create({
          data: {
            contratoId,
            tipo: "ASSINADO",
            nomeArquivo: nomeArquivoPdfSeguro(nomeArquivo),
            mimeType: "application/pdf",
            tamanhoBytes: pdf.byteLength,
            sha256,
            ...(blobPath ? { blobPath } : { conteudo: pdf }),
            enviadoPorId: session.sub,
            ipOrigem,
            createdAt: agora,
          },
        });
      }
      await tx.contratoEvento.create({
        data: { contratoId, tipo: "RENOVACAO_CONFIRMADA", usuarioId: session.sub, ipOrigem, arquivoSha256: sha256, detalhe, createdAt: agora },
      });
      return { id: contratoId, status: novoStatus, anoLetivo: existente?.anoLetivo ?? dados.anoLetivo };
    });
    blobPath = null; // registrado: o arquivo fica

    const primeiroNome = aluno.name.split(" ")[0];
    await notifyUsers(await avisadosDoContrato({ ...regra, studentId: aluno.id }), {
      title: "Contrato registrado pela escola",
      body: semPdf
        ? `A secretaria registrou o contrato ${contrato.anoLetivo} de ${primeiroNome} assinado em papel. A via original fica arquivada na escola.`
        : completaPendente
          ? `A cópia digital do contrato ${contrato.anoLetivo} de ${primeiroNome}, assinado em papel, já está em Contratos.`
          : novoStatus === "COMPLETO"
            ? `A secretaria registrou o contrato ${contrato.anoLetivo} de ${primeiroNome} assinado. A cópia fica em Contratos.`
            : `A secretaria registrou o contrato ${contrato.anoLetivo} de ${primeiroNome}. Falta entregar a via original assinada na secretaria.`,
      url: "/dashboard/contratos",
    }).catch((err) => console.error("push notify failed", err));

    return NextResponse.json({ contrato, sha256 }, { status: 201 });
  } catch (error) {
    // Nada registrado: não deixa o PDF solto no armazenamento.
    if (blobPath) await apagarDoBlob(blobPath).catch(() => undefined);
    if (error instanceof ErroRecusa) return NextResponse.json({ error: error.message, ...(error.codigo ? { codigo: error.codigo } : {}) }, { status: error.status });
    if (error instanceof ContratoErro) return NextResponse.json({ error: error.message }, { status: 400 });
    return handleApiError(error);
  }
}

/**
 * Anexar em contrato completo que já tem PDF assinado é substituição (exige motivo). Exceção:
 * renovação confirmada em papel com o PDF pendente, em que o arquivo chega pela primeira vez
 * (um envio antigo da família, devolvido, não conta).
 */
function substituiAssinado(c: { status: Parameters<typeof ehSubstituicaoDeAssinado>[0]; pdfAssinadoPendente: boolean; _count: { arquivos: number } }) {
  return !c.pdfAssinadoPendente && ehSubstituicaoDeAssinado(c.status, c._count.arquivos > 0);
}

class ErroRecusa extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly codigo?: string,
  ) {
    super(message);
  }
}
