"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AdminGuard } from "@/components/AdminGuard";
import { apiFetch, apiJson } from "@/lib/api-client";
import { ROTULO_CAMPO } from "@/lib/historico-cadastro";
import { useCurrentUser } from "@/components/UserContext";
import { ehDirecao } from "@/lib/equipe";
import { textoSenhaNaoEnviada } from "@/lib/protecao-exclusao";
import { BuscaAluno } from "@/components/BuscaAluno";
import { filtrarAlunos } from "@/lib/busca-aluno";
import { ROTULO_TURNO, TURNOS_ALUNO, rotuloTurno } from "@/lib/turno-aluno";
import { filtrarAnosReais } from "@/lib/ano-letivo";

interface ClassOption {
  id: string;
  name: string;
  year: number;
}

interface HistoricoItem {
  id: string;
  campo: string;
  valorAnterior: string | null;
  valorNovo: string | null;
  porNome: string;
  criadoEm: string;
}

interface StudentItem {
  id: string;
  name: string;
  codigoInep?: string | null;
  turno?: string | null;
  class: { id: string; name: string; year: number };
  guardians: {
    responsavelFinanceiro?: boolean;
    guardian: { id: string; name: string; email: string | null; phone: string | null };
  }[];
  mensalidadeValor: string | null;
  diaVencimento: number | null;
  primeiroMesProporcional?: string | null;
  /** Isento de mensalidade (bolsa integral). */
  bolsista: boolean;
}

/**
 * Seção "Período de contratação" do cadastro do aluno (Francis, 08/12/2026):
 * Integral, Semi-integral, Parcial ou Escolar. É o campo `turno` do aluno —
 * sai na coluna "Horário:" da Planilha de Alunos (geral e por turma) e no
 * painel da turma na aba Turmas. Obrigatório: todo aluno tem período
 * contratado, sem opção "Não informado" — não cadastra nem salva a edição
 * sem escolher (aluno antigo sem período aparece com nenhuma opção marcada).
 */
function SecaoPeriodoContratacao({
  nome,
  valor,
  onChange,
}: {
  nome: string;
  valor: string;
  onChange: (valor: string) => void;
}) {
  const opcoes = TURNOS_ALUNO.map((t) => ({ valor: t, rotulo: ROTULO_TURNO[t] }));
  return (
    <fieldset className="w-full rounded-md border border-slate-200 p-3 dark:border-slate-800">
      <legend className="px-1 text-xs font-semibold">Período de contratação (obrigatório)</legend>
      <div className="flex flex-wrap gap-2">
        {opcoes.map((opcao) => (
          <label
            key={opcao.valor}
            className={`cursor-pointer rounded-full border px-3 py-1.5 text-sm ${
              valor === opcao.valor
                ? "border-indigo-600 bg-indigo-600 font-semibold text-white"
                : "border-slate-300 hover:border-indigo-400 dark:border-slate-700"
            }`}
          >
            <input
              type="radio"
              name={nome}
              value={opcao.valor}
              checked={valor === opcao.valor}
              onChange={() => onChange(opcao.valor)}
              className="sr-only"
            />
            {opcao.rotulo}
          </label>
        ))}
      </div>
      <p className="mt-2 text-xs text-slate-500">Consta na Planilha de Alunos, na aba Turmas (geral e por turma).</p>
    </fieldset>
  );
}

function AlunosContent() {
  // Mensalidade e bolsa: só a direção vê e altera (o servidor nem envia esses dados aos demais).
  const usuario = useCurrentUser();
  const souDirecao = ehDirecao({ role: usuario.role, funcao: usuario.funcao ?? null });
  const [students, setStudents] = useState<StudentItem[] | null>(null);
  const [classes, setClasses] = useState<ClassOption[]>([]);
  const [name, setName] = useState("");
  // Ano letivo do cadastro de novo aluno: filtra o seletor de turma para não
  // matricular na turma do ano errado (os nomes se repetem entre os anos).
  const [cadastroAno, setCadastroAno] = useState(new Date().getFullYear());
  const [classId, setClassId] = useState("");
  const [turno, setTurno] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [guardianForms, setGuardianForms] = useState<
    Record<string, { email: string; guardianName: string; phone: string; relation: string }>
  >({});
  const [feedback, setFeedback] = useState<Record<string, string>>({});
  const [aviso, setAviso] = useState<string | null>(null);
  const [semelhantes, setSemelhantes] = useState<Record<string, Semelhante[]>>({});
  // Link wa.me com a mensagem de acesso, para a escola enviar do próprio WhatsApp.
  const [billingForms, setBillingForms] = useState<Record<string, { mensalidadeValor: string; diaVencimento: string; primeiroMesProporcional: string; bolsista: boolean }>>({});
  const [marcandoBolsistas, setMarcandoBolsistas] = useState(false);
  const [editingGuardianId, setEditingGuardianId] = useState<string | null>(null);
  const [editGuardianName, setEditGuardianName] = useState("");
  const [editGuardianPhone, setEditGuardianPhone] = useState("");
  const [editGuardianError, setEditGuardianError] = useState<string | null>(null);
  const [editingStudentId, setEditingStudentId] = useState<string | null>(null);
  const [editStudentName, setEditStudentName] = useState("");
  const [editStudentInep, setEditStudentInep] = useState("");
  const [editStudentTurno, setEditStudentTurno] = useState("");
  const [editStudentError, setEditStudentError] = useState<string | null>(null);
  // Histórico de alterações aberto (um aluno por vez); null = carregando.
  const [historicoAlunoId, setHistoricoAlunoId] = useState<string | null>(null);
  const [historico, setHistorico] = useState<HistoricoItem[] | null>(null);
  const [historicoErro, setHistoricoErro] = useState<string | null>(null);
  // Troca de turma aberta (um aluno por vez).
  const [trocaAlunoId, setTrocaAlunoId] = useState<string | null>(null);
  const [trocaAno, setTrocaAno] = useState(new Date().getFullYear());
  const [trocaTurmaId, setTrocaTurmaId] = useState("");
  const [trocaErro, setTrocaErro] = useState<string | null>(null);
  const [trocando, setTrocando] = useState(false);
  // Aluno cuja resposta é esperada: resposta atrasada de outro aluno é descartada.
  const historicoPedido = useRef<string | null>(null);
  // Termo da busca do alto: filtra também a lista completa, para editar sem rolar.
  const [busca, setBusca] = useState("");
  const [destacadoId, setDestacadoId] = useState<string | null>(null);

  function load() {
    apiJson<{ students: StudentItem[] }>("/api/admin/students").then((data) => setStudents(data.students));
    apiJson<{ classes: ClassOption[] }>("/api/admin/classes").then((data) => setClasses(data.classes));
  }
  useEffect(load, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!turno) {
      setError("Escolha o período de contratação do aluno (Integral, Semi-integral, Parcial ou Escolar).");
      return;
    }
    try {
      const enviar = (confirmarSemelhante: boolean) =>
        apiFetch("/api/admin/students", { method: "POST", body: JSON.stringify({ name, classId, turno, confirmarSemelhante }) });
      let resposta = await enviar(false);
      if (resposta.status === 409) {
        // Nome parecido com aluno já cadastrado: evita o mesmo aluno com dois cadastros (e duas cobranças).
        const dados = (await resposta.json().catch(() => ({}))) as { semelhantes?: { name: string; turma: string }[] };
        const lista = (dados.semelhantes ?? []).map((a) => `• ${a.name} (${a.turma})`).join("\n");
        const ok = confirm(
          `Já existe aluno com nome parecido:\n${lista}\n\nSe for o mesmo aluno, cancele e use o cadastro existente (cadastrar de novo gera cobrança em dobro). Cadastrar mesmo assim?`,
        );
        if (!ok) return;
        resposta = await enviar(true);
      }
      if (!resposta.ok) {
        const dados = (await resposta.json().catch(() => ({}))) as { error?: string };
        throw new Error(dados.error ?? "Erro ao cadastrar aluno");
      }
      setName("");
      setTurno("");
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao cadastrar aluno");
    }
  }

  async function handleDelete(id: string, nome: string) {
    if (
      !confirm(
        `Excluir ${nome}? O aluno sai das listas e das turmas. Notas, frequência e financeiro ficam guardados no histórico da escola.`,
      )
    ) {
      return;
    }
    // Irmãos que continuam na escola mantêm o acesso da família (o servidor confere).
    const excluirResponsaveis = confirm(
      "Excluir também o acesso dos responsáveis que não têm outro aluno na escola?\n\nOK = excluir o acesso · Cancelar = manter o acesso",
    );
    try {
      const res = await apiJson<{ responsaveisExcluidos: string[]; responsaveisMantidos: string[] }>(
        `/api/admin/students/${id}${excluirResponsaveis ? "" : "?responsaveis=manter"}`,
        { method: "DELETE" },
      );
      setAviso(
        `${nome} excluído(a).` +
          (res.responsaveisExcluidos.length ? ` Acesso excluído: ${res.responsaveisExcluidos.join(", ")}.` : "") +
          (res.responsaveisMantidos.length ? ` Continuam com acesso: ${res.responsaveisMantidos.join(", ")}.` : ""),
      );
      load();
    } catch (err) {
      setAviso(err instanceof Error ? err.message : "Erro ao excluir aluno");
    }
  }

  function guardianForm(studentId: string) {
    return guardianForms[studentId] ?? { email: "", guardianName: "", phone: "", relation: "" };
  }

  async function handleLinkGuardian(
    studentId: string,
    e: React.FormEvent | null,
    extra: { guardianId?: string; confirmarNovo?: boolean } = {},
  ) {
    e?.preventDefault();
    const form = guardianForm(studentId);
    if (!extra.guardianId && !form.email && !form.phone) {
      setFeedback((prev) => ({ ...prev, [studentId]: "Informe pelo menos um e-mail ou telefone do responsável." }));
      return;
    }
    try {
      const res = await apiFetch(`/api/admin/students/${studentId}/guardians`, {
        method: "POST",
        body: JSON.stringify({
          guardianEmail: extra.guardianId ? undefined : form.email || undefined,
          guardianName: form.guardianName,
          guardianPhone: extra.guardianId ? undefined : form.phone || undefined,
          relation: form.relation,
          ...extra,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        codigo?: string;
        semelhantes?: Semelhante[];
        temporaryPassword?: string;
        novoAcesso?: boolean;
        envio?: { enviado: boolean; mensagem: string } | null;
      };
      // Responsável com nome parecido já cadastrado: pergunta se é a mesma pessoa.
      if (res.status === 409 && data.codigo === "RESPONSAVEL_SEMELHANTE") {
        setSemelhantes((prev) => ({ ...prev, [studentId]: data.semelhantes ?? [] }));
        setFeedback((prev) => ({ ...prev, [studentId]: "" }));
        return;
      }
      if (!res.ok) throw new Error(data.error ?? `Erro ${res.status}`);
      setSemelhantes((prev) => ({ ...prev, [studentId]: [] }));
      setFeedback((prev) => ({
        ...prev,
        [studentId]: !data.novoAcesso
          ? "Responsável vinculado."
          : data.envio?.enviado
            ? `Responsável criado. ${data.envio.mensagem}`
            : `Responsável criado. ${textoSenhaNaoEnviada(data.envio?.mensagem, data.temporaryPassword, "entregue pessoalmente ou tente de novo em Acessos.")}`,
      }));
      setGuardianForms((prev) => ({ ...prev, [studentId]: { email: "", guardianName: "", phone: "", relation: "" } }));
      load();
    } catch (err) {
      setFeedback((prev) => ({ ...prev, [studentId]: err instanceof Error ? err.message : "Erro ao vincular" }));
    }
  }

  async function handleUnlinkGuardian(studentId: string, guardianId: string, nome: string) {
    if (!confirm(`Revogar o vínculo de ${nome} com este aluno?`)) return;
    const excluir = confirm(
      `Se ${nome} não tiver outro aluno na escola, excluir também o acesso ao ClassLink?\n\nOK = excluir o acesso · Cancelar = só desvincular`,
    );
    try {
      const res = await apiJson<{ responsavelExcluido: boolean }>(
        `/api/admin/students/${studentId}/guardians/${guardianId}${excluir ? "?excluir=1" : ""}`,
        { method: "DELETE" },
      );
      setFeedback((prev) => ({
        ...prev,
        [studentId]: res.responsavelExcluido
          ? `Vínculo revogado e acesso de ${nome} excluído.`
          : `Vínculo revogado.${excluir ? ` ${nome} continua com acesso por ter outro aluno na escola.` : ""}`,
      }));
      load();
    } catch (err) {
      setFeedback((prev) => ({ ...prev, [studentId]: err instanceof Error ? err.message : "Erro ao revogar vínculo" }));
    }
  }

  async function handleResetGuardianPassword(studentId: string, guardianId: string) {
    if (!confirm("Gerar uma nova senha temporária para este responsável? A senha atual deixará de funcionar.")) return;
    try {
      const data = await apiJson<{ temporaryPassword?: string; novoAcesso?: boolean; envio?: { enviado: boolean; mensagem: string } | null }>(
        `/api/admin/users/${guardianId}`,
        { method: "PATCH", body: JSON.stringify({ resetPassword: true }) },
      );
      setFeedback((prev) => ({
        ...prev,
        [studentId]: data.envio?.enviado
          ? `Nova senha gerada. ${data.envio.mensagem}`
          : textoSenhaNaoEnviada(data.envio?.mensagem, data.temporaryPassword, "entregue pessoalmente."),
      }));
    } catch (err) {
      setFeedback((prev) => ({ ...prev, [studentId]: err instanceof Error ? err.message : "Erro ao redefinir senha" }));
    }
  }

  function startEditGuardian(guardian: { id: string; name: string; phone: string | null }) {
    setEditingGuardianId(guardian.id);
    setEditGuardianName(guardian.name);
    setEditGuardianPhone(guardian.phone ?? "");
    setEditGuardianError(null);
  }

  async function handleSaveGuardian(e: React.FormEvent) {
    e.preventDefault();
    if (!editingGuardianId) return;
    setEditGuardianError(null);
    try {
      await apiJson(`/api/admin/users/${editingGuardianId}`, {
        method: "PATCH",
        body: JSON.stringify({ name: editGuardianName, phone: editGuardianPhone }),
      });
      setEditingGuardianId(null);
      load();
    } catch (err) {
      setEditGuardianError(err instanceof Error ? err.message : "Erro ao salvar");
    }
  }

  function startEditStudent(student: StudentItem) {
    setEditingStudentId(student.id);
    setEditStudentName(student.name);
    setEditStudentInep(student.codigoInep ?? "");
    setEditStudentTurno(student.turno ?? "");
    setEditStudentError(null);
  }

  async function handleSaveStudent(e: React.FormEvent) {
    e.preventDefault();
    if (!editingStudentId) return;
    setEditStudentError(null);
    if (!editStudentTurno) {
      setEditStudentError("Escolha o período de contratação do aluno (Integral, Semi-integral, Parcial ou Escolar).");
      return;
    }
    try {
      await apiJson(`/api/admin/students/${editingStudentId}`, {
        method: "PATCH",
        body: JSON.stringify({ name: editStudentName, codigoInep: editStudentInep, turno: editStudentTurno }),
      });
      setFeedback((prev) => ({ ...prev, [editingStudentId]: "Cadastro do aluno atualizado." }));
      setEditingStudentId(null);
      if (historicoAlunoId === editingStudentId) {
        historicoPedido.current = null;
        setHistoricoAlunoId(null);
      }
      load();
    } catch (err) {
      setEditStudentError(err instanceof Error ? err.message : "Erro ao salvar");
    }
  }

  async function toggleHistorico(studentId: string) {
    if (historicoAlunoId === studentId) {
      historicoPedido.current = null;
      setHistoricoAlunoId(null);
      return;
    }
    historicoPedido.current = studentId;
    setHistoricoAlunoId(studentId);
    setHistorico(null);
    setHistoricoErro(null);
    try {
      const data = await apiJson<{ historico: HistoricoItem[] }>(`/api/admin/students/${studentId}/historico`);
      if (historicoPedido.current === studentId) setHistorico(data.historico);
    } catch (err) {
      if (historicoPedido.current === studentId) setHistoricoErro(err instanceof Error ? err.message : "Erro ao carregar o histórico");
    }
  }

  function toggleTrocaTurma(student: StudentItem) {
    if (trocaAlunoId === student.id) {
      setTrocaAlunoId(null);
      return;
    }
    setTrocaAlunoId(student.id);
    setTrocaAno(student.class.year);
    setTrocaTurmaId("");
    setTrocaErro(null);
  }

  async function handleTrocarTurma(student: StudentItem) {
    if (!trocaTurmaId || trocaTurmaId === student.class.id) {
      setTrocaErro("Escolha uma turma diferente da atual.");
      return;
    }
    const destino = classes.find((c) => c.id === trocaTurmaId);
    if (!destino) {
      setTrocaErro("Turma não encontrada.");
      return;
    }
    if (
      !confirm(
        `Mover ${student.name} de ${student.class.name} (${student.class.year}) para ${destino.name} (${destino.year})?\n\nA troca fica registrada no histórico do cadastro do aluno.`,
      )
    ) {
      return;
    }
    setTrocando(true);
    setTrocaErro(null);
    try {
      const res = await apiFetch(`/api/admin/students/${student.id}`, {
        method: "PATCH",
        body: JSON.stringify({ classId: trocaTurmaId }),
      });
      if (!res.ok) {
        const dados = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(dados.error ?? `Erro ${res.status}`);
      }
      setFeedback((prev) => ({ ...prev, [student.id]: `Aluno transferido para ${destino.name} (${destino.year}).` }));
      setTrocaAlunoId(null);
      load();
    } catch (err) {
      setTrocaErro(err instanceof Error ? err.message : "Erro ao trocar de turma");
    } finally {
      setTrocando(false);
    }
  }

  function billingForm(student: StudentItem) {
    return (
      billingForms[student.id] ?? {
        mensalidadeValor: student.mensalidadeValor ?? "",
        diaVencimento: student.diaVencimento ? String(student.diaVencimento) : "5",
        primeiroMesProporcional: student.primeiroMesProporcional ?? "",
        bolsista: student.bolsista,
      }
    );
  }

  async function handleSalvarMensalidade(studentId: string, e: React.FormEvent) {
    e.preventDefault();
    const form = billingForm(students!.find((s) => s.id === studentId)!);
    try {
      const r = await apiJson<{
        boletosAjustados?: number;
        boletosMantidosNovoDiaPassado?: number;
        boletosEmitidosDiaAntigo?: { mesReferencia: string; vencimento: string }[];
      }>(
        `/api/admin/students/${studentId}/billing`,
        {
          method: "PUT",
          body: JSON.stringify({
            mensalidadeValor: !form.bolsista && form.mensalidadeValor ? Number(form.mensalidadeValor) : null,
            diaVencimento: Number(form.diaVencimento) || 5,
            primeiroMesProporcional: form.primeiroMesProporcional || null,
            bolsista: form.bolsista,
          }),
        },
      );
      setBillingForms((prev) => {
        const resto = { ...prev };
        delete resto[studentId];
        return resto;
      });
      const ajuste =
        (r.boletosAjustados ? ` ${r.boletosAjustados} boleto(s) futuro(s) não emitido(s) ajustado(s) ao novo dia.` : "") +
        (r.boletosMantidosNovoDiaPassado
          ? ` ${r.boletosMantidosNovoDiaPassado} boleto(s) mantido(s) no vencimento atual (novo dia já passou no mês).`
          : "") +
        (r.boletosEmitidosDiaAntigo?.length
          ? ` Atenção: ${r.boletosEmitidosDiaAntigo.length} boleto(s) já emitido(s) no Banco Inter continuam com o dia antigo (${r.boletosEmitidosDiaAntigo
              .map((b) => b.mesReferencia)
              .join(", ")}) — cancele e reemita manualmente no Inter.`
          : "");
      setFeedback((prev) => ({
        ...prev,
        [studentId]: (form.bolsista ? "Marcado como isento (bolsista)." : "Mensalidade atualizada.") + ajuste,
      }));
      load();
    } catch (err) {
      setFeedback((prev) => ({ ...prev, [studentId]: err instanceof Error ? err.message : "Erro ao salvar mensalidade" }));
    }
  }

  // Alunos sem mensalidade lançada e ainda não marcados como isentos.
  const semMensalidade = (students ?? []).filter((s) => !s.bolsista && !s.mensalidadeValor);

  async function marcarSemMensalidadeComoBolsistas() {
    if (semMensalidade.length === 0) return;
    if (!confirm(`Marcar ${semMensalidade.length} aluno(s) sem mensalidade como isentos (bolsistas)? Eles deixam de gerar boleto e o contrato de renovação sai sem parcelas. Fica registrado no histórico de cada aluno.`)) return;
    setMarcandoBolsistas(true);
    try {
      const r = await apiJson<{ marcados: number; ignorados: number }>("/api/admin/students/bolsistas", {
        method: "POST",
        body: JSON.stringify({ studentIds: semMensalidade.map((s) => s.id) }),
      });
      setAviso(`${r.marcados} aluno(s) marcado(s) como isentos (bolsistas).${r.ignorados ? ` ${r.ignorados} não marcado(s): já tinham mensalidade ou isenção.` : ""}`);
      load();
    } catch (err) {
      setAviso(err instanceof Error ? err.message : "Erro ao marcar bolsistas");
    } finally {
      setMarcandoBolsistas(false);
    }
  }

  const listados = students ? filtrarAlunos(students, busca) : null;

  // Anos letivos das turmas carregadas + ano atual, do mais recente ao mais antigo
  // (mesmo padrão da página de Turmas).
  const anos = filtrarAnosReais([...classes.map((c) => c.year), new Date().getFullYear()]);
  const turmasCadastro = classes.filter((c) => c.year === cadastroAno);

  function verCadastro(alunoId: string) {
    setDestacadoId(alunoId);
    document.getElementById(`aluno-${alunoId}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">Alunos</h1>

      <BuscaAluno onTermoChange={setBusca} onVerCadastro={verCadastro} />

      <form onSubmit={handleCreate} className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <label htmlFor="aluno-novo-nome" className="mb-1 block text-xs font-medium">Nome do aluno</label>
          <input
            id="aluno-novo-nome"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="rounded-md border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
          />
        </div>
        <div>
          <label htmlFor="aluno-novo-ano" className="mb-1 block text-xs font-medium">Ano letivo</label>
          <select
            id="aluno-novo-ano"
            value={cadastroAno}
            onChange={(e) => {
              setCadastroAno(Number(e.target.value));
              setClassId("");
            }}
            className="w-28 rounded-md border border-slate-300 px-2 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
          >
            {anos.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="aluno-nova-turma" className="mb-1 block text-xs font-medium">Turma</label>
          <select
            id="aluno-nova-turma"
            required
            value={classId}
            onChange={(e) => setClassId(e.target.value)}
            className="rounded-md border border-slate-300 px-2 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
          >
            <option value="">Selecione</option>
            {turmasCadastro.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <SecaoPeriodoContratacao nome="aluno-novo-periodo-contratacao" valor={turno} onChange={setTurno} />
        <button type="submit" className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700">
          Cadastrar aluno
        </button>
        {classes.length > 0 && turmasCadastro.length === 0 && (
          <p className="text-sm text-slate-500">Nenhuma turma em {cadastroAno}.</p>
        )}
        {error && <p className="text-sm text-red-600">{error}</p>}
      </form>

      {aviso && (
        <p className="rounded-md bg-slate-100 p-3 text-sm text-slate-700 dark:bg-slate-800 dark:text-slate-200" role="status">
          {aviso}
        </p>
      )}

      {souDirecao && semMensalidade.length > 0 && (
        <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100">
          <p className="font-semibold">{semMensalidade.length} aluno(s) sem mensalidade lançada</p>
          <p className="mt-1">{semMensalidade.map((s) => s.name).join(", ")}</p>
          <p className="mt-1">Lance a mensalidade de cada um abaixo ou, se forem bolsistas, marque todos como isentos de uma vez.</p>
          <button
            type="button"
            disabled={marcandoBolsistas}
            onClick={marcarSemMensalidadeComoBolsistas}
            className="mt-2 rounded-md border border-amber-300 bg-white px-3 py-1.5 text-sm font-semibold hover:bg-amber-100 disabled:opacity-60 dark:border-amber-700 dark:bg-slate-900"
          >
            {marcandoBolsistas ? "Marcando…" : `Marcar os ${semMensalidade.length} como isentos (bolsistas)`}
          </button>
        </div>
      )}

      {busca.trim() && students && (
        <p className="text-sm text-slate-500" role="status">
          Lista abaixo filtrada pela busca: {listados?.length ?? 0} de {students.length} aluno(s).
        </p>
      )}

      <ul className="space-y-3">
        {listados?.map((s) => {
          const form = guardianForm(s.id);
          const turmasDoAno = classes.filter((c) => c.year === trocaAno);
          const turmasDestino = turmasDoAno.filter((c) => c.id !== s.class.id);
          return (
            <li
              key={s.id}
              id={`aluno-${s.id}`}
              className={`scroll-mt-48 rounded-xl border bg-white p-4 dark:bg-slate-900 ${
                destacadoId === s.id ? "border-indigo-500 ring-2 ring-indigo-300 dark:ring-indigo-700" : "border-slate-200 dark:border-slate-800"
              }`}
            >
              {editingStudentId === s.id ? (
                <div className="rounded-md border border-indigo-200 p-2 dark:border-indigo-800">
                  <form onSubmit={handleSaveStudent} className="flex flex-wrap items-end gap-2">
                    <label className="text-xs text-slate-500">
                      Nome do aluno
                      <input
                        required
                        maxLength={150}
                        value={editStudentName}
                        onChange={(e) => setEditStudentName(e.target.value)}
                        className="mt-1 block w-64 rounded-md border border-slate-300 px-2 py-1 text-sm dark:border-slate-700 dark:bg-slate-800"
                      />
                    </label>
                    <label className="text-xs text-slate-500">
                      Código Censo INEP (12 dígitos, sai no histórico escolar)
                      <input
                        inputMode="numeric"
                        maxLength={20}
                        placeholder="000000000000"
                        value={editStudentInep}
                        onChange={(e) => setEditStudentInep(e.target.value)}
                        className="mt-1 block w-48 rounded-md border border-slate-300 px-2 py-1 text-sm dark:border-slate-700 dark:bg-slate-800"
                      />
                    </label>
                    <SecaoPeriodoContratacao
                      nome={`aluno-${s.id}-periodo-contratacao`}
                      valor={editStudentTurno}
                      onChange={setEditStudentTurno}
                    />
                    <button type="submit" className="rounded-md bg-indigo-600 px-3 py-1 text-xs font-semibold text-white hover:bg-indigo-700">
                      Salvar
                    </button>
                    <button type="button" onClick={() => setEditingStudentId(null)} className="text-xs text-slate-500 hover:underline">
                      Cancelar
                    </button>
                  </form>
                  {editStudentError && <p className="mt-1 text-xs text-red-600">{editStudentError}</p>}
                </div>
              ) : (
              <div className="flex items-center justify-between">
                <span className="font-medium">
                  {s.name} <span className="text-xs text-slate-500">({s.class.name} · {s.class.year})</span>
                  {s.codigoInep && <span className="ml-2 text-xs text-slate-500">INEP {s.codigoInep}</span>}
                  {s.turno && <span className="ml-2 text-xs text-slate-500">{rotuloTurno(s.turno)}</span>}
                </span>
                <span className="flex items-center gap-3">
                  <button type="button" onClick={() => startEditStudent(s)} className="text-xs text-indigo-600 hover:underline">
                    Editar nome, INEP e período de contratação
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleHistorico(s.id)}
                    aria-expanded={historicoAlunoId === s.id}
                    className="text-xs text-slate-600 hover:underline dark:text-slate-400"
                  >
                    Histórico
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleTrocaTurma(s)}
                    aria-expanded={trocaAlunoId === s.id}
                    className="text-xs text-slate-600 hover:underline dark:text-slate-400"
                  >
                    Trocar de turma
                  </button>
                  <Link href={`/dashboard/fichas?aluno=${s.id}`} className="text-xs text-indigo-700 hover:underline">
                    Ficha da matrícula
                  </Link>
                  {souDirecao && (
                    <button type="button" onClick={() => handleDelete(s.id, s.name)} className="text-xs text-red-600 hover:underline">
                      Excluir
                    </button>
                  )}
                </span>
              </div>
              )}

              {historicoAlunoId === s.id && (
                <div className="mt-2 rounded-md border border-slate-200 bg-slate-50 p-2 text-xs dark:border-slate-700 dark:bg-slate-800">
                  <p className="font-semibold text-slate-600 dark:text-slate-300">Histórico de alterações do cadastro</p>
                  {historicoErro ? (
                    <p className="mt-1 text-red-600">{historicoErro}</p>
                  ) : historico === null ? (
                    <p className="mt-1 text-slate-500">Carregando...</p>
                  ) : historico.length === 0 ? (
                    <p className="mt-1 text-slate-500">Nenhuma alteração registrada.</p>
                  ) : (
                    <ul className="mt-1 space-y-1">
                      {historico.map((h) => (
                        <li key={h.id} className="text-slate-600 dark:text-slate-300">
                          <span className="text-slate-500">{new Date(h.criadoEm).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}</span>
                          {" · "}
                          {h.porNome} alterou <strong>{ROTULO_CAMPO[h.campo] ?? h.campo}</strong>: &ldquo;{h.valorAnterior ?? "(vazio)"}&rdquo; →
                          &ldquo;{h.valorNovo ?? "(vazio)"}&rdquo;
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {trocaAlunoId === s.id && (
                <div className="mt-2 rounded-md border border-slate-200 bg-slate-50 p-3 text-sm dark:border-slate-700 dark:bg-slate-800">
                  <p className="font-semibold text-slate-600 dark:text-slate-300">Trocar de turma</p>
                  <p className="mt-1 text-slate-600 dark:text-slate-300">
                    Turma atual: {s.class.name} ({s.class.year})
                  </p>
                  <div className="mt-2 flex flex-wrap items-end gap-2">
                    <label className="text-xs text-slate-500">
                      Ano letivo
                      <select
                        value={trocaAno}
                        onChange={(e) => {
                          setTrocaAno(Number(e.target.value));
                          setTrocaTurmaId("");
                        }}
                        className="mt-1 block rounded-md border border-slate-300 px-2 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                      >
                        {anos.map((y) => (
                          <option key={y} value={y}>
                            {y}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="text-xs text-slate-500">
                      Nova turma
                      <select
                        value={trocaTurmaId}
                        onChange={(e) => setTrocaTurmaId(e.target.value)}
                        className="mt-1 block rounded-md border border-slate-300 px-2 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                      >
                        <option value="">Selecione</option>
                        {turmasDestino.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} ({c.year})
                          </option>
                        ))}
                      </select>
                    </label>
                    <button
                      type="button"
                      disabled={trocando || !trocaTurmaId}
                      onClick={() => handleTrocarTurma(s)}
                      className="rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                    >
                      {trocando ? "Transferindo…" : "Confirmar troca"}
                    </button>
                    <button type="button" onClick={() => setTrocaAlunoId(null)} className="text-xs text-slate-500 hover:underline">
                      Cancelar
                    </button>
                  </div>
                  {turmasDoAno.length === 0 ? (
                    <p className="mt-1 text-xs text-slate-500">Nenhuma turma em {trocaAno}.</p>
                  ) : (
                    turmasDestino.length === 0 && (
                      <p className="mt-1 text-xs text-slate-500">A única turma de {trocaAno} é a atual.</p>
                    )
                  )}
                  {trocaErro && <p className="mt-1 text-xs text-red-600">{trocaErro}</p>}
                </div>
              )}

              <ul className="mt-2 space-y-1 text-sm">
                {s.guardians.map((g) =>
                  editingGuardianId === g.guardian.id ? (
                    <li key={g.guardian.id} className="rounded-md border border-indigo-200 p-2 dark:border-indigo-800">
                      <form onSubmit={handleSaveGuardian} className="flex flex-wrap items-end gap-2">
                        <label className="text-xs text-slate-500">
                          Nome
                          <input
                            required
                            value={editGuardianName}
                            onChange={(e) => setEditGuardianName(e.target.value)}
                            className="mt-1 block rounded-md border border-slate-300 px-2 py-1 text-sm dark:border-slate-700 dark:bg-slate-800"
                          />
                        </label>
                        <label className="text-xs text-slate-500">
                          Telefone
                          <input
                            value={editGuardianPhone}
                            onChange={(e) => setEditGuardianPhone(e.target.value)}
                            placeholder="(00) 00000-0000"
                            className="mt-1 block rounded-md border border-slate-300 px-2 py-1 text-sm dark:border-slate-700 dark:bg-slate-800"
                          />
                        </label>
                        <button type="submit" className="rounded-md bg-indigo-600 px-3 py-1 text-xs font-semibold text-white hover:bg-indigo-700">
                          Salvar
                        </button>
                        <button type="button" onClick={() => setEditingGuardianId(null)} className="text-xs text-slate-500 hover:underline">
                          Cancelar
                        </button>
                      </form>
                      {editGuardianError && <p className="mt-1 text-xs text-red-600">{editGuardianError}</p>}
                    </li>
                  ) : (
                    <li key={g.guardian.id} className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                      <span>
                        {g.guardian.name} ({g.guardian.email ?? g.guardian.phone ?? "sem contato"}
                        {g.guardian.email && g.guardian.phone ? ` · ${g.guardian.phone}` : ""})
                        {g.responsavelFinanceiro && s.guardians.length > 1 && (
                          <span
                            className="ml-1 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800"
                            title="Recebe e assina o contrato. A direção troca na tela Contratos."
                          >
                            financeiro
                          </span>
                        )}
                      </span>
                      <span className="flex items-center gap-3">
                        <button type="button" onClick={() => startEditGuardian(g.guardian)} className="text-xs text-indigo-600 hover:underline">
                          Editar
                        </button>
                        <button type="button"
                          onClick={() => handleResetGuardianPassword(s.id, g.guardian.id)}
                          className="text-xs text-indigo-600 hover:underline"
                        >
                          Redefinir senha
                        </button>
                        {souDirecao && (
                          <button type="button"
                            onClick={() => handleUnlinkGuardian(s.id, g.guardian.id, g.guardian.name)}
                            className="text-xs text-red-600 hover:underline"
                          >
                            Revogar vínculo
                          </button>
                        )}
                      </span>
                    </li>
                  ),
                )}
              </ul>

              <form onSubmit={(e) => handleLinkGuardian(s.id, e)} className="mt-3 flex flex-wrap gap-2">
                <input
                  required
                  aria-label="Nome do responsável"
                  placeholder="Nome do responsável"
                  value={form.guardianName}
                  onChange={(e) => setGuardianForms((prev) => ({ ...prev, [s.id]: { ...form, guardianName: e.target.value } }))}
                  className="rounded-md border border-slate-300 px-2 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
                <input
                  type="email"
                  aria-label="E-mail do responsável"
                  placeholder="E-mail do responsável (opcional)"
                  value={form.email}
                  onChange={(e) => setGuardianForms((prev) => ({ ...prev, [s.id]: { ...form, email: e.target.value } }))}
                  className="rounded-md border border-slate-300 px-2 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
                <input
                  aria-label="Telefone do responsável"
                  placeholder="Telefone (obrigatório se não tiver e-mail)"
                  value={form.phone}
                  onChange={(e) => setGuardianForms((prev) => ({ ...prev, [s.id]: { ...form, phone: e.target.value } }))}
                  className="w-56 rounded-md border border-slate-300 px-2 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
                <input
                  aria-label="Parentesco"
                  placeholder="Parentesco (opcional)"
                  value={form.relation}
                  onChange={(e) => setGuardianForms((prev) => ({ ...prev, [s.id]: { ...form, relation: e.target.value } }))}
                  className="w-36 rounded-md border border-slate-300 px-2 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
                <button type="submit" className="rounded-md border border-indigo-600 px-3 py-1.5 text-sm font-medium text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950">
                  Vincular responsável
                </button>
              </form>
              {(semelhantes[s.id]?.length ?? 0) > 0 && (
                <div className="mt-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950" role="alert">
                  <p className="font-semibold">Já existe responsável com nome parecido. É a mesma pessoa?</p>
                  <p className="text-xs">
                    Se for, use o cadastro que já existe: a família continua com um único login para todos os filhos.
                  </p>
                  <ul className="mt-2 space-y-2">
                    {semelhantes[s.id].map((r) => (
                      <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-white p-2">
                        <span>
                          <strong>{r.name}</strong>
                          {r.phone && ` · ${formatarTelefoneBR(r.phone)}`}
                          {r.email && ` · ${r.email}`}
                          {r.alunos.length > 0 && <span className="block text-xs text-slate-500">Aluno(s): {r.alunos.join(", ")}</span>}
                        </span>
                        {souDirecao ? (
                          <button
                            type="button"
                            onClick={() => handleLinkGuardian(s.id, null, { guardianId: r.id })}
                            className="rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                          >
                            Usar este cadastro
                          </button>
                        ) : (
                          <span className="text-xs text-slate-500">Vincular cadastro existente é só da direção.</span>
                        )}
                      </li>
                    ))}
                  </ul>
                  <div className="mt-2 flex flex-wrap gap-3 text-xs">
                    <button
                      type="button"
                      onClick={() => handleLinkGuardian(s.id, null, { confirmarNovo: true })}
                      className="font-semibold text-amber-900 underline"
                    >
                      É outra pessoa — cadastrar novo responsável
                    </button>
                    <button type="button" onClick={() => setSemelhantes((prev) => ({ ...prev, [s.id]: [] }))} className="text-slate-600 underline">
                      Cancelar
                    </button>
                  </div>
                </div>
              )}
              <p className="mt-1 text-xs text-slate-500">
                Informe pelo menos um dos dois — e-mail ou telefone. Sem e-mail, o login é feito pelo telefone; o
                próprio responsável pode adicionar um e-mail depois, em Minha conta.
              </p>

              {souDirecao && (
              <form onSubmit={(e) => handleSalvarMensalidade(s.id, e)} className="mt-3 flex flex-wrap items-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                <label className="text-xs text-slate-500">
                  Mensalidade (R$)
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    disabled={billingForm(s).bolsista}
                    value={billingForm(s).bolsista ? "" : billingForm(s).mensalidadeValor}
                    onChange={(e) =>
                      setBillingForms((prev) => ({ ...prev, [s.id]: { ...billingForm(s), mensalidadeValor: e.target.value } }))
                    }
                    className="mt-1 block w-28 rounded-md border border-slate-300 px-2 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </label>
                <label className="text-xs text-slate-500">
                  Vencimento (dia)
                  <select
                    disabled={billingForm(s).bolsista}
                    value={billingForm(s).diaVencimento}
                    onChange={(e) =>
                      setBillingForms((prev) => ({ ...prev, [s.id]: { ...billingForm(s), diaVencimento: e.target.value } }))
                    }
                    className="mt-1 block w-20 rounded-md border border-slate-300 px-2 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                  >
                    {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
                      <option key={d} value={d}>
                        {String(d).padStart(2, "0")}{d === 5 ? " (padrão)" : ""}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-xs text-slate-500" title="Só para quem entra no meio do mês: nesse mês o boleto é proporcional aos dias restantes e vence no dia de entrada.">
                  1º mês proporcional
                  <input
                    type="month"
                    disabled={billingForm(s).bolsista}
                    value={billingForm(s).primeiroMesProporcional}
                    onChange={(e) =>
                      setBillingForms((prev) => ({ ...prev, [s.id]: { ...billingForm(s), primeiroMesProporcional: e.target.value } }))
                    }
                    className="mt-1 block rounded-md border border-slate-300 px-2 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </label>
                <label className="flex min-h-9 items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={billingForm(s).bolsista}
                    onChange={(e) => setBillingForms((prev) => ({ ...prev, [s.id]: { ...billingForm(s), bolsista: e.target.checked } }))}
                    className="h-4 w-4"
                  />
                  Isento de mensalidade (bolsista)
                </label>
                <button type="submit" className="rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800">
                  Salvar mensalidade
                </button>
              </form>
              )}
              {feedback[s.id] && <p className="mt-1 text-xs text-slate-500">{feedback[s.id]}</p>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

interface Semelhante {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  alunos: string[];
}

function formatarTelefoneBR(telefone: string) {
  const d = telefone.replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "");
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return telefone;
}

export default function AlunosPage() {
  return (
    <AdminGuard>
      <AlunosContent />
    </AdminGuard>
  );
}
