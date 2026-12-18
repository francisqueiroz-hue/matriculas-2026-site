import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/session";
import { handleApiError } from "@/lib/http";
import { MENSAGEM_BLOQUEIO, ONDE_GESTAO, ehDirecaoMensagens, podeConsultarArquivadasMensagens, perfilDoUsuario, podeConversar, perfilMensagens } from "@/lib/permissoes-mensagens";
import { anoLetivoAtual } from "@/lib/conversas-arquivo";
import { arquivarConversasDeAnosEncerrados } from "@/lib/conversas-arquivo-server";
import { SELECT_PESSOA, pessoaParaQuemVe } from "@/lib/nome-institucional";
import { exigirArea } from "@/lib/visibilidade-server";
import { inicioPeriodoMensagensFamilia } from "@/lib/mensagens-periodo";
import { vinculosVigentesFamilia } from "@/lib/escopo-acesso";

export async function GET(request: NextRequest) {
  try {
    const session = await requireSession();
    await exigirArea(session, "MENSAGENS");
    const perfil = await perfilDoUsuario(session.sub);
    await arquivarConversasDeAnosEncerrados(session.schoolId);
    const souDirecao = await ehDirecaoMensagens(session.sub);
    const podeConsultarArquivadas = await podeConsultarArquivadasMensagens(session.sub);
    const verArquivadas = podeConsultarArquivadas && request.nextUrl.searchParams.get("arquivadas") === "1";
    const filtroArquivo = verArquivadas ? { archivedAt: { not: null } } : { archivedAt: null, anoLetivo: anoLetivoAtual() };
    // Professores e auxiliares não conversam com famílias (conversas antigas ficam ocultas).
    if (perfil === "professor") return NextResponse.json({ conversations: [] });

    // Fechamento do ano anterior: a família só vê mensagens do ano da turma mais antiga
    // dos filhos em diante (última mensagem, não lidas e a própria conversa na lista);
    // sem filho ativo, lista vazia. Gestão continua vendo tudo.
    const desde = perfil === "familia" ? await inicioPeriodoMensagensFamilia(session.sub) : undefined;
    if (perfil === "familia" && !desde) return NextResponse.json({ conversations: [], podeExcluir: false });
    const filtroPeriodo = desde ? { createdAt: { gte: desde } } : {};

    const conversations = await prisma.conversation.findMany({
      where:
        perfil === "familia"
          ? // A família só vê as conversas com a direção/coordenação, e só as que têm
            // mensagem no período visível.
            { guardianId: session.sub, staff: ONDE_GESTAO, ...filtroArquivo, messages: { some: filtroPeriodo } }
          : // Famílias excluídas (saíram da escola) não aparecem mais na lista.
            verArquivadas && souDirecao
              ? // Direção consulta o arquivo de toda a escola, mesmo sem ser participante.
                { staff: { schoolId: session.schoolId }, guardian: { deletedAt: null }, ...filtroArquivo }
              : { staffId: session.sub, guardian: { deletedAt: null }, ...filtroArquivo },
      include: {
        staff: { select: SELECT_PESSOA },
        guardian: { select: { id: true, name: true } },
        messages: { where: filtroPeriodo, orderBy: { createdAt: "desc" }, take: 1 },
        _count: {
          select: {
            // Não lidas (recebidas e ainda não abertas) — para família e equipe.
            messages: { where: { senderId: { not: session.sub }, readAt: null, ...filtroPeriodo } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    // Famílias veem a equipe pelo cargo/nome institucional, não pelo nome pessoal.
    return NextResponse.json({
      conversations: conversations.map((c) => ({ ...c, staff: pessoaParaQuemVe(c.staff, session.role) })),
      podeExcluir: souDirecao, podeArquivar: souDirecao, podeConsultarArquivadas, arquivadas: verArquivadas,
    });
  } catch (error) {
    return handleApiError(error);
  }
}

const startSchema = z.object({ counterpartUserId: z.string().min(1) });

export async function POST(request: NextRequest) {
  try {
    const session = await requireSession();
    await exigirArea(session, "MENSAGENS");
    const { counterpartUserId } = startSchema.parse(await request.json());

    const counterpart = await prisma.user.findFirst({
      where: { id: counterpartUserId, schoolId: session.schoolId, active: true, deletedAt: null },
      select: { id: true, role: true, isCoordenacao: true, funcao: true },
    });
    if (!counterpart) return NextResponse.json({ error: "Usuário não encontrado" }, { status: 404 });

    const meuPerfil = await perfilDoUsuario(session.sub);
    const perfilOutro = perfilMensagens(counterpart);
    // Conversa família ↔ escola: um lado é a família, o outro a equipe.
    if ((meuPerfil === "familia") === (perfilOutro === "familia")) {
      return NextResponse.json(
        { error: meuPerfil === "familia" ? "Selecione alguém da escola para conversar" : "Selecione um responsável para conversar" },
        { status: 400 },
      );
    }
    if (!podeConversar(meuPerfil, perfilOutro)) {
      return NextResponse.json({ error: MENSAGEM_BLOQUEIO }, { status: 403 });
    }
    if (meuPerfil === "familia" && (await vinculosVigentesFamilia(session.sub)).length === 0) {
      return NextResponse.json({ error: "As conversas do ano anterior estão arquivadas. Fale com a secretaria pelo WhatsApp da escola." }, { status: 403 });
    }
    const staffId = meuPerfil === "familia" ? counterpart.id : session.sub;
    const guardianId = meuPerfil === "familia" ? session.sub : counterpart.id;

    const conversation = await prisma.conversation.upsert({
      where: { staffId_guardianId_anoLetivo: { staffId, guardianId, anoLetivo: anoLetivoAtual() } },
      update: {}, // ano novo = conversa nova limpa; arquivada anterior não reabre
      create: { staffId, guardianId, anoLetivo: anoLetivoAtual() },
      include: {
        staff: { select: { id: true, name: true, role: true } },
        guardian: { select: { id: true, name: true } },
      },
    });

    return NextResponse.json({ conversation }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
