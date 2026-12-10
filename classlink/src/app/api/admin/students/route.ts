import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/session";
import { handleApiError } from "@/lib/http";
import { novoAlunoSchema } from "@/lib/validators";
import { nomesSemelhantes } from "@/lib/nomes-semelhantes";
import { ehDirecao } from "@/lib/equipe";
import { ehCoordenacaoNoBanco } from "@/lib/turmas-acesso";

export async function GET(request: NextRequest) {
  try {
    const session = await requireRole("ADMIN", "STAFF");
    const classId = request.nextUrl.searchParams.get("classId") ?? undefined;

    // Professores e auxiliares: só os alunos das turmas em que lecionam, sem contatos dos
    // responsáveis (telefone e e-mail ficam com a gestão, LGPD).
    if (session.role === "STAFF" && !(await ehCoordenacaoNoBanco(session.sub))) {
      const alunos = await prisma.student.findMany({
        where: {
          schoolId: session.schoolId,
          deletedAt: null,
          class: { teachers: { some: { teacherId: session.sub } } },
          ...(classId ? { classId } : {}),
        },
        select: { id: true, name: true, classId: true, turno: true, class: { select: { id: true, name: true, year: true } } },
        orderBy: { name: "asc" },
      });
      return NextResponse.json({ students: alunos });
    }

    const students = await prisma.student.findMany({
      where: { schoolId: session.schoolId, deletedAt: null, ...(classId ? { classId } : {}) },
      include: {
        class: { select: { id: true, name: true, year: true } },
        guardians: { include: { guardian: { select: { id: true, name: true, email: true, phone: true } } } },
      },
      orderBy: { name: "asc" },
    });

    // Mensalidade, vencimento e bolsa são dados financeiros: só a direção recebe. Secretaria,
    // coordenação e professores veem o cadastro sem esses campos.
    const quem = await prisma.user.findUnique({ where: { id: session.sub }, select: { role: true, funcao: true } });
    if (!quem || !ehDirecao(quem)) {
      return NextResponse.json({ students: students.map(semDadosFinanceiros) });
    }
    return NextResponse.json({ students });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await requireRole("ADMIN");
    const body = novoAlunoSchema.parse(await request.json());

    // O mesmo aluno cadastrado duas vezes vira duas cobranças por mês (uma por cadastro).
    // Nome semelhante a um aluno ativo: devolve quem é, e só cria se a direção confirmar.
    if (!body.confirmarSemelhante) {
      const ativos = await prisma.student.findMany({
        where: { schoolId: session.schoolId, deletedAt: null },
        select: { id: true, name: true, class: { select: { name: true } } },
      });
      const semelhantes = ativos.filter((a) => nomesSemelhantes(a.name, body.name));
      if (semelhantes.length > 0) {
        return NextResponse.json(
          {
            error: "Já existe aluno com nome parecido.",
            semelhantes: semelhantes.map((a) => ({ id: a.id, name: a.name, turma: a.class.name })),
          },
          { status: 409 },
        );
      }
    }

    const cls = await prisma.class.findFirst({ where: { id: body.classId, schoolId: session.schoolId } });
    if (!cls) return NextResponse.json({ error: "Turma não encontrada" }, { status: 404 });

    const student = await prisma.student.create({
      data: {
        name: body.name,
        classId: body.classId,
        schoolId: session.schoolId,
        birthDate: body.birthDate ? new Date(body.birthDate) : undefined,
        turno: body.turno,
        // Turma do aluno no ano dela (Notas do ano seguem o aluno se ele mudar de turma depois).
        turmasPorAno: { create: { classId: cls.id, anoLetivo: cls.year } },
      },
    });
    return NextResponse.json({ student }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}

function semDadosFinanceiros<T extends { mensalidadeValor: unknown; diaVencimento: unknown; primeiroMesProporcional?: unknown; bolsista: unknown }>(aluno: T) {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { mensalidadeValor, diaVencimento, primeiroMesProporcional, bolsista, ...resto } = aluno;
  return resto;
}
