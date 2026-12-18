import { z } from "zod";
import "@/lib/zod-sem-eval";
import { NOTA_MAXIMA } from "@/lib/notas";

export const createClassSchema = z.object({
  name: z.string().min(1).max(100),
  year: z.number().int().min(2000).max(2100),
});

export const updateClassSchema = createClassSchema.partial();

import { TURNOS_ALUNO } from "@/lib/turno-aluno";

/**
 * Período de contratação do aluno (turno): um dos quatro horários do modelo da
 * planilha. Obrigatório (Francis, 08/12/2026): todo aluno tem período contratado,
 * sem opção "não informado" — vazio, nulo ou outro valor é recusado. Alunos
 * antigos ainda sem período no banco só ganham um ao serem editados (a coluna
 * continua anulável; a obrigatoriedade é na entrada).
 */
export const turnoAlunoSchema = z.enum(TURNOS_ALUNO, {
  error: "Informe o período de contratação do aluno (Integral, Semi-integral, Parcial ou Escolar).",
});

export const createStudentSchema = z.object({
  // trim: um nome só de espaços não passa, e "Sara " não vira um aluno diferente de "Sara".
  name: z.string().trim().min(1).max(150),
  classId: z.string().min(1),
  birthDate: z.string().datetime().optional(),
  turno: turnoAlunoSchema,
});

/** Código do aluno no Censo Escolar (INEP): 12 dígitos; vazio apaga. */
export const codigoInepAlunoSchema = z
  .string()
  .trim()
  .transform((v) => v.replace(/\D/g, ""))
  .refine((v) => v === "" || /^\d{12}$/.test(v), { message: "O código Censo INEP do aluno tem 12 dígitos." });

/**
 * Edição do aluno: campos parciais (a troca de turma manda só classId), mas o
 * período, quando enviado, tem de ser um dos quatro — não dá para apagar. Quem
 * ainda não tem período só salva a edição do cadastro escolhendo um (a rota
 * confere o resultado); a troca de turma sozinha não é bloqueada.
 */
export const updateStudentSchema = createStudentSchema.partial().extend({ codigoInep: codigoInepAlunoSchema.optional() });

/** No cadastro: a direção confirma quando o nome parece de aluno já cadastrado (irmão, homônimo). */
export const novoAlunoSchema = createStudentSchema.extend({ confirmarSemelhante: z.boolean().optional() });

export const linkGuardianSchema = z
  .object({
    guardianEmail: z.string().email().optional(),
    guardianName: z.string().min(1).max(150),
    guardianPhone: z.string().max(30).optional(),
    relation: z.string().max(50).optional(),
    password: z.string().min(8).max(72).optional(),
    /** Vincular a um responsável já cadastrado (ex.: segundo filho), sem criar outro login. */
    guardianId: z.string().min(1).optional(),
    /** Confirma que é outra pessoa, mesmo havendo responsável com nome parecido. */
    confirmarNovo: z.boolean().optional(),
  })
  .refine((data) => Boolean(data.guardianId || data.guardianEmail || data.guardianPhone), {
    message: "Informe pelo menos um e-mail ou telefone do responsável",
    path: ["guardianEmail"],
  });

const opcionalVazio = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), schema.optional());

/**
 * Cadastro da equipe, no mesmo formato dos responsáveis: nome + celular ou e-mail (pelo
 * menos um) e a função. A senha é opcional — sem ela, o sistema gera uma provisória e
 * oferece o envio pelo WhatsApp.
 */
export const createUserSchema = z
  .object({
    name: z.string().trim().min(1).max(150),
    email: opcionalVazio(z.string().trim().email()),
    phone: opcionalVazio(z.string().trim().max(30)),
    password: opcionalVazio(z.string().min(8).max(72)),
    funcao: z.enum(["DIRECAO", "SECRETARIA", "COORDENACAO", "PROFESSOR", "AUXILIAR"]),
    classIds: z.array(z.string()).optional(),
  })
  .refine((data) => Boolean(data.email || data.phone), {
    message: "Informe pelo menos um celular ou e-mail",
    path: ["phone"],
  });

export const updateUserSchema = z.object({
  name: z.string().min(1).max(150).optional(),
  funcao: z.enum(["DIRECAO", "SECRETARIA", "COORDENACAO", "PROFESSOR", "AUXILIAR"]).optional(),
  phone: z.string().max(30).optional(),
  active: z.boolean().optional(),
  classIds: z.array(z.string()).optional(),
  isCoordenacao: z.boolean().optional(),
  resetPassword: z.boolean().optional(),
  /** Como a pessoa aparece para as famílias (vazio = o cargo). */
  nomeParaFamilias: z.string().trim().max(60).nullable().optional(),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(8).max(72),
});

export const forgotPasswordSchema = z.object({
  identifier: z.string().min(3),
});

export const updateEmailSchema = z.object({
  email: z.string().email(),
  // Senha atual: com a sessão de outra pessoa aberta (aparelho emprestado ou perdido), trocar o
  // e-mail e pedir "esqueci a senha" bastaria para tomar a conta.
  currentPassword: z.string().min(1, "Informe sua senha atual"),
});

export const createPostSchema = z.object({
  title: z.string().min(1).max(200),
  body: z.string().min(1).max(5000),
  audience: z.enum(["SCHOOL", "CLASS"]),
  classId: z.string().optional(),
  anoLetivo: z.coerce.number().int().min(2020).max(2100).optional(),
  mediaUrl: z.string().min(1).optional(), // caminho do objeto no Storage, não uma URL pública
  mediaType: z.enum(["image", "video", "pdf"]).optional(),
  // PDF convertido em imagens no navegador: caminhos das páginas, em ordem (ver lib/midia-aviso).
  mediaPaginas: z.array(z.string().min(1).max(300)).max(10).optional(),
  mediaNome: z.string().max(300).optional(),
});

export const updatePostSchema = z.object({
  title: z.string().min(1).max(200).optional(),
  body: z.string().min(1).max(5000).optional(),
});

export const createEventSchema = z.object({
  title: z.string().min(1).max(200),
  description: z.string().max(2000).optional(),
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime().optional(),
  classId: z.string().optional(), // ausente = evento para toda a escola
  // Visualização programada: famílias/professores só veem a partir desta data/hora.
  visibleFrom: z.string().datetime().optional(),
});

export const sendMessageSchema = z.object({
  body: z.string().min(1).max(4000),
  channel: z.enum(["APP", "WHATSAPP", "EMAIL"]).optional(),
});

/**
 * Mensagem para a família/direção que pode levar um arquivo (declaração, documento, foto). Com
 * arquivo, o texto é opcional. `anexo` é o arquivo grande que o navegador já enviou direto ao
 * armazenamento privado; arquivos até 4 MB vêm em multipart, no campo "file".
 */
export const sendMessageComAnexoSchema = z.object({
  body: z.string().max(4000).optional().default(""),
  channel: z.enum(["APP", "WHATSAPP", "EMAIL"]).optional(),
  anexo: z.object({ path: z.string().min(1).max(300), nome: z.string().max(255).optional() }).optional(),
});

export const createComunicadoSchema = z.object({
  tipo: z.enum(["AUTORIZACAO_PASSEIO", "CONFIRMACAO_REUNIAO", "CIRCULAR"]),
  titulo: z.string().min(1).max(200),
  descricao: z.string().min(1).max(5000),
  audience: z.enum(["SCHOOL", "CLASS", "STUDENT"]),
  classId: z.string().optional(),
  alunoId: z.string().optional(), // obrigatório quando audience = STUDENT; sempre direcionado aos responsáveis do aluno
  anoLetivo: z.coerce.number().int().min(2020).max(2100).optional(),
  prazoResposta: z.string().datetime().optional(),
});

export const createEnqueteSchema = z.object({
  titulo: z.string().trim().min(1).max(200),
  descricao: z.string().trim().max(3000).optional(),
  audience: z.enum(["SCHOOL", "CLASS", "STUDENT"]),
  classId: z.string().optional(),
  alunoId: z.string().optional(),
  // Anônima por padrão; "identificada" só quando a escola escolhe (ex.: reunião individual).
  anonima: z.boolean().default(true),
  // Interna: para a equipe (professores e auxiliares respondem), não para as famílias.
  interna: z.boolean().default(false),
  anoLetivo: z.coerce.number().int().min(2020).max(2100).optional(),
  prazo: z.string().datetime().optional(),
  perguntas: z
    .array(
      z.object({
        tipo: z.string().min(1).max(40),
        texto: z.string().trim().min(1).max(500),
        obrigatoria: z.boolean().default(true),
        opcoes: z.unknown().optional(),
      }),
    )
    .min(1, "Inclua ao menos uma pergunta")
    .max(30, "No máximo 30 perguntas por enquete"),
});

export const responderEnqueteSchema = z.object({
  respostas: z.record(z.string(), z.unknown()),
});

export const responderComunicadoSchema = z.object({
  alunoId: z.string().min(1),
  resposta: z.enum(["AUTORIZADO", "NAO_AUTORIZADO", "CONFIRMADO", "NAO_COMPARECERA", "LIDO"]),
});

export const setMensalidadeSchema = z.object({
  mensalidadeValor: z.number().min(0).max(1_000_000).nullable(),
  // Dia de vencimento escolhido pela direção (padrão 05). Ausente = não muda; null = volta ao padrão.
  diaVencimento: z.number().int().min(1).max(28).nullable().optional(),
  // Primeiro mês proporcional de quem entra no meio do mês ("AAAA-MM"). Ausente = não muda.
  primeiroMesProporcional: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).nullable().optional(),
  // Isento (bolsista): a mensalidade é apagada. Ausente = não muda.
  bolsista: z.boolean().optional(),
});

/** Marca como isentos (bolsistas) os alunos escolhidos que ainda não têm mensalidade lançada. */
export const marcarBolsistasSchema = z.object({
  studentIds: z.array(z.string().min(1)).min(1, "Escolha pelo menos um aluno").max(500),
});

export const setBillingInfoSchema = z.object({
  cpf: z
    .string()
    .transform((v) => v.replace(/\D/g, ""))
    .refine((v) => v.length === 11, "CPF deve ter 11 dígitos"),
  endereco: z.object({
    cep: z.string().min(8).max(9),
    logradouro: z.string().min(1).max(200),
    numero: z.string().min(1).max(20),
    complemento: z.string().max(100).optional(),
    bairro: z.string().min(1).max(100),
    cidade: z
      .string()
      .trim()
      .min(2, "Informe a cidade")
      .max(100)
      // "null"/"undefined" escritos (vindos de autopreenchimento) saíam impressos no boleto.
      .refine((v) => !/^(null|undefined|nan|-)$/i.test(v), "Informe a cidade"),
    uf: z.string().trim().length(2).transform((v) => v.toUpperCase()),
  }),
});

export const setBillingConfigSchema = z.object({
  diaVencimentoPadrao: z.number().int().min(1).max(28).optional(),
  diaEmissaoBoletos: z.number().int().min(1).max(28).optional(),
});

export const createDisciplinaSchema = z.object({
  nome: z.string().min(1).max(100),
});

const notaAte = (max: number, nome: string) =>
  z.number().min(0, `${nome}: a nota não pode ser negativa.`).max(max, `${nome} vale no máximo ${max}.`).nullable();

export const setNotaSchema = z.object({
  trimestre: z.enum(["PRIMEIRO", "SEGUNDO", "TERCEIRO"]),
  trabalho: notaAte(NOTA_MAXIMA.trabalho, "Trabalho").optional(),
  teste: notaAte(NOTA_MAXIMA.teste, "Teste").optional(),
  prova: notaAte(NOTA_MAXIMA.prova, "Prova").optional(),
});

export const markAttendanceSchema = z.object({
  classId: z.string().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida (use AAAA-MM-DD)"),
  marks: z
    .array(
      z.object({
        studentId: z.string().min(1),
        status: z.enum(["PRESENT", "ABSENT", "LATE", "JUSTIFIED"]),
      }),
    )
    .min(1),
  /**
   * false (padrão) = primeiro lançamento do dia: recusado (409) se a turma já tem frequência
   * nesse dia. true = edição consciente do lançamento existente (a tela só manda depois de
   * mostrar que o dia já foi lançado).
   */
  editar: z.boolean().optional().default(false),
});

// ─── Contratos de matrícula ─────────────────────────────────────────────────────
// Campos de formulário multipart chegam como texto — por isso o coerce/enum de string.

export const novoContratoSchema = z.object({
  studentId: z.string().min(1, "Escolha o aluno"),
  anoLetivo: z.coerce.number().int().min(2020).max(2100),
  titulo: z.string().trim().min(3, "Informe o título do contrato").max(150),
});

export const envioAssinadoSchema = z.object({
  metodo: z.enum(["GOVBR", "MANUSCRITA"]),
  // O responsável precisa marcar a declaração de que o arquivo é o contrato assinado por ele.
  declaracao: z.literal("true", { error: "Marque a declaração para enviar o contrato" }),
});

/** Envio de contrato acima de 4 MB: o PDF já está no armazenamento (enviado direto pelo navegador). */
export const envioAssinadoDiretoSchema = envioAssinadoSchema.extend({
  path: z.string().min(1).max(300),
  nomeArquivo: z.string().max(300),
});

/**
 * Direção confirma a renovação assinada fora do app, anexando o PDF. Com `contratoId`, completa
 * o contrato já enviado; sem ele, registra um contrato novo para o aluno (título obrigatório).
 * Campos chegam como texto (formulário) ou JSON (PDF acima de 4 MB já no armazenamento).
 */
export const confirmarRenovacaoSchema = z
  .object({
    studentId: z.string().min(1, "Escolha o aluno"),
    contratoId: z.string().min(1).optional(),
    anoLetivo: z.coerce.number().int().min(2020).max(2100),
    titulo: z.string().trim().max(150).optional(),
    metodo: z.enum(["GOVBR", "MANUSCRITA"], { error: "Informe como o contrato foi assinado" }),
    originalNaEscola: z.enum(["true", "false"]).default("false").transform((v) => v === "true"),
    dataAssinatura: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Informe a data da assinatura")
      .refine((v) => {
        const t = Date.parse(`${v}T00:00:00Z`);
        // Tolera um dia por causa do fuso (a direção informa a data local).
        return Number.isFinite(t) && t >= Date.parse("2020-01-01T00:00:00Z") && t <= Date.now() + 24 * 3600 * 1000;
      }, "A data da assinatura não pode ser no futuro"),
    observacao: z.string().trim().max(300).optional(),
    declaracao: z.literal("true", { error: "Marque a declaração para confirmar a renovação" }),
    // Assinado em papel, PDF anexado depois (ver recusaConfirmacaoSemPdf).
    semPdf: z.enum(["true", "false"]).default("false").transform((v) => v === "true"),
  })
  .refine((d) => d.contratoId || (d.titulo && d.titulo.length >= 3), { message: "Informe o título do contrato", path: ["titulo"] });

export const confirmarRenovacaoDiretoSchema = z.object({
  path: z.string().min(1).max(300),
  nomeArquivo: z.string().max(300),
});

export const acaoContratoSchema = z.discriminatedUnion("acao", [
  // confirmarSemAssinatura: a direção viu o aviso de que o PDF "gov.br" não tem assinatura digital e aprova mesmo assim.
  z.object({ acao: z.literal("APROVAR"), confirmarSemAssinatura: z.boolean().optional() }),
  z.object({ acao: z.literal("REABRIR"), motivo: z.string().trim().min(3, "Informe o motivo para reabrir").max(500) }),
  z.object({ acao: z.literal("ORIGINAL_RECEBIDO") }),
  z.object({ acao: z.literal("DEVOLVER"), motivo: z.string().trim().min(3, "Informe o motivo da devolução").max(500) }),
]);

/** Cancelar/reativar o envio do contrato (aluno não irá se rematricular). Motivo opcional. */
export const cancelamentoContratoSchema = z.discriminatedUnion("acao", [
  z.object({
    acao: z.literal("CANCELAR"),
    motivo: z.string().trim().max(500).optional().transform((v) => v || null),
  }),
  z.object({ acao: z.literal("REATIVAR") }),
]);

/** Configuração dos lembretes automáticos de pendências (Gestão › Lembretes). */
export const configLembretesSchema = z.object({
  ativos: z.boolean(),
  tipos: z.array(z.enum(["CONTRATO", "COMUNICADO", "BOLETO", "REMATRICULA"])).max(4),
  diasInicio: z.number().int().min(1).max(30),
  intervaloDias: z.number().int().min(2).max(30),
  maxEnvios: z.number().int().min(1).max(10),
});

/** Aviso único de definição das turmas: texto editável pela direção (null = volta ao padrão). */
const textoAvisoTurmas = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use no máximo ${max} caracteres.`)
    .nullable()
    .transform((v) => (v ? v : null));

export const configAvisoTurmasSchema = z.object({
  ativo: z.boolean(),
  titulo: textoAvisoTurmas(80),
  texto: textoAvisoTurmas(280),
});

export const envioAvisoTurmasSchema = z.object({
  responsavelId: z.string().min(1),
  // Texto só para este envio (caso excepcional). Sem ele, vai o texto salvo.
  // Limite maior que o do texto salvo: a mensagem já enviada vem com os nomes preenchidos e pode
  // passar de 280 caracteres; precisa poder ser reenviada como está.
  titulo: textoAvisoTurmas(160).optional(),
  texto: textoAvisoTurmas(600).optional(),
  // A família já recebeu o aviso: a direção confirma que quer mandar de novo.
  repetir: z.boolean().optional(),
});
