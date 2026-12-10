"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { apiJson } from "@/lib/api-client";
import {
  DIA_VENCIMENTO_MENSALIDADE,
  REAJUSTE_RENOVACAO_2027,
  calcularValores,
  diaDoMes,
  etapaPelaTurma,
  formatarDinheiro,
  valoresComReajuste,
  type Arredondamento,
  type BaseReajuste,
  type ConfigContrato,
  type CriterioReajuste,
  type Etapa,
  type PeriodoChave,
} from "@/lib/contrato-modelo/tipos";

const btn =
  "inline-flex min-h-11 items-center justify-center rounded-md px-3 py-2 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:opacity-50";
const btnPrimario = `${btn} bg-indigo-600 text-white hover:bg-indigo-700`;
const btnSecundario = `${btn} border border-slate-300 bg-white text-slate-700 hover:bg-slate-50`;
const campo = "min-h-11 w-full rounded-md border border-slate-300 bg-white px-3 text-sm";
const rotulo = "mb-1 block text-xs font-medium text-slate-600";

interface AlunoOpcao {
  id: string;
  name: string;
  class: { id: string; name: string };
  /** Mensalidade atual cadastrada no financeiro (Decimal chega como texto). */
  mensalidadeValor: string | number | null;
  /** Isento de mensalidade: o contrato sai sem parcelas. */
  bolsista?: boolean;
}

interface RespostaConfig {
  anoLetivo: number;
  config: ConfigContrato;
  salva?: boolean;
  atualizadaEm?: string | null;
  pendencias: string[];
}

const CAMPOS_ESCOLA: { k: keyof ConfigContrato["escola"]; label: string; dica?: string }[] = [
  { k: "endereco", label: "Endereço da escola", dica: "Confira: o contrato original tinha duas grafias diferentes." },
  { k: "cep", label: "CEP" },
  { k: "telefones", label: "Telefones" },
  { k: "email", label: "E-mail da secretaria" },
  { k: "representanteLegal", label: "Representante legal da escola (nome e cargo)" },
  { k: "canalPrivacidade", label: "Canal de privacidade (e-mail do encarregado/LGPD)" },
  { k: "avisoPrivacidade", label: "Onde fica o aviso de privacidade (link ou local)" },
  { k: "portalAluno", label: "Portal do aluno" },
  { k: "siteEscola", label: "Site da escola" },
  { k: "redesSociais", label: "Redes sociais (perfis)" },
];

/** "3.150,00" / "3150,5" / "3150.50" / "3150" → número. Ponto só é decimal se não houver vírgula e vier com 1–2 casas no fim. */
function numero(v: string) {
  const t = v.trim().replace(/[^\d.,]/g, "");
  const normal = t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : /\.\d{1,2}$/.test(t) ? t.replace(/\.(?=.*\.)/g, "") : t.replace(/\./g, "");
  const n = Number(normal);
  return Number.isFinite(n) ? n : 0;
}

/** Campo de dinheiro que aceita "1.234,56" ou "1234.56" sem brigar com o cursor. */
function CampoValor({ id, label, valor, onChange }: { id: string; label: string; valor: number; onChange: (n: number) => void }) {
  const [texto, setTexto] = useState(valor ? formatarDinheiro(valor) : "");
  return (
    <div>
      <label htmlFor={id} className={rotulo}>
        {label}
      </label>
      <div className="flex items-center rounded-md border border-slate-300 bg-white focus-within:ring-2 focus-within:ring-indigo-500">
        <span className="pl-3 text-sm text-slate-500">R$</span>
        <input
          id={id}
          inputMode="decimal"
          value={texto}
          onChange={(e) => {
            setTexto(e.target.value);
            onChange(numero(e.target.value));
          }}
          onBlur={() => setTexto(valor ? formatarDinheiro(valor) : "")}
          className="min-h-11 w-full rounded-md px-2 text-sm outline-none"
          placeholder="0,00"
        />
      </div>
    </div>
  );
}

function Configuracao({ ano }: { ano: number }) {
  const [cfg, setCfg] = useState<ConfigContrato | null>(null);
  const [info, setInfo] = useState<{ salva: boolean; atualizadaEm: string | null }>({ salva: false, atualizadaEm: null });
  const [pendencias, setPendencias] = useState<string[]>([]);
  const [salvando, setSalvando] = useState(false);
  const [msg, setMsg] = useState<{ tipo: "ok" | "erro"; texto: string } | null>(null);
  const [versao, setVersao] = useState(0); // remonta os campos de valor ao recarregar

  useEffect(() => {
    apiJson<RespostaConfig>(`/api/admin/contratos/config?ano=${ano}`)
      .then((r) => {
        setCfg(r.config);
        setPendencias(r.pendencias);
        setInfo({ salva: Boolean(r.salva), atualizadaEm: r.atualizadaEm ?? null });
        setVersao((v) => v + 1);
      })
      .catch((e) => setMsg({ tipo: "erro", texto: e instanceof Error ? e.message : "Erro ao carregar a configuração" }));
  }, [ano]);

  if (!cfg) return msg ? <p role="alert" className="text-sm text-red-700">{msg.texto}</p> : <p className="text-sm text-slate-500">Carregando configuração…</p>;

  const setEscola = (k: keyof ConfigContrato["escola"], v: string) => setCfg({ ...cfg, escola: { ...cfg.escola, [k]: v } });
  const setPeriodo = (i: number, patch: Partial<ConfigContrato["periodos"][number]>) =>
    setCfg({ ...cfg, periodos: cfg.periodos.map((p, j) => (j === i ? { ...p, ...patch } : p)) });

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    setSalvando(true);
    setMsg(null);
    try {
      const r = await apiJson<RespostaConfig>(`/api/admin/contratos/config?ano=${ano}`, { method: "PUT", body: JSON.stringify(cfg) });
      setCfg(r.config);
      setPendencias(r.pendencias);
      setInfo({ salva: true, atualizadaEm: new Date().toISOString() });
      setMsg({ tipo: "ok", texto: "Salvo. Vale para os próximos envios." });
    } catch (err) {
      setMsg({ tipo: "erro", texto: err instanceof Error ? err.message : "Erro ao salvar" });
    } finally {
      setSalvando(false);
    }
  }

  return (
    <form onSubmit={salvar} className="space-y-4">
      <p className="text-sm text-slate-600">
        Tudo aqui é opcional. O que ficar em branco sai no contrato como linha para preencher à mão — por exemplo, os valores, se forem
        combinados por mensagem. O que estiver preenchido entra no contrato no momento do envio; mudar depois não altera contratos já enviados.
        {info.salva && info.atualizadaEm && ` Última alteração: ${new Date(info.atualizadaEm).toLocaleString("pt-BR")}.`}
      </p>

      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold text-slate-900">Valores por período</legend>
        {cfg.periodos.map((p, i) => {
          const v = calcularValores({ parcelaBruta: p.parcelaBruta, parcelaLiquida: p.parcelaLiquida, quantidade: cfg.parcelas.quantidade });
          return (
            <div key={`${p.chave}-${versao}`} className="rounded-lg border border-slate-200 p-3">
              <p className="mb-2 font-medium text-slate-900">{p.nome}</p>
              <div className="grid gap-3 sm:grid-cols-[2fr_1fr_1fr]">
                <div>
                  <label htmlFor={`hor-${p.chave}`} className={rotulo}>
                    Horário
                  </label>
                  <input id={`hor-${p.chave}`} value={p.horario} onChange={(e) => setPeriodo(i, { horario: e.target.value })} className={campo} />
                </div>
                <CampoValor id={`bruta-${p.chave}`} label="Parcela cheia" valor={p.parcelaBruta} onChange={(n) => setPeriodo(i, { parcelaBruta: n })} />
                <CampoValor id={`liq-${p.chave}`} label="Parcela até o vencimento" valor={p.parcelaLiquida} onChange={(n) => setPeriodo(i, { parcelaLiquida: n })} />
              </div>
              {p.parcelaBruta > 0 && (
                <p className="mt-2 text-xs text-slate-500">
                  Anuidade R$ {formatarDinheiro(v.anuidade)} · desconto de pontualidade R$ {formatarDinheiro(v.descontoValor)} ({formatarDinheiro(v.descontoPct)}%)
                </p>
              )}
            </div>
          );
        })}
      </fieldset>

      <fieldset className="grid gap-3 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-semibold text-slate-900">Parcelas</legend>
        <div>
          <label htmlFor="parc-qtd" className={rotulo}>
            Número de parcelas
          </label>
          <input
            id="parc-qtd"
            type="number"
            min={1}
            max={24}
            value={cfg.parcelas.quantidade}
            onChange={(e) => setCfg({ ...cfg, parcelas: { ...cfg.parcelas, quantidade: Number(e.target.value) } })}
            className={campo}
          />
        </div>
        <div>
          <label htmlFor="parc-dia" className={rotulo}>
            Dia do vencimento
          </label>
          <input id="parc-dia" value={`Dia ${diaDoMes(DIA_VENCIMENTO_MENSALIDADE)} de cada mês`} readOnly aria-describedby="parc-dia-dica" className={`${campo} bg-slate-50 text-slate-700`} />
          <p id="parc-dia-dica" className="mt-1 text-xs text-slate-500">
            Padrão da escola: dia {diaDoMes(DIA_VENCIMENTO_MENSALIDADE)}. Aluno novo pode ter outro dia no cadastro (só a direção altera); o contrato dele sai com esse dia. Contrato já configurado mantém o dia {diaDoMes(DIA_VENCIMENTO_MENSALIDADE)}.
          </p>
        </div>
        <div>
          <label htmlFor="parc-pu" className={rotulo}>
            Primeiro e último vencimento
          </label>
          <input
            id="parc-pu"
            placeholder="05/01/2027 a 05/12/2027"
            value={cfg.parcelas.primeiroUltimo}
            onChange={(e) => setCfg({ ...cfg, parcelas: { ...cfg.parcelas, primeiroUltimo: e.target.value } })}
            className={campo}
          />
        </div>
        <div>
          <label htmlFor="parc-per" className={rotulo}>
            Período da anuidade
          </label>
          <input
            id="parc-per"
            placeholder="janeiro a dezembro de 2027"
            value={cfg.parcelas.periodoAnuidade}
            onChange={(e) => setCfg({ ...cfg, parcelas: { ...cfg.parcelas, periodoAnuidade: e.target.value } })}
            className={campo}
          />
        </div>
      </fieldset>

      <fieldset className="grid gap-3 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-semibold text-slate-900">Hora excedente (Cláusula 7ª)</legend>
        <CampoValor
          key={`he-${versao}`}
          id="he-valor"
          label="Valor"
          valor={cfg.horaExcedente.valor}
          onChange={(n) => setCfg({ ...cfg, horaExcedente: { ...cfg.horaExcedente, valor: n } })}
        />
        <div>
          <label htmlFor="he-unid" className={rotulo}>
            Cobrado por
          </label>
          <input
            id="he-unid"
            placeholder="hora"
            value={cfg.horaExcedente.unidade}
            onChange={(e) => setCfg({ ...cfg, horaExcedente: { ...cfg.horaExcedente, unidade: e.target.value } })}
            className={campo}
          />
        </div>
        <div>
          <label htmlFor="he-frac" className={rotulo}>
            Fracionamento
          </label>
          <input
            id="he-frac"
            placeholder="frações de 30 minutos"
            value={cfg.horaExcedente.fracionamento}
            onChange={(e) => setCfg({ ...cfg, horaExcedente: { ...cfg.horaExcedente, fracionamento: e.target.value } })}
            className={campo}
          />
        </div>
        <div>
          <label htmlFor="he-tol" className={rotulo}>
            Tolerância
          </label>
          <input
            id="he-tol"
            placeholder="15 minutos"
            value={cfg.horaExcedente.tolerancia}
            onChange={(e) => setCfg({ ...cfg, horaExcedente: { ...cfg.horaExcedente, tolerancia: e.target.value } })}
            className={campo}
          />
        </div>
      </fieldset>

      <fieldset className="grid gap-3 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-semibold text-slate-900">Dados da escola no contrato</legend>
        {CAMPOS_ESCOLA.map((f) => (
          <div key={f.k} className={f.k === "endereco" ? "sm:col-span-2" : ""}>
            <label htmlFor={`esc-${f.k}`} className={rotulo}>
              {f.label}
            </label>
            <input id={`esc-${f.k}`} value={cfg.escola[f.k]} onChange={(e) => setEscola(f.k, e.target.value)} className={campo} />
            {f.dica && <p className="mt-1 text-xs text-amber-800">{f.dica}</p>}
          </div>
        ))}
      </fieldset>

      {pendencias.length > 0 && (
        <div className="rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
          <p className="font-semibold">Sai em branco no contrato ({pendencias.length}):</p>
          <p className="mt-1">{pendencias.join(" · ")}</p>
        </div>
      )}
      {msg && (
        <p role={msg.tipo === "erro" ? "alert" : "status"} className={`text-sm ${msg.tipo === "erro" ? "text-red-700" : "font-medium text-emerald-800"}`}>
          {msg.texto}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={salvando} className={btnPrimario}>
          {salvando ? "Salvando…" : "Salvar configuração"}
        </button>
        <a href={`/api/admin/contratos/previa?ano=${ano}`} target="_blank" rel="noopener noreferrer" className={btnSecundario}>
          Ver prévia do contrato (PDF) ↗
        </a>
      </div>
      <p className="text-xs text-slate-500">A prévia mostra o contrato como a família recebe, com a configuração salva e um aluno de exemplo.</p>
    </form>
  );
}

interface Linha {
  marcado: boolean;
  /** "" = não informar: a família marca o período no contrato. */
  periodo: PeriodoChave | "";
  etapa: Etapa;
  /** Renovação: nova mensalidade digitada à mão (substitui o cálculo); null = calculada. */
  novoValor: number | null;
}

/** "6,5" / "6.5" / "-2" → número; vazio ou inválido → null. */
function percentual(v: string): number | null {
  const t = v.trim().replace("%", "").replace(",", ".");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

const mensalidadeAtual = (a: AlunoOpcao) => Number(a.mensalidadeValor ?? 0) || 0;

function OpcoesPeriodo() {
  return (
    <>
      <option value="">Período: família marca</option>
      <option value="INTEGRAL">Integral</option>
      <option value="SEMI_INTEGRAL">Semi-integral</option>
      <option value="PARCIAL">Parcial</option>
      <option value="ESCOLAR">Escolar</option>
    </>
  );
}

/** Mensalidade atual → nova, com campo para ajustar à mão. */
function LinhaRenovacao({
  aluno,
  base,
  valores,
  onNovoValor,
}: {
  aluno: AlunoOpcao;
  base: BaseReajuste;
  valores: { parcelaBruta?: number; parcelaLiquida?: number; manual: boolean } | null;
  onNovoValor: (n: number | null) => void;
}) {
  const atual = mensalidadeAtual(aluno);
  const novo = valores ? (base === "LIQUIDA" ? valores.parcelaLiquida : valores.parcelaBruta) : undefined;
  const [texto, setTexto] = useState("");
  if (aluno.bolsista) return <span className="text-xs font-medium text-slate-700">Bolsista: contrato sem parcelas (isento)</span>;
  if (!(atual > 0)) {
    return <span className="text-xs font-medium text-red-700">Sem mensalidade no cadastro: preencha em Alunos antes de enviar</span>;
  }
  return (
    <div className="flex w-full flex-wrap items-center gap-2 text-xs text-slate-600 sm:w-auto">
      <span>Hoje R$ {formatarDinheiro(atual)} →</span>
      <label className="sr-only" htmlFor={`novo-${aluno.id}`}>
        Nova mensalidade de {aluno.name}
      </label>
      <div className="flex items-center rounded-md border border-slate-300 bg-white focus-within:ring-2 focus-within:ring-indigo-500">
        <span className="pl-2 text-slate-500">R$</span>
        <input
          id={`novo-${aluno.id}`}
          inputMode="decimal"
          value={valores?.manual ? texto : novo ? formatarDinheiro(novo) : ""}
          onChange={(e) => {
            setTexto(e.target.value);
            const n = numero(e.target.value);
            onNovoValor(e.target.value.trim() && n > 0 ? n : null);
          }}
          className="min-h-11 w-28 rounded-md px-2 text-sm outline-none"
        />
      </div>
      {valores?.parcelaBruta && valores.parcelaLiquida !== undefined && valores.parcelaLiquida < valores.parcelaBruta && (
        <span>
          {base === "LIQUIDA" ? `cheia R$ ${formatarDinheiro(valores.parcelaBruta)}` : `até o venc. R$ ${formatarDinheiro(valores.parcelaLiquida)}`}
        </span>
      )}
      {valores?.manual && <span className="font-medium text-amber-800">ajustado à mão</span>}
    </div>
  );
}

function EnvioLote({ ano, jaTemModelo, onEnviado }: { ano: number; jaTemModelo: Set<string>; onEnviado: () => void }) {
  const [alunos, setAlunos] = useState<AlunoOpcao[]>([]);
  const [linhas, setLinhas] = useState<Record<string, Linha>>({});
  const [periodoPadrao, setPeriodoPadrao] = useState<PeriodoChave | "">("");
  // Renovação: valor de cada contrato = mensalidade atual corrigida pelo critério da direção.
  // Campanha 2027: o padrão é a renovação com a mensalidade corrigida (decisão da direção).
  const [comReajuste, setComReajuste] = useState(true);
  const [pctTexto, setPctTexto] = useState(REAJUSTE_RENOVACAO_2027.toLocaleString("pt-BR")); // correção definida pela direção para 2027
  const [arredondamento, setArredondamento] = useState<Arredondamento>("CENTAVOS");
  const [titulo, setTitulo] = useState(`Contrato de prestação de serviços educacionais ${ano}`);
  const [enviando, setEnviando] = useState(false);
  const [resultado, setResultado] = useState<{ criados: { nome: string }[]; ignorados: { nome: string; motivo: string }[] } | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    apiJson<{ students: AlunoOpcao[] }>("/api/admin/students")
      .then((d) => setAlunos(d.students))
      .catch(() => setAlunos([]));
  }, []);

  const linha = useCallback(
    (a: AlunoOpcao): Linha => linhas[a.id] ?? { marcado: false, periodo: periodoPadrao, etapa: etapaPelaTurma(a.class.name), novoValor: null },
    [linhas, periodoPadrao],
  );
  const atualizar = (a: AlunoOpcao, patch: Partial<Linha>) => setLinhas((l) => ({ ...l, [a.id]: { ...linha(a), ...patch } }));

  const porTurma = useMemo(() => {
    const grupos = new Map<string, AlunoOpcao[]>();
    for (const a of alunos) grupos.set(a.class.name, [...(grupos.get(a.class.name) ?? []), a]);
    return [...grupos.entries()].sort(([a], [b]) => a.localeCompare(b, "pt-BR"));
  }, [alunos]);

  const disponiveis = alunos.filter((a) => !jaTemModelo.has(a.id));
  const marcados = disponiveis.filter((a) => linha(a).marcado);

  const pct = percentual(pctTexto);
  const criterio: CriterioReajuste | null =
    // A escola não tem desconto de pontualidade: a parcela corrigida é a parcela do contrato.
    comReajuste && pct !== null && pct >= -50 && pct <= 100
      ? { percentual: pct, base: "BRUTA", descontoPct: 0, arredondamento }
      : null;
  const reajusteIncompleto = comReajuste && !criterio;

  /** Valores da renovação de um aluno: digitados à mão, ou a mensalidade atual corrigida. */
  function valoresRenovacao(a: AlunoOpcao) {
    if (!criterio) return null;
    const l = linha(a);
    if (l.novoValor !== null) return { ...valoresComReajuste(l.novoValor, { ...criterio, percentual: 0, arredondamento: "CENTAVOS" }), manual: true };
    return { ...valoresComReajuste(mensalidadeAtual(a), criterio), manual: false };
  }
  // Renovação exige a mensalidade no cadastro do aluno: sem ela o envio fica bloqueado.
  const semMensalidade = comReajuste ? marcados.filter((a) => !a.bolsista && !(mensalidadeAtual(a) > 0)) : [];

  function marcarTurma(lista: AlunoOpcao[], valor: boolean) {
    setLinhas((l) => {
      const novo = { ...l };
      for (const a of lista) if (!jaTemModelo.has(a.id)) novo[a.id] = { ...linha(a), marcado: valor };
      return novo;
    });
  }

  async function enviar() {
    if (marcados.length === 0 || semMensalidade.length > 0) return;
    const aviso = criterio
      ? `\n\nValor de cada contrato: mensalidade atual com correção de ${criterio.percentual.toLocaleString("pt-BR")}%.`
      : "";
    if (!confirm(`Enviar o contrato ${ano} para assinatura de ${marcados.length} aluno(s)? As famílias recebem aviso no app.${aviso}`)) return;
    setEnviando(true);
    setErro(null);
    setResultado(null);
    try {
      const r = await apiJson<{ criados: { nome: string }[]; ignorados: { nome: string; motivo: string }[] }>("/api/admin/contratos/lote", {
        method: "POST",
        body: JSON.stringify({
          anoLetivo: ano,
          titulo,
          itens: marcados.map((a) => {
            const v = valoresRenovacao(a);
            const manual = v?.manual && v.parcelaBruta ? { parcelaBruta: v.parcelaBruta, parcelaLiquida: v.parcelaLiquida } : {};
            return { studentId: a.id, periodo: linha(a).periodo || null, etapa: linha(a).etapa, ...manual };
          }),
          reajuste: criterio,
        }),
      });
      setResultado(r);
      setLinhas({});
      onEnviado();
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Erro ao enviar");
    } finally {
      setEnviando(false);
    }
  }

  if (ano !== 2027) return <p className="text-sm text-slate-600">O modelo guardado no app é o contrato 2027. Para outros anos, use o envio de PDF abaixo.</p>;

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-[1fr_14rem]">
        <div>
          <label htmlFor="lote-titulo" className={rotulo}>
            Título (aparece para a família)
          </label>
          <input id="lote-titulo" value={titulo} onChange={(e) => setTitulo(e.target.value)} maxLength={150} className={campo} />
        </div>
        <div>
          <label htmlFor="lote-periodo" className={rotulo}>
            Período (opcional)
          </label>
          <select id="lote-periodo" value={periodoPadrao} onChange={(e) => setPeriodoPadrao(e.target.value as PeriodoChave | "")} className={campo}>
            <OpcoesPeriodo />
          </select>
        </div>
      </div>

      <fieldset className="space-y-3 rounded-lg border border-slate-200 p-3">
        <legend className="px-1 text-sm font-semibold text-slate-900">Valor de cada contrato</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <label className="flex min-h-11 items-center gap-2">
            <input type="radio" name="modo-valor" checked={!comReajuste} onChange={() => setComReajuste(false)} className="h-5 w-5" />
            Tabela do período (ajustes do contrato)
          </label>
          <label className="flex min-h-11 items-center gap-2">
            <input type="radio" name="modo-valor" checked={comReajuste} onChange={() => setComReajuste(true)} className="h-5 w-5" />
            Renovação: mensalidade atual do aluno com correção
          </label>
        </div>
        {comReajuste && (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="reaj-pct" className={rotulo}>
                  Correção (%)
                </label>
                <input id="reaj-pct" inputMode="decimal" placeholder="ex.: 6,5" value={pctTexto} onChange={(e) => setPctTexto(e.target.value)} className={campo} />
              </div>
              <div>
                <label htmlFor="reaj-arred" className={rotulo}>
                  Arredondar
                </label>
                <select id="reaj-arred" value={arredondamento} onChange={(e) => setArredondamento(e.target.value as Arredondamento)} className={campo}>
                  <option value="CENTAVOS">nos centavos</option>
                  <option value="REAIS">para reais inteiros</option>
                </select>
              </div>
            </div>
            <p className="text-xs text-slate-600">
              A mensalidade atual vem do cadastro financeiro de cada aluno. O novo valor aparece ao lado de cada aluno marcado e pode ser
              ajustado à mão (bolsa, acordo). Sem desconto de pontualidade. Cada parcela é arredondada antes; o total do contrato é a parcela vezes o número
              de parcelas, então a soma sempre fecha. O percentual não aparece para a família: ela vê só o total e as parcelas. Lei 9.870/1999: a base é a última parcela do ano anterior; acréscimo acima dela
              precisa de planilha de custo, e a proposta com o valor deve ser divulgada ao menos 45 dias antes do fim do prazo de matrícula.
            </p>
            {reajusteIncompleto && (
              <p role="alert" className="text-sm text-amber-800">
                Informe a correção (entre -50% e 100%) para ver e enviar os valores.
              </p>
            )}
            {semMensalidade.length > 0 && (
              <div role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-900">
                <p className="font-semibold">
                  Envio bloqueado: {semMensalidade.length} aluno(s) marcado(s) sem mensalidade no cadastro.
                </p>
                <p className="mt-1">{semMensalidade.map((a) => a.name).join(", ")}</p>
                <p className="mt-1">
                  Preencha a mensalidade em{" "}
                  <a href="/dashboard/admin/alunos" className="font-semibold underline">
                    Alunos
                  </a>{" "}
                  ou marque como isento (bolsista), ou desmarque esses alunos, e volte para enviar.
                </p>
              </div>
            )}
          </>
        )}
      </fieldset>

      {alunos.length === 0 && <p className="text-sm text-slate-500">Carregando alunos…</p>}
      <div className="space-y-3">
        {porTurma.map(([turma, lista]) => {
          const livres = lista.filter((a) => !jaTemModelo.has(a.id));
          const todos = livres.length > 0 && livres.every((a) => linha(a).marcado);
          return (
            <div key={turma} className="rounded-lg border border-slate-200">
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-3 py-2">
                <span className="text-sm font-semibold text-slate-800">{turma}</span>
                {livres.length > 0 && (
                  <button type="button" onClick={() => marcarTurma(lista, !todos)} className="min-h-11 px-2 text-sm text-indigo-700 hover:underline">
                    {todos ? "Desmarcar turma" : "Marcar turma"}
                  </button>
                )}
              </div>
              <ul className="divide-y divide-slate-100">
                {lista.map((a) => {
                  const l = linha(a);
                  const enviado = jaTemModelo.has(a.id);
                  return (
                    <li key={a.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
                      <label className="flex min-h-11 flex-1 items-center gap-2">
                        <input
                          type="checkbox"
                          disabled={enviado}
                          checked={!enviado && l.marcado}
                          onChange={(e) => atualizar(a, { marcado: e.target.checked })}
                          className="h-5 w-5"
                        />
                        <span className={enviado ? "text-slate-400" : "text-slate-900"}>
                          {a.name}
                          {enviado && " — já enviado"}
                        </span>
                      </label>
                      {!enviado && l.marcado && (
                        <>
                          <label className="sr-only" htmlFor={`per-${a.id}`}>
                            Período de {a.name}
                          </label>
                          <select
                            id={`per-${a.id}`}
                            value={l.periodo}
                            onChange={(e) => atualizar(a, { periodo: e.target.value as PeriodoChave | "" })}
                            className="min-h-11 rounded-md border border-slate-300 bg-white px-2 text-sm"
                          >
                            <OpcoesPeriodo />
                          </select>
                          <label className="sr-only" htmlFor={`eta-${a.id}`}>
                            Etapa de {a.name}
                          </label>
                          <select
                            id={`eta-${a.id}`}
                            value={l.etapa}
                            onChange={(e) => atualizar(a, { etapa: e.target.value as Etapa })}
                            className="min-h-11 rounded-md border border-slate-300 bg-white px-2 text-sm"
                          >
                            <option value="EI">Ed. Infantil</option>
                            <option value="EF1">Fundamental I</option>
                          </select>
                          {criterio && (
                            <LinhaRenovacao
                              aluno={a}
                              base={criterio.base}
                              valores={valoresRenovacao(a)}
                              onNovoValor={(n) => atualizar(a, { novoValor: n })}
                            />
                          )}
                        </>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </div>

      {erro && (
        <p role="alert" className="text-sm text-red-700">
          {erro}
        </p>
      )}
      {resultado && (
        <div role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900">
          <p className="font-semibold">✓ {resultado.criados.length} contrato(s) enviado(s) para assinatura. As famílias foram avisadas no app.</p>
          {resultado.ignorados.length > 0 && (
            <p className="mt-1 text-amber-900">
              Não enviados: {resultado.ignorados.map((i) => `${i.nome} (${i.motivo})`).join("; ")}
            </p>
          )}
        </div>
      )}
      <button
        type="button"
        disabled={enviando || marcados.length === 0 || titulo.trim().length < 3 || reajusteIncompleto || semMensalidade.length > 0}
        onClick={enviar}
        className={btnPrimario}
      >
        {enviando ? "Gerando e enviando…" : `Enviar para assinatura (${marcados.length})`}
      </button>
    </div>
  );
}

/**
 * Contratos já enviados com dia diferente do configurado para o aluno (padrão dia 05): corrige os que a família
 * ainda não assinou (gera o PDF de novo e avisa a família). Os já assinados não mudam.
 */
function CorrigirVencimento({ onCorrigido }: { onCorrigido: () => void }) {
  const [rodando, setRodando] = useState(false);
  const [msg, setMsg] = useState<{ tipo: "ok" | "erro"; texto: string } | null>(null);
  const dia = diaDoMes(DIA_VENCIMENTO_MENSALIDADE);

  async function corrigir() {
    if (!window.confirm(`Atualizar para o dia de vencimento de cada aluno (padrão dia ${dia}) os contratos ainda não assinados? As famílias recebem um aviso para assinar a versão nova.`)) return;
    setRodando(true);
    setMsg(null);
    try {
      const r = await apiJson<{ corrigidos: { id: string; nome: string }[]; total: number }>("/api/admin/contratos/vencimento", { method: "POST" });
      setMsg({
        tipo: "ok",
        texto: r.total > 0 ? `${r.total} contrato(s) atualizado(s): ${r.corrigidos.map((c) => c.nome).join(", ")}.` : `Nenhum contrato pendente com outro dia de vencimento.`,
      });
      if (r.total > 0) onCorrigido();
    } catch (err) {
      setMsg({ tipo: "erro", texto: err instanceof Error ? err.message : "Erro ao atualizar os contratos" });
    } finally {
      setRodando(false);
    }
  }

  return (
    <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-slate-700">
      <p>
        O vencimento padrão é o <strong>dia {dia}</strong> (aluno novo pode ter outro dia no cadastro). Contratos enviados com dia diferente do aluno e ainda não assinados podem ser
        atualizados aqui; os já assinados não mudam.
      </p>
      <button type="button" onClick={corrigir} disabled={rodando} className={btnSecundario}>
        {rodando ? "Atualizando…" : `Atualizar contratos pendentes para o dia ${dia}`}
      </button>
      {msg && (
        <p role={msg.tipo === "erro" ? "alert" : "status"} className={msg.tipo === "erro" ? "text-red-700" : "font-medium text-emerald-800"}>
          {msg.texto}
        </p>
      )}
    </div>
  );
}

interface LinhaConferencia {
  id: string;
  aluno: string;
  turma: string;
  enviadoEm: string;
  assinado: boolean;
  dadosPreenchidos: boolean;
  situacao: "OK" | "SEM_VALOR" | "VALOR_DIFERENTE" | "AJUSTADO" | "SEM_MENSALIDADE";
  rotulo: string;
  valorContrato: number;
  valorEsperado: number | null;
  atualizavel: boolean;
  /** Direção deu baixa no aviso (contrato assinado): sai da contagem de pendências. */
  baixa: { em: string; por: string | null; motivo: string | null } | null;
}

const COR_SITUACAO: Record<LinhaConferencia["situacao"], string> = {
  OK: "text-emerald-800",
  AJUSTADO: "text-slate-700",
  SEM_VALOR: "text-red-700",
  VALOR_DIFERENTE: "text-red-700",
  SEM_MENSALIDADE: "text-amber-800",
};

const reais = (v: number | null) => (v === null ? "—" : v > 0 ? `R$ ${formatarDinheiro(v)}` : "em branco");

/**
 * Conferência dos contratos 2027 já enviados: mostra quais saíram sem o valor corrigido (em
 * branco ou com outro valor), se a família já assinou, e atualiza os ainda não assinados.
 */
function ConferenciaValores({ onAtualizado }: { onAtualizado: () => void }) {
  const [linhas, setLinhas] = useState<LinhaConferencia[] | null>(null);
  const [aberto, setAberto] = useState(false);
  const [rodando, setRodando] = useState(false);
  const [msg, setMsg] = useState<{ tipo: "ok" | "erro"; texto: string } | null>(null);

  const carregar = useCallback(() => {
    apiJson<{ linhas: LinhaConferencia[] }>("/api/admin/contratos/valores")
      .then((r) => setLinhas(r.linhas))
      .catch((e) => setMsg({ tipo: "erro", texto: e instanceof Error ? e.message : "Erro ao conferir os valores" }));
  }, []);

  useEffect(() => {
    if (aberto) carregar();
  }, [aberto, carregar]);

  const problemas = (linhas ?? []).filter((l) => l.situacao !== "OK" && l.situacao !== "AJUSTADO" && !l.baixa);
  const atualizaveis = (linhas ?? []).filter((l) => l.atualizavel);
  const assinadosComProblema = problemas.filter((l) => l.assinado && l.situacao !== "SEM_MENSALIDADE");

  function baixarCsv() {
    if (!linhas) return;
    const cab = ["Aluno", "Turma", "Enviado em", "Situação", "Parcela no contrato", "Parcela corrigida", "Família já assinou"];
    const corpo = linhas.map((l) => [
      l.aluno,
      l.turma,
      new Date(l.enviadoEm).toLocaleDateString("pt-BR"),
      l.baixa ? `${l.rotulo} (baixa dada pela direção)` : l.rotulo,
      reais(l.valorContrato),
      reais(l.valorEsperado),
      l.assinado ? "Sim" : "Não",
    ]);
    const csv = [cab, ...corpo].map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(";")).join("\r\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "conferencia-valores-contratos-2027.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  async function atualizar() {
    if (!window.confirm(`Atualizar ${atualizaveis.length} contrato(s) ainda não assinado(s) para o valor corrigido? Cada família recebe um aviso no app para assinar a versão nova.`)) return;
    setRodando(true);
    setMsg(null);
    try {
      const r = await apiJson<{ atualizados: { nome: string }[]; total: number }>("/api/admin/contratos/valores", { method: "POST" });
      setMsg({ tipo: "ok", texto: r.total > 0 ? `${r.total} contrato(s) atualizado(s): ${r.atualizados.map((a) => a.nome).join(", ")}.` : "Nenhum contrato precisou de atualização." });
      carregar();
      if (r.total > 0) onAtualizado();
    } catch (err) {
      setMsg({ tipo: "erro", texto: err instanceof Error ? err.message : "Erro ao atualizar os contratos" });
    } finally {
      setRodando(false);
    }
  }

  return (
    <div className="space-y-2 rounded-lg border border-slate-200 p-3 text-sm text-slate-700">
      <button type="button" onClick={() => setAberto((v) => !v)} aria-expanded={aberto} className={btnSecundario}>
        {aberto ? "Fechar conferência" : "Conferir valores dos contratos já enviados"}
      </button>
      {aberto && !linhas && !msg && <p className="text-slate-500">Conferindo…</p>}
      {aberto && linhas && (
        <>
          <p>
            {linhas.length} contrato(s) enviado(s). <strong>{problemas.length}</strong> sem o valor corrigido
            {problemas.length > 0 && <> ({atualizaveis.length} ainda não assinado(s), que podem ser atualizados aqui)</>}.
          </p>
          {assinadosComProblema.length > 0 && (
            <p className="rounded-md bg-amber-50 p-2 text-amber-900">
              {assinadosComProblema.length} contrato(s) já assinado(s) sem o valor corrigido não mudam por aqui: o que foi assinado vale como
              assinado. Para esses, a escola precisa combinar com a família (ex.: termo aditivo).
            </p>
          )}
          <div className="max-h-96 overflow-auto rounded-md border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-slate-50">
                <tr>
                  <th className="p-2">Aluno</th>
                  <th className="p-2">Enviado em</th>
                  <th className="p-2">No contrato</th>
                  <th className="p-2">Corrigido</th>
                  <th className="p-2">Situação</th>
                  <th className="p-2">Assinado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {linhas.map((l) => (
                  <tr key={l.id}>
                    <td className="p-2">
                      {l.aluno}
                      <span className="block text-slate-500">{l.turma}</span>
                    </td>
                    <td className="p-2">{new Date(l.enviadoEm).toLocaleDateString("pt-BR")}</td>
                    <td className="p-2">{reais(l.valorContrato)}</td>
                    <td className="p-2">{l.situacao === "OK" && l.valorEsperado === 0 ? "isento" : reais(l.valorEsperado)}</td>
                    <td className={`p-2 font-medium ${l.baixa ? "text-slate-600" : COR_SITUACAO[l.situacao]}`}>
                      {l.rotulo}
                      {l.baixa && <span className="block font-normal text-slate-500">baixa dada pela direção</span>}
                    </td>
                    <td className="p-2">{l.assinado ? "Sim" : "Não"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={baixarCsv} className={btnSecundario}>
              Baixar planilha (CSV)
            </button>
            {atualizaveis.length > 0 && (
              <button type="button" onClick={atualizar} disabled={rodando} className={btnPrimario}>
                {rodando ? "Atualizando…" : `Atualizar ${atualizaveis.length} contrato(s) não assinado(s) para o valor corrigido`}
              </button>
            )}
          </div>
        </>
      )}
      {msg && (
        <p role={msg.tipo === "erro" ? "alert" : "status"} className={msg.tipo === "erro" ? "text-red-700" : "font-medium text-emerald-800"}>
          {msg.texto}
        </p>
      )}
    </div>
  );
}

/**
 * Contrato guardado no app: a escola envia pronto para assinar (nome e turma do aluno já no
 * PDF). A família assina pelo gov.br ou à mão; se quiser, preenche os dados no app antes.
 */
export function ContratoModeloPainel({ ano, jaTemModelo, onEnviado }: { ano: number; jaTemModelo: Set<string>; onEnviado: () => void }) {
  const [aba, setAba] = useState<"enviar" | "config">("enviar");

  return (
    <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
      <div>
        <h2 className="font-semibold text-slate-900">Contrato {ano} guardado no app</h2>
        <p className="text-sm text-slate-600">
          Marque os alunos e envie. O contrato vai com o nome e a turma de cada aluno, pronto para assinar pelo gov.br (grátis) ou à mão.
          Preencher os dados no app é opcional para a família.
        </p>
      </div>
      {ano === 2027 && (
        <div role="tablist" aria-label="Contrato do app" className="flex flex-wrap gap-2">
          {(
            [
              ["enviar", "Enviar para assinatura"],
              ["config", "Ajustes do contrato (opcional)"],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={aba === k}
              onClick={() => setAba(k)}
              className={`${btn} ${aba === k ? "bg-indigo-600 text-white" : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"}`}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {aba === "config" && ano === 2027 ? (
        <Configuracao ano={ano} />
      ) : (
        <>
          {ano === 2027 && <CorrigirVencimento onCorrigido={onEnviado} />}
          {ano === 2027 && <ConferenciaValores onAtualizado={onEnviado} />}
          <EnvioLote key={ano} ano={ano} jaTemModelo={jaTemModelo} onEnviado={onEnviado} />
        </>
      )}
    </section>
  );
}
