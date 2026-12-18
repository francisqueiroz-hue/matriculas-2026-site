import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/session";
import { excluirUsuario } from "@/lib/exclusao";
import { handleApiError } from "@/lib/http";
import { updateUserSchema } from "@/lib/validators";
import { hashPassword } from "@/lib/auth";
import { normalizePhoneBR } from "@/lib/whatsapp";
import { telefoneEmUso } from "@/lib/usuarios";
import {
  ehDirecao,
  ehSecretaria,
  MENSAGEM_CELULAR_RESPONSAVEL_SO_DIRECAO,
  MENSAGEM_SECRETARIA_SO_PROFESSORES_AUXILIARES,
  MENSAGEM_SO_DIRECAO_EXCLUI,
  MENSAGEM_SO_DIRECAO_DESATIVA_EXCLUI_EQUIPE,
  podeDesativarOuExcluirCadastroEquipe,
  podeEditarCadastroEquipe,
  perfilDaFuncao,
} from "@/lib/equipe";
import { descreverEnvio, enviarAcessoPeloApp } from "@/lib/envio-acesso";
import { encerrarTodasAsSessoes } from "@/lib/renovacao-sessao";
import {
  CAMPO_CELULAR,
  CAMPO_SENHA,
  ENTIDADE_USUARIO,
  JANELA_CELULAR_TROCADO_MS,
  MENSAGEM_CELULAR_E_SENHA_JUNTOS,
  MENSAGEM_CELULAR_TROCADO_HA_POUCO,
  MENSAGEM_RESPONSAVEL_SEM_CELULAR,
  mostraSenhaNoPainel,
} from "@/lib/protecao-exclusao";

export async function PATCH(request: NextRequest, ctx: RouteContext<"/api/admin/users/[id]">) {
  try {
    const session = await requireRole("ADMIN");
    const { id } = await ctx.params;
    const body = updateUserSchema.parse(await request.json());

    const existing = await prisma.user.findFirst({ where: { id, schoolId: session.schoolId } });
    if (!existing) return NextResponse.json({ error: "Usuário não encontrado" }, { status: 404 });

    const bloqueio = await bloqueioCadastroEquipe(session.sub, existing, {
      novaFuncao: body.funcao,
      novoIsCoordenacao: body.isCoordenacao,
      novoActive: body.active,
    });
    if (bloqueio) return NextResponse.json({ error: bloqueio }, { status: 403 });

    // Telefone sempre padronizado (55 + DDD + número): o login por telefone compara exatamente.
    let phone: string | null | undefined;
    if (body.phone !== undefined) {
      if (body.phone.trim() === "") {
        phone = null;
      } else {
        phone = normalizePhoneBR(body.phone);
        if (!phone) return NextResponse.json({ error: "Celular inválido. Use o DDD, ex.: (21) 98765-4321." }, { status: 400 });
        if (await telefoneEmUso(phone, id)) {
          return NextResponse.json({ error: "Celular já cadastrado para outro usuário" }, { status: 409 });
        }
      }
    }

    // Senha nova (auditoria de permissões, Francis, 18/12/2026): quem não é direção não troca o
    // celular e gera a senha no mesmo pedido, nem gera a senha nas 24 h seguintes a uma troca de
    // celular feita por quem não é direção; e não gera senha de responsável sem celular (a senha
    // não teria como chegar a ele). Assim a senha nova vai para o celular que já era da pessoa.
    const quem = await prisma.user.findUnique({ where: { id: session.sub }, select: { role: true, funcao: true, name: true } });
    const souDirecao = quem != null && ehDirecao(quem);
    const celularMuda = phone !== undefined && phone !== existing.phone;
    // Celular do responsável é o login da família: trocar é só da direção.
    if (!souDirecao && existing.role === "GUARDIAN" && celularMuda) {
      return NextResponse.json({ error: MENSAGEM_CELULAR_RESPONSAVEL_SO_DIRECAO }, { status: 403 });
    }
    if (!souDirecao && body.resetPassword) {
      if (celularMuda) return NextResponse.json({ error: MENSAGEM_CELULAR_E_SENHA_JUNTOS }, { status: 403 });
      if (existing.role === "GUARDIAN" && !existing.phone) {
        return NextResponse.json({ error: MENSAGEM_RESPONSAVEL_SEM_CELULAR }, { status: 400 });
      }
      if (await celularTrocadoHaPoucoPorQuemNaoEDirecao(session.schoolId, id)) {
        return NextResponse.json({ error: MENSAGEM_CELULAR_TROCADO_HA_POUCO }, { status: 403 });
      }
    }

    // Função da equipe (Direção/Coordenação/Professor/Auxiliar) define perfil e coordenação.
    let perfil: { role: "ADMIN" | "STAFF"; isCoordenacao: boolean } | undefined;
    if (body.funcao && existing.role !== "GUARDIAN") {
      const novo = perfilDaFuncao(body.funcao);
      if (id === session.sub && (novo.role !== "ADMIN" || (ehDirecao(existing) && body.funcao !== "DIRECAO"))) {
        return NextResponse.json({ error: "Você não pode tirar de si mesmo o acesso de Direção." }, { status: 400 });
      }
      perfil = { role: novo.role as "ADMIN" | "STAFF", isCoordenacao: novo.isCoordenacao };
    }

    const temporaryPassword = body.resetPassword ? randomBytes(6).toString("hex") : undefined;

    const user = await prisma.$transaction(async (tx) => {
      if (body.classIds && (perfil?.role ?? existing.role) === "STAFF") {
        await tx.classTeacher.deleteMany({ where: { teacherId: id } });
        await tx.classTeacher.createMany({
          data: body.classIds.map((classId) => ({ classId, teacherId: id })),
        });
      }
      const updated = await tx.user.update({
        where: { id },
        data: {
          ...(body.name ? { name: body.name } : {}),
          ...(phone !== undefined ? { phone } : {}),
          ...(body.active !== undefined ? { active: body.active } : {}),
          ...(body.nomeParaFamilias !== undefined ? { nomeParaFamilias: body.nomeParaFamilias || null } : {}),
          ...(perfil
            ? { role: perfil.role, isCoordenacao: perfil.isCoordenacao, funcao: body.funcao }
            : body.isCoordenacao !== undefined && existing.role === "STAFF"
              ? { isCoordenacao: body.isCoordenacao }
              : {}),
          ...(temporaryPassword ? { passwordHash: await hashPassword(temporaryPassword), senhaProvisoria: true } : {}),
        },
      });
      if (temporaryPassword) {
        await tx.refreshToken.updateMany(encerrarTodasAsSessoes(id));
      }
      // Histórico de quem trocou o celular ou gerou senha (a trava de 24 h lê daqui).
      const historico = [
        ...(celularMuda ? [{ campo: CAMPO_CELULAR, valorAnterior: existing.phone, valorNovo: phone ?? null }] : []),
        ...(temporaryPassword ? [{ campo: CAMPO_SENHA, valorAnterior: null, valorNovo: "senha provisória gerada" }] : []),
      ];
      if (historico.length > 0) {
        await tx.alteracaoCadastro.createMany({
          data: historico.map((h) => ({
            schoolId: session.schoolId,
            entidade: ENTIDADE_USUARIO,
            entidadeId: id,
            campo: h.campo,
            valorAnterior: h.valorAnterior,
            valorNovo: h.campo === CAMPO_CELULAR && !souDirecao ? `${h.valorNovo ?? ""} (por quem não é direção)`.trim() : h.valorNovo,
            porUserId: session.sub,
            porNome: quem?.name ?? "",
          })),
        });
      }
      return updated;
    });

    // Nova senha: envia pelo WhatsApp da escola (pelo próprio ClassLink).
    const envio = temporaryPassword ? await enviarAcessoPeloApp(user.id, request.nextUrl.origin, temporaryPassword) : null;

    return NextResponse.json({
      user: { id: user.id, name: user.name, active: user.active },
      // A senha só aparece no painel se não deu para enviar (para repassar pessoalmente), e a de
      // responsável só para a direção (ver mostraSenhaNoPainel).
      temporaryPassword:
        envio && !envio.enviado && mostraSenhaNoPainel(souDirecao, existing.role) ? temporaryPassword : undefined,
      envio: envio && { enviado: envio.enviado, mensagem: descreverEnvio(envio) },
    });
  } catch (error) {
    return handleApiError(error);
  }
}

/** Exclusão lógica de conta gerida pelo admin (ex.: funcionário desligado). */
export async function DELETE(_request: NextRequest, ctx: RouteContext<"/api/admin/users/[id]">) {
  try {
    const session = await requireRole("ADMIN");
    const { id } = await ctx.params;

    const existing = await prisma.user.findFirst({ where: { id, schoolId: session.schoolId } });
    if (!existing) return NextResponse.json({ error: "Usuário não encontrado" }, { status: 404 });
    if (existing.id === session.sub) {
      return NextResponse.json({ error: "Use a exclusão de conta para remover seu próprio usuário" }, { status: 400 });
    }
    const bloqueio = await bloqueioCadastroEquipe(session.sub, existing, { excluir: true });
    if (bloqueio) return NextResponse.json({ error: bloqueio }, { status: 403 });

    // Exclusão de quem saiu: some das listas, perde o acesso e tem os contatos apagados;
    // mensagens e registros lançados continuam no histórico (ver lib/exclusao).
    await excluirUsuario(id, session.schoolId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleApiError(error);
  }
}

/**
 * Celular trocado nas últimas 24 h por quem não é direção? A troca fica no histórico com
 * "(por quem não é direção)" no valor novo.
 */
async function celularTrocadoHaPoucoPorQuemNaoEDirecao(schoolId: string, userId: string): Promise<boolean> {
  const desde = new Date(Date.now() - JANELA_CELULAR_TROCADO_MS);
  const troca = await prisma.alteracaoCadastro.findFirst({
    where: {
      schoolId,
      entidade: ENTIDADE_USUARIO,
      entidadeId: userId,
      campo: CAMPO_CELULAR,
      criadoEm: { gte: desde },
      valorNovo: { endsWith: "(por quem não é direção)" },
    },
    select: { id: true },
  });
  return troca != null;
}

/**
 * Cadastro da equipe (Francis, 18/12/2026): a secretaria cadastra e edita professores e
 * auxiliares e redefine a senha deles; direção, coordenação e secretaria (inclusive ela mesma
 * e colegas) ela não edita, assim como não promove ninguém a essas funções nem marca
 * `isCoordenacao`. Desativar/reativar ou excluir qualquer pessoa — equipe ou responsável —
 * é só da direção (evitar exclusão proposital). Responsável a secretaria edita o nome;
 * celular (login da família) só a direção troca. Função lida do banco, vale na hora.
 */
async function bloqueioCadastroEquipe(
  sessaoId: string,
  alvo: {
    id: string;
    role: "ADMIN" | "STAFF" | "GUARDIAN";
    funcao: Parameters<typeof ehDirecao>[0]["funcao"];
    isCoordenacao: boolean;
    active: boolean;
  },
  opcoes: {
    novaFuncao?: Parameters<typeof podeEditarCadastroEquipe>[2];
    novoIsCoordenacao?: boolean;
    novoActive?: boolean;
    excluir?: boolean;
  } = {},
): Promise<string | null> {
  const quem = await prisma.user.findUnique({
    where: { id: sessaoId },
    select: { role: true, funcao: true, isCoordenacao: true },
  });
  if (!quem) return MENSAGEM_SECRETARIA_SO_PROFESSORES_AUXILIARES;
  if (ehDirecao(quem)) return null;
  if (alvo.role === "GUARDIAN") {
    if (opcoes.excluir || (opcoes.novoActive !== undefined && opcoes.novoActive !== alvo.active)) {
      return MENSAGEM_SO_DIRECAO_EXCLUI;
    }
    return null;
  }
  if (
    (opcoes.excluir || (opcoes.novoActive !== undefined && opcoes.novoActive !== alvo.active)) &&
    !podeDesativarOuExcluirCadastroEquipe(quem)
  ) {
    return MENSAGEM_SO_DIRECAO_DESATIVA_EXCLUI_EQUIPE;
  }
  if (ehSecretaria(quem) && opcoes.novoIsCoordenacao === true) {
    return "A secretaria não pode marcar alguém como coordenação. Peça à direção.";
  }
  if (podeEditarCadastroEquipe(quem, alvo, opcoes.novaFuncao)) return null;
  return MENSAGEM_SECRETARIA_SO_PROFESSORES_AUXILIARES;
}
