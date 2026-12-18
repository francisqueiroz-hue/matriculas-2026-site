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
  MENSAGEM_SECRETARIA_SO_PROFESSORES_AUXILIARES,
  podeEditarCadastroEquipe,
  perfilDaFuncao,
} from "@/lib/equipe";
import { descreverEnvio, enviarAcessoPeloApp } from "@/lib/envio-acesso";
import { encerrarTodasAsSessoes } from "@/lib/renovacao-sessao";

export async function PATCH(request: NextRequest, ctx: RouteContext<"/api/admin/users/[id]">) {
  try {
    const session = await requireRole("ADMIN");
    const { id } = await ctx.params;
    const body = updateUserSchema.parse(await request.json());

    const existing = await prisma.user.findFirst({ where: { id, schoolId: session.schoolId } });
    if (!existing) return NextResponse.json({ error: "Usuário não encontrado" }, { status: 404 });

    const bloqueio = await bloqueioCadastroEquipe(session.sub, existing, body.funcao, body.isCoordenacao);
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
      return updated;
    });

    // Nova senha: envia pelo WhatsApp da escola (pelo próprio ClassLink).
    const envio = temporaryPassword ? await enviarAcessoPeloApp(user.id, request.nextUrl.origin, temporaryPassword) : null;

    return NextResponse.json({
      user: { id: user.id, name: user.name, active: user.active },
      // A senha só aparece no painel se não deu para enviar (para repassar pessoalmente).
      temporaryPassword: envio && !envio.enviado ? temporaryPassword : undefined,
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
    const bloqueio = await bloqueioCadastroEquipe(session.sub, existing);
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
 * Cadastro da equipe (Francis, 18/12/2026): a secretaria só edita professores e auxiliares —
 * editar, excluir e redefinir senha de direção, coordenação ou secretaria (inclusive ela
 * mesma e colegas) é só da direção, assim como promover alguém a essas funções ou marcar
 * `isCoordenacao`. Responsáveis (GUARDIAN) seguem como antes: secretaria edita em Alunos/Acessos.
 * A função de quem chama é lida do banco, então vale na hora mesmo com token antigo.
 */
async function bloqueioCadastroEquipe(
  sessaoId: string,
  alvo: { id: string; role: "ADMIN" | "STAFF" | "GUARDIAN"; funcao: Parameters<typeof ehDirecao>[0]["funcao"]; isCoordenacao: boolean },
  novaFuncao?: Parameters<typeof podeEditarCadastroEquipe>[2],
  novoIsCoordenacao?: boolean,
): Promise<string | null> {
  if (alvo.role === "GUARDIAN") return null;
  const quem = await prisma.user.findUnique({
    where: { id: sessaoId },
    select: { role: true, funcao: true, isCoordenacao: true },
  });
  if (!quem) return MENSAGEM_SECRETARIA_SO_PROFESSORES_AUXILIARES;
  if (ehDirecao(quem)) return null;
  if (ehSecretaria(quem) && novoIsCoordenacao === true) {
    return "A secretaria não pode marcar alguém como coordenação. Peça à direção.";
  }
  if (podeEditarCadastroEquipe(quem, alvo, novaFuncao)) return null;
  return MENSAGEM_SECRETARIA_SO_PROFESSORES_AUXILIARES;
}
