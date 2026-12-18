import { NextRequest, NextResponse, after } from "next/server";
import { avisarEquipePorWhatsApp, parametrosModeloAviso, registrarAviso } from "@/lib/avisos-equipe";
import { modeloDisponivel } from "@/lib/whatsapp-modelos";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/session";
import { handleApiError } from "@/lib/http";
import { ErroDeUsuario } from "@/lib/erros";
import { assertConversationParticipant } from "@/lib/messaging";
import { ehDirecaoMensagens, perfilDoUsuario, exigirPodeConversar, exigirPodeExcluirConversa } from "@/lib/permissoes-mensagens";
import { anoLetivoAtual, podeArquivarConversa } from "@/lib/conversas-arquivo";
import { sendMessageComAnexoSchema } from "@/lib/validators";
import { textoPadraoDoArquivo } from "@/lib/anexo-envio";
import { conferirAnexoEnviadoDireto, guardarAnexoDoFormulario, type AnexoRecebido } from "@/lib/anexo-envio-server";
import { apagarDoBlob } from "@/lib/blob-storage";
import { notifyUsers } from "@/lib/push";
import { MOTIVO_BLOQUEIO_COBRANCA, bloqueioPorCobranca, explicarCodigoFalha, falhasDasMensagens } from "@/lib/whatsapp-falhas";
import { ErroWhatsApp, isWhatsAppConfigured, normalizePhoneBR, sendWhatsAppTemplateMessage, sendWhatsAppTextMessage } from "@/lib/whatsapp";
import { isEmailConfigured, sendEmailMessage } from "@/lib/email";
import { janelaWhatsApp } from "@/lib/canal-envio";
import { SELECT_PESSOA, nomeParaQuemVe, pessoaParaQuemVe } from "@/lib/nome-institucional";
import { getShortSignedMediaUrl, provedorDeMidia } from "@/lib/firebase-storage";
import { exigirArea } from "@/lib/visibilidade-server";
import { inicioPeriodoMensagensFamilia } from "@/lib/mensagens-periodo";

/**
 * Lê o pedido de envio: JSON (texto e, opcionalmente, o caminho de um arquivo grande já enviado
 * direto ao armazenamento) ou multipart (texto + arquivo até 4 MB, no campo "file").
 */
async function lerEnvio(request: NextRequest, escolaId: string, conversaId: string) {
  if (request.headers.get("content-type")?.includes("multipart/form-data")) {
    const form = await request.formData();
    const { body, channel } = sendMessageComAnexoSchema.parse({
      body: form.get("body") ?? undefined,
      channel: form.get("channel") ?? undefined,
    });
    const arquivo = form.get("file");
    const anexo = arquivo instanceof File ? await guardarAnexoDoFormulario(arquivo, escolaId, conversaId) : null;
    return { body, channel, anexo };
  }
  const { body, channel, anexo } = sendMessageComAnexoSchema.parse(await request.json());
  return {
    body,
    channel,
    anexo: anexo ? await conferirAnexoEnviadoDireto(anexo.path, anexo.nome, escolaId, conversaId) : null,
  };
}

/** Arquivo guardado mas mensagem não gravada: não deixa o arquivo solto no armazenamento. */
async function descartarAnexo(anexo: AnexoRecebido | null) {
  if (anexo && provedorDeMidia() === "blob") await apagarDoBlob(anexo.caminho).catch(() => undefined);
}

type MensagemComAnexo = {
  anexoTipo: string | null;
  anexoMime: string | null;
  anexoNome: string | null;
  anexoCaminho: string | null;
  anexoMediaId: string | null;
};

/**
 * Anexo para a tela: link assinado e curto (só quem participa da conversa chega aqui). O
 * caminho no armazenamento e o id da mídia na Meta não saem do servidor.
 */
async function comAnexo<T extends MensagemComAnexo>(m: T) {
  const { anexoTipo, anexoMime, anexoNome, anexoCaminho, anexoMediaId: _mediaId, ...resto } = m;
  void _mediaId;
  if (!anexoTipo) return { ...resto, anexo: null };
  const url = anexoCaminho
    ? await getShortSignedMediaUrl(anexoCaminho).catch((err) => {
        console.error("conversa: falha ao gerar link do anexo", err);
        return null;
      })
    : null;
  return { ...resto, anexo: { tipo: anexoTipo, mime: anexoMime, nome: anexoNome, url } };
}

function withoutExternalId<T extends { externalId?: string | null }>(m: T): Omit<T, "externalId"> {
  const { externalId: _id, ...resto } = m;
  void _id;
  return resto;
}

export async function GET(_request: NextRequest, ctx: RouteContext<"/api/messages/conversations/[id]">) {
  try {
    const session = await requireSession();
    await exigirArea(session, "MENSAGENS");
    const { id } = await ctx.params;
    const bruto = await prisma.conversation.findUnique({ where: { id }, include: { staff: { select: { schoolId: true } } } });
    const souParticipante = Boolean(bruto && (bruto.staffId === session.sub || bruto.guardianId === session.sub));
    const direcaoConsultandoArquivo = Boolean(bruto?.archivedAt && bruto.staff.schoolId === session.schoolId && await ehDirecaoMensagens(session.sub));
    if (!bruto || (!souParticipante && !direcaoConsultandoArquivo)) return NextResponse.json({ error: "Conversa não encontrada" }, { status: 404 });
    const participante = bruto;
    if ((participante.archivedAt || participante.anoLetivo < anoLetivoAtual()) && (await perfilDoUsuario(session.sub)) !== "gestao") return NextResponse.json({ error: "Conversa arquivada após o encerramento do ano letivo." }, { status: 403 });
    await exigirPodeConversar(participante.staffId, participante.guardianId);

    // Fechamento do ano anterior: a família só recebe (e só marca como lidas) as mensagens
    // do ano da turma mais antiga dos filhos em diante; sem filho ativo, nenhuma. A gestão
    // continua vendo e marcando tudo. Enviar mensagem nova (POST) não é bloqueado.
    const desde = session.role === "GUARDIAN" ? await inicioPeriodoMensagensFamilia(session.sub) : undefined;
    const filtroPeriodo =
      session.role === "GUARDIAN" ? (desde ? { createdAt: { gte: desde } } : { id: { in: [] as string[] } }) : {};

    const [conversation, messages] = await Promise.all([
      prisma.conversation.findUniqueOrThrow({
        where: { id },
        include: {
          staff: { select: SELECT_PESSOA },
          guardian: { select: { id: true, name: true, phone: true, email: true, whatsappUltimaMensagemEm: true } },
        },
      }),
      prisma.message.findMany({
        where: { conversationId: id, ...filtroPeriodo },
        orderBy: { createdAt: "asc" },
        include: { sender: { select: SELECT_PESSOA } },
      }),
    ]);

    if (souParticipante) await prisma.message.updateMany({
      where: { conversationId: id, senderId: { not: session.sub }, readAt: null, ...filtroPeriodo },
      data: { readAt: new Date() },
    });

    // Família: a equipe aparece pelo cargo/nome institucional; e-mail e telefone da família
    // só fazem sentido para a equipe.
    // Só a equipe precisa saber se o WhatsApp ainda entrega texto livre (janela de 24h); a família não vê isso.
    const { whatsappUltimaMensagemEm, ...guardianPublico } = conversation.guardian;
    const souEquipe = session.sub === conversation.staffId;
    // Só a equipe vê se o WhatsApp recusou a entrega (para reenviar pelo ClassLink).
    const [bloqueio, falhas] = souEquipe
      ? await Promise.all([
          isWhatsAppConfigured() ? bloqueioPorCobranca(session.schoolId) : null,
          falhasDasMensagens(messages.flatMap((m) => (m.channel === "WHATSAPP" && m.externalId ? [m.externalId] : []))),
        ])
      : [null, new Map<string, string>()];
    return NextResponse.json({
      conversation: {
        ...conversation,
        guardian: guardianPublico,
        staff: pessoaParaQuemVe(conversation.staff, session.role),
        ...(souEquipe && {
          janelaWhatsApp: {
            ...janelaWhatsApp(whatsappUltimaMensagemEm),
            avisoPorModelo: isWhatsAppConfigured(),
            bloqueio: bloqueio ? MOTIVO_BLOQUEIO_COBRANCA : null,
          },
        }),
      },
      messages: await Promise.all(
        messages.map(async ({ externalId, ...m }) => ({
          ...(await comAnexo(m)),
          sender: pessoaParaQuemVe(m.sender, session.role),
          ...(souEquipe && externalId && falhas.has(externalId) && { falhaWhatsApp: falhas.get(externalId) }),
        })),
      ),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest, ctx: RouteContext<"/api/messages/conversations/[id]">) {
  try {
    const session = await requireSession();
    await exigirArea(session, "MENSAGENS");
    const { id } = await ctx.params;
    const conversation = await assertConversationParticipant(id, session.sub);
    if (conversation.archivedAt || conversation.anoLetivo < anoLetivoAtual()) return NextResponse.json({ error: "Conversa do ano anterior arquivada. Inicie uma nova conversa neste ano." }, { status: 409 });
    // Regra da escola: família ↔ direção/coordenação apenas (inclusive conversas antigas).
    await exigirPodeConversar(conversation.staffId, conversation.guardianId);
    const envio = await lerEnvio(request, session.schoolId, id);
    const { channel, anexo } = envio;
    const body = envio.body.trim() || (anexo ? textoPadraoDoArquivo(anexo.tipo) : "");
    if (!body) return NextResponse.json({ error: "Escreva a mensagem ou anexe um arquivo." }, { status: 400 });

    // WhatsApp/e-mail só fazem sentido enviados pela equipe ao responsável — o responsável
    // já está na conversa via app, e essas mensagens sempre partem de quem está na tela do ClassLink.
    // Arquivos (declarações, documentos) ficam sempre no ClassLink: o armazenamento é privado e
    // só quem participa da conversa abre (LGPD); a família recebe a notificação do app.
    let canalEfetivo: "APP" | "WHATSAPP" | "EMAIL" =
      channel && channel !== "APP" && session.sub === conversation.staffId && !anexo ? channel : "APP";

    let externalId: string | undefined;
    let avisoPeloWhatsApp = false;
    // Quando o WhatsApp falha, a mensagem não se perde nem trava a tela: vai pelo ClassLink
    // (a família recebe a notificação do app) e a equipe é avisada do motivo.
    let aviso: string | null = null;
    if (canalEfetivo === "WHATSAPP") {
      if (!isWhatsAppConfigured()) return NextResponse.json({ error: "Integração com WhatsApp não configurada" }, { status: 400 });
      const guardian = await prisma.user.findUniqueOrThrow({
        where: { id: conversation.guardianId },
        select: { phone: true, whatsappUltimaMensagemEm: true },
      });
      const phone = guardian.phone ? normalizePhoneBR(guardian.phone) : null;
      if (!phone) return NextResponse.json({ error: "Responsável não tem telefone cadastrado" }, { status: 400 });

      const motivoDaFalha = (err: unknown) => {
        console.error("conversa: falha ao enviar WhatsApp", err);
        const explicacao = err instanceof ErroWhatsApp && err.codigo ? explicarCodigoFalha(err.codigo) : "O WhatsApp não aceitou o envio agora.";
        return `Não foi possível enviar pelo WhatsApp (${explicacao.replace(/\.$/, "")}). A mensagem foi enviada pelo ClassLink e a família recebe a notificação no celular.`;
      };

      if (await bloqueioPorCobranca(session.schoolId)) {
        aviso = `Enviada pelo ClassLink. ${MOTIVO_BLOQUEIO_COBRANCA.split(". ")[0]}.`;
        canalEfetivo = "APP";
      } else if (janelaWhatsApp(guardian.whatsappUltimaMensagemEm).aberta) {
        try {
          externalId = (await sendWhatsAppTextMessage(phone, body)).externalId;
        } catch (err) {
          aviso = motivoDaFalha(err);
          canalEfetivo = "APP";
        }
      } else {
        // Fora da janela de 24h a Meta descarta texto livre (e aceita o envio, o que enganava a equipe).
        // O texto completo fica no ClassLink; a família recebe no WhatsApp o aviso padrão aprovado,
        // com o trecho e o link. A mensagem é do canal ClassLink, então vale o ✓✓ de abertura.
        canalEfetivo = "APP";
        const modelo = await modeloDisponivel("aviso");
        if (!modelo) {
          aviso = "Enviada pelo ClassLink: o WhatsApp só entrega texto livre até 24 horas depois da última mensagem da família e o aviso padrão não está disponível agora.";
        } else {
          try {
            const eu = await prisma.user.findUniqueOrThrow({ where: { id: session.sub }, select: SELECT_PESSOA });
            const enviado = await sendWhatsAppTemplateMessage(
              phone,
              modelo,
              parametrosModeloAviso(nomeParaQuemVe(eu, "GUARDIAN"), body, `${request.nextUrl.origin}/dashboard/mensagens/${id}`),
            );
            await registrarAviso(enviado.externalId, conversation.guardianId, "familia", id);
            avisoPeloWhatsApp = true;
          } catch (err) {
            aviso = motivoDaFalha(err);
          }
        }
      }
    } else if (canalEfetivo === "EMAIL") {
      if (!isEmailConfigured()) return NextResponse.json({ error: "Integração de e-mail não configurada" }, { status: 400 });
      const guardian = await prisma.user.findUniqueOrThrow({ where: { id: conversation.guardianId }, select: { email: true } });
      if (!guardian.email) return NextResponse.json({ error: "Responsável não tem e-mail cadastrado" }, { status: 400 });
      const sent = await sendEmailMessage({ to: guardian.email, subject: "Nova mensagem do ClassLink", text: body, conversationId: id }).catch((err: unknown) => {
        console.error("conversa: falha ao enviar e-mail", err);
        throw new ErroDeUsuario("Não foi possível enviar o e-mail. Confira o endereço do responsável e a integração.", 502);
      });
      externalId = sent.externalId;
    }

    const message = await prisma.message
      .create({
        data: {
          conversationId: id,
          senderId: session.sub,
          body,
          channel: canalEfetivo,
          externalId,
          ...(anexo && { anexoTipo: anexo.tipo, anexoMime: anexo.mime, anexoNome: anexo.nome, anexoCaminho: anexo.caminho }),
        },
        include: { sender: { select: SELECT_PESSOA } },
      })
      .catch(async (e) => {
        await descartarAnexo(anexo);
        throw e;
      });

    const recipientId = conversation.staffId === session.sub ? conversation.guardianId : conversation.staffId;
    // Depois da resposta (after): na Vercel, trabalho solto com "void" pode ser cortado.
    const origem = request.nextUrl.origin;
    after(async () => {
      if (canalEfetivo === "APP") {
        await notifyUsers([recipientId], {
          // Para a família, a notificação mostra o cargo/nome institucional de quem escreveu.
          title: `Nova mensagem de ${nomeParaQuemVe(message.sender, recipientId === conversation.guardianId ? "GUARDIAN" : "STAFF")}`,
          body: body.slice(0, 120),
          url: `/dashboard/mensagens/${id}`,
        }).catch((err) => console.error("push notify failed", err));
      }
      // Família escreveu pelo app: avisa a pessoa da equipe também no WhatsApp (se ela ativou).
      if (recipientId === conversation.staffId) {
        await avisarEquipePorWhatsApp({
          destinatarioId: recipientId,
          remetente: message.sender.name,
          texto: body,
          link: `${origem}/dashboard/mensagens/${id}`,
          tipo: "familia",
          conversationId: id,
          mensagemId: message.id,
        });
      }
    });

    return NextResponse.json(
      {
        message: { ...(await comAnexo(withoutExternalId(message))), sender: pessoaParaQuemVe(message.sender, session.role) },
        avisoPeloWhatsApp,
        aviso,
      },
      { status: 201 },
    );
  } catch (error) {
    return handleApiError(error);
  }
}

/** Arquiva/desarquiva sem apagar histórico. Arquivar só após o ano letivo encerrado. */
export async function PATCH(request: NextRequest, ctx: RouteContext<"/api/messages/conversations/[id]">) {
  try {
    const session = await requireSession(); await exigirArea(session, "MENSAGENS");
    const { id } = await ctx.params; const conversa = await assertConversationParticipant(id, session.sub);
    await exigirPodeExcluirConversa(session.sub);
    const { arquivada } = await request.json() as { arquivada?: boolean };
    if (arquivada) {
      const ultima = await prisma.message.findFirst({ where: { conversationId: id }, orderBy: { createdAt: "desc" }, select: { createdAt: true } });
      if (!podeArquivarConversa(ultima?.createdAt ?? conversa.createdAt)) return NextResponse.json({ error: "Só arquiva após o encerramento do ano letivo." }, { status: 409 });
    }
    await prisma.conversation.update({ where: { id }, data: { archivedAt: arquivada ? new Date() : null } });
    return NextResponse.json({ ok: true, arquivada: Boolean(arquivada) });
  } catch (error) { return handleApiError(error); }
}
/** Exclui a conversa e todas as mensagens dela, para os dois lados (só direção). */
export async function DELETE(_request: NextRequest, ctx: RouteContext<"/api/messages/conversations/[id]">) {
  try {
    const session = await requireSession();
    await exigirArea(session, "MENSAGENS");
    const { id } = await ctx.params;
    await assertConversationParticipant(id, session.sub);
    await exigirPodeExcluirConversa(session.sub);
    const comArquivo = await prisma.message.findMany({
      where: { conversationId: id, anexoCaminho: { not: null } },
      select: { anexoCaminho: true },
    });
    await prisma.conversation.delete({ where: { id } });
    // Conversa excluída: os arquivos dela (documentos da família) também saem do armazenamento.
    if (provedorDeMidia() === "blob" && comArquivo.length > 0) {
      after(async () => {
        const caminhos = comArquivo.flatMap((m) => (m.anexoCaminho ? [m.anexoCaminho] : []));
        await apagarDoBlob(caminhos).catch((err) => console.error("conversa: falha ao apagar arquivos", err));
      });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleApiError(error);
  }
}
