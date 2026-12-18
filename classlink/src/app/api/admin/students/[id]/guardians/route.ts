import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/session";
import { handleApiError } from "@/lib/http";
import { linkGuardianSchema } from "@/lib/validators";
import { hashPassword } from "@/lib/auth";
import { normalizePhoneBR, samePhoneBR } from "@/lib/whatsapp";
import { telefoneEmUso } from "@/lib/usuarios";
import { descreverEnvio, enviarAcessoPeloApp } from "@/lib/envio-acesso";
import { responsaveisSemelhantes } from "@/lib/nomes-semelhantes";
import { ehDirecao, MENSAGEM_VINCULAR_RESPONSAVEL_EXISTENTE } from "@/lib/equipe";
import { MENSAGEM_SENHA_RESPONSAVEL_SO_DIRECAO, mostraSenhaNoPainel } from "@/lib/protecao-exclusao";

/** Vincula um responsável (existente ou novo) a um aluno. Vínculo explícito e revogável (LGPD). */
export async function POST(request: NextRequest, ctx: RouteContext<"/api/admin/students/[id]/guardians">) {
  try {
    const session = await requireRole("ADMIN");
    const { id: studentId } = await ctx.params;
    const body = linkGuardianSchema.parse(await request.json());

    // Só a direção define a senha de um responsável novo e vê a senha provisória quando o
    // WhatsApp falha (auditoria de permissões, Francis, 18/12/2026): com ela, a secretaria
    // entraria como a família e veria boletos e contrato.
    const quem = await prisma.user.findUnique({ where: { id: session.sub }, select: { role: true, funcao: true } });
    const souDirecao = quem != null && ehDirecao(quem);
    if (body.password && !souDirecao) {
      return NextResponse.json({ error: MENSAGEM_SENHA_RESPONSAVEL_SO_DIRECAO }, { status: 403 });
    }

    const student = await prisma.student.findFirst({ where: { id: studentId, schoolId: session.schoolId } });
    if (!student) return NextResponse.json({ error: "Aluno não encontrado" }, { status: 404 });

    const email = body.guardianEmail?.toLowerCase();
    // Nem toda família tem e-mail — quando não informado, o cadastro é feito só com
    // telefone (login também funciona por telefone, ver /api/auth/login).
    // Telefone sempre padronizado (55 + DDD + número): o login por telefone compara exatamente.
    // Um número inválido é recusado em vez de gravado como veio digitado.
    let phone: string | undefined;
    if (body.guardianPhone) {
      phone = normalizePhoneBR(body.guardianPhone) ?? undefined;
      if (!phone) return NextResponse.json({ error: "Celular inválido. Use o DDD, ex.: (21) 98765-4321." }, { status: 400 });
    }

    let guardian = body.guardianId
      ? await prisma.user.findFirst({ where: { id: body.guardianId, schoolId: session.schoolId, role: "GUARDIAN", deletedAt: null } })
      : email
      ? await prisma.user.findUnique({ where: { email } })
      : phone
        ? (
            await prisma.user.findMany({ where: { role: "GUARDIAN", schoolId: session.schoolId, phone: { not: null } } })
          ).find((candidate) => candidate.phone && samePhoneBR(candidate.phone, phone)) ?? null
        : null;
    let temporaryPassword: string | undefined;

    // Vincular responsável JÁ existente (por id, e-mail ou celular) a um aluno dá a essa
    // conta acesso aos dados/boletos dele: só a direção. Secretaria cadastra novo.
    if (guardian && !souDirecao) {
      return NextResponse.json({ error: MENSAGEM_VINCULAR_RESPONSAVEL_EXISTENTE }, { status: 403 });
    }

    if (!guardian && body.guardianId) {
      return NextResponse.json({ error: "Responsável não encontrado" }, { status: 404 });
    }

    // Antes de criar outro login: já existe responsável com nome parecido? Pode ser a mesma
    // pessoa com outro celular/e-mail (ex.: cadastrando o segundo filho). A tela pergunta.
    if (!guardian && !body.confirmarNovo) {
      const semelhantes = await responsaveisSemelhantes(session.schoolId, body.guardianName);
      if (semelhantes.length > 0) {
        return NextResponse.json(
          {
            error: "Já existe responsável com nome parecido. Confira se é a mesma pessoa.",
            codigo: "RESPONSAVEL_SEMELHANTE",
            semelhantes,
          },
          { status: 409 },
        );
      }
    }

    // O login por telefone procura um único usuário: o mesmo celular não pode estar em duas
    // contas (de qualquer escola ou perfil). Vale também quando o responsável é criado com e-mail.
    if (!guardian && phone && (await telefoneEmUso(phone))) {
      return NextResponse.json(
        {
          error: "Este celular já está cadastrado para outro usuário. Se for a mesma pessoa, vincule o responsável que já existe.",
          codigo: "CELULAR_EM_USO",
        },
        { status: 409 },
      );
    }

    if (!guardian) {
      temporaryPassword = body.password ?? randomBytes(6).toString("hex");
      guardian = await prisma.user.create({
        data: {
          email,
          name: body.guardianName,
          phone,
          role: "GUARDIAN",
          schoolId: session.schoolId,
          passwordHash: await hashPassword(temporaryPassword),
          senhaProvisoria: true,
        },
      });
    } else if (guardian.schoolId !== session.schoolId || guardian.role !== "GUARDIAN") {
      return NextResponse.json({ error: "Contato já usado por outro usuário nesta ou noutra escola" }, { status: 409 });
    }

    const link = await prisma.guardianStudent.upsert({
      where: { guardianId_studentId: { guardianId: guardian.id, studentId } },
      update: { relation: body.relation },
      create: { guardianId: guardian.id, studentId, relation: body.relation },
    });

    // Ao criar o acesso, envia pelo WhatsApp da escola (pelo próprio ClassLink): convite
    // com o botão ACESSO ou, se a conversa estiver aberta, login e senha direto.
    const envio = temporaryPassword ? await enviarAcessoPeloApp(guardian.id, request.nextUrl.origin, temporaryPassword) : null;

    return NextResponse.json(
      {
        link,
        guardian: { id: guardian.id, email: guardian.email, name: guardian.name },
        // A senha só aparece no painel se não deu para enviar (para repassar pessoalmente).
        temporaryPassword: envio && !envio.enviado && mostraSenhaNoPainel(souDirecao, "GUARDIAN") ? temporaryPassword : undefined,
        novoAcesso: Boolean(temporaryPassword),
        envio: envio && { enviado: envio.enviado, mensagem: descreverEnvio(envio) },
      },
      { status: 201 },
    );
  } catch (error) {
    return handleApiError(error);
  }
}
