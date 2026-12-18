"use client";

import { useEffect, useRef, useState } from "react";
import { uploadPresigned } from "@vercel/blob/client";
import { apiJson } from "@/lib/api-client";
import { useCurrentUser } from "@/components/UserContext";
import {
  CONTRATO_LIMITE_ENVIO_SERVIDOR,
  CONTRATO_MAX_BYTES,
  ContratoErro,
  LINK_ASSINADOR_GOVBR,
  METODO_LABEL,
  STATUS_CONTRATO_LABEL,
  formatarDataHora,
  megabytes,
  mensagemArquivoGrande,
  nomeArquivoPdfSeguro,
  podeEnviarAssinado,
  validarPdf,
  type ContratoMetodo,
  type ContratoStatus,
} from "@/lib/contratos";
import { MODELO_CONTRATO_2027, type ValoresContrato as Valores } from "@/lib/contrato-modelo/tipos";
import { ValoresContrato } from "@/components/ValoresContrato";
import { AcoesPdf } from "@/components/AcoesPdf";
import { FormularioDados } from "./FormularioDados";

interface ArquivoResumo {
  id: string;
  tipo: "MODELO" | "ASSINADO";
  nomeArquivo: string;
  createdAt: string;
}

interface ContratoFamilia {
  id: string;
  titulo: string;
  anoLetivo: number;
  status: ContratoStatus;
  metodoAssinatura: ContratoMetodo | null;
  assinadoEnviadoEm: string | null;
  motivoDevolucao: string | null;
  /** A escola anexou o contrato assinado fora do app (ex.: em papel na secretaria). */
  confirmadoPelaEscola?: boolean;
  /** Assinado em papel; a escola ainda vai anexar a cópia digital. */
  pdfAssinadoPendente?: boolean;
  modelo: string | null;
  dadosPreenchidos: boolean;
  valores: Valores | null;
  createdAt: string;
  student: { id: string; name: string; class: { name: string } };
  arquivos: ArquivoResumo[];
}

const STATUS_COR: Record<ContratoStatus, string> = {
  AGUARDANDO_ASSINATURA: "bg-amber-100 text-amber-900",
  DEVOLVIDO: "bg-red-100 text-red-900",
  EM_CONFERENCIA: "bg-sky-100 text-sky-900",
  AGUARDANDO_ORIGINAL: "bg-indigo-100 text-indigo-900",
  COMPLETO: "bg-emerald-100 text-emerald-900",
  CANCELADO: "bg-slate-200 text-slate-700",
};

const botaoPrimario =
  "inline-flex min-h-11 items-center justify-center rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:opacity-60";
const botaoSecundario =
  "inline-flex min-h-11 items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600";

function urlArquivo(contratoId: string, arquivoId: string) {
  return `/api/contratos/${contratoId}/arquivos/${arquivoId}`;
}

function FormularioEnvio({ contrato, onEnviado }: { contrato: ContratoFamilia; onEnviado: () => void }) {
  const [metodo, setMetodo] = useState<ContratoMetodo | "">("");
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [declaracao, setDeclaracao] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [progresso, setProgresso] = useState<number | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const user = useCurrentUser();
  const primeiroNome = contrato.student.name.split(" ")[0];

  async function escolherArquivo(file: File | null) {
    setErro(null);
    setArquivo(null);
    if (!file) return;
    if (file.size > CONTRATO_MAX_BYTES) {
      setErro(mensagemArquivoGrande());
      if (inputRef.current) inputRef.current.value = "";
      return;
    }
    try {
      // Confere só o começo do arquivo: é onde fica a marca "%PDF-".
      validarPdf(new Uint8Array(await file.slice(0, 1024).arrayBuffer()));
      setArquivo(file);
    } catch (e) {
      setErro(e instanceof ContratoErro ? e.message : "Não foi possível ler o arquivo.");
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    if (!metodo || !arquivo || !declaracao) return;
    setEnviando(true);
    setErro(null);
    try {
      if (arquivo.size > CONTRATO_LIMITE_ENVIO_SERVIDOR) {
        // A Vercel recusa corpos acima de ~4,5 MB nas funções: o PDF vai direto ao armazenamento
        // privado, com link de envio autorizado pelo servidor, e depois o servidor confere.
        const caminho = `classlink/${user.schoolId}/contratos/${contrato.id}/${crypto.randomUUID()}.pdf`;
        setProgresso(0);
        await uploadPresigned(caminho, arquivo, {
          access: "private",
          handleUploadUrl: `/api/contratos/${contrato.id}/assinado/envio`,
          contentType: "application/pdf",
          multipart: arquivo.size > 10 * 1024 * 1024,
          onUploadProgress: (p) => setProgresso(Math.round(p.percentage)),
        });
        await apiJson(`/api/contratos/${contrato.id}/assinado`, {
          method: "POST",
          body: JSON.stringify({ metodo, declaracao: "true", path: caminho, nomeArquivo: arquivo.name }),
        });
      } else {
        const form = new FormData();
        form.append("metodo", metodo);
        form.append("declaracao", "true");
        form.append("file", arquivo, arquivo.name);
        await apiJson(`/api/contratos/${contrato.id}/assinado`, { method: "POST", body: form });
      }
      onEnviado();
    } catch (err) {
      setErro(err instanceof Error && err.message ? err.message : "Não foi possível enviar. Verifique a internet e tente de novo.");
    } finally {
      setEnviando(false);
      setProgresso(null);
    }
  }

  return (
    <form onSubmit={enviar} className="space-y-3">
      <fieldset>
        <legend className="mb-2 text-sm font-medium text-slate-800">Como você assinou?</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {(["GOVBR", "MANUSCRITA"] as const).map((m) => (
            <label
              key={m}
              className={`flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border p-3 text-sm ${
                metodo === m ? "border-indigo-500 bg-indigo-50" : "border-slate-300 bg-white"
              }`}
            >
              <input
                type="radio"
                name={`metodo-${contrato.id}`}
                value={m}
                checked={metodo === m}
                onChange={() => setMetodo(m)}
                className="mt-0.5 h-4 w-4"
              />
              <span>
                <span className="block font-semibold text-slate-900">{m === "GOVBR" ? "Pelo gov.br" : "À mão"}</span>
                <span className="text-slate-600">
                  {m === "GOVBR" ? "Assinatura digital gratuita (recomendado)" : "Impresso, assinado e digitalizado em PDF"}
                </span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      {metodo === "MANUSCRITA" && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          Assinou à mão? Depois de enviar aqui, entregue também a <strong>via original em papel</strong> na secretaria. O
          contrato só fica completo quando a escola receber o original.
        </p>
      )}

      <div>
        <label htmlFor={`arquivo-${contrato.id}`} className="mb-1 block text-sm font-medium text-slate-800">
          PDF do contrato assinado <span className="font-normal text-slate-500">(até {megabytes(CONTRATO_MAX_BYTES)})</span>
        </label>
        <input
          ref={inputRef}
          id={`arquivo-${contrato.id}`}
          type="file"
          accept="application/pdf,.pdf"
          onChange={(e) => escolherArquivo(e.target.files?.[0] ?? null)}
          className="block w-full text-sm text-slate-700 file:mr-3 file:min-h-11 file:rounded-lg file:border-0 file:bg-slate-100 file:px-4 file:text-sm file:font-semibold file:text-slate-800 hover:file:bg-slate-200"
        />
      </div>

      <label className="flex min-h-11 cursor-pointer items-start gap-3 text-sm text-slate-800">
        <input
          type="checkbox"
          checked={declaracao}
          onChange={(e) => setDeclaracao(e.target.checked)}
          className="mt-0.5 h-5 w-5 shrink-0"
        />
        <span>
          Declaro que sou responsável por {primeiroNome} e que este arquivo é o contrato assinado por mim.
        </span>
      </label>

      {erro && (
        <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">
          {erro}
        </p>
      )}

      <button type="submit" disabled={!metodo || !arquivo || !declaracao || enviando} className={`${botaoPrimario} w-full sm:w-auto`}>
        {enviando ? (progresso !== null && progresso < 100 ? `Enviando… ${progresso}%` : "Enviando…") : "Enviar contrato assinado"}
      </button>
    </form>
  );
}

function ContratoCard({ contrato, onAtualizar }: { contrato: ContratoFamilia; onAtualizar: () => void }) {
  const [enviadoAgora, setEnviadoAgora] = useState(false);
  const [geradoAgora, setGeradoAgora] = useState(false);
  const [corrigindo, setCorrigindo] = useState(false);
  const doApp = contrato.modelo === MODELO_CONTRATO_2027;
  const modelo = contrato.arquivos.find((a) => a.tipo === "MODELO");
  // Assinado em papel com a cópia digital ainda por anexar: um envio antigo (devolvido) não é o assinado.
  const ultimoEnvio = contrato.pdfAssinadoPendente ? undefined : contrato.arquivos.find((a) => a.tipo === "ASSINADO");
  const aguardandoFamilia = podeEnviarAssinado(contrato.status);

  return (
    <li className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-slate-900">{contrato.titulo}</h2>
          <p className="text-sm text-slate-600">
            {contrato.student.name} · {contrato.student.class.name}
          </p>
        </div>
        <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${STATUS_COR[contrato.status]}`}>
          {STATUS_CONTRATO_LABEL[contrato.status]}
        </span>
      </div>

      {contrato.valores && !corrigindo && (
        <div className="mb-3">
          <ValoresContrato valores={contrato.valores} ano={contrato.anoLetivo} />
        </div>
      )}

      {enviadoAgora && (
        <p role="status" className="mb-3 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900">
          ✓ Contrato enviado com sucesso!
        </p>
      )}

      {geradoAgora && !corrigindo && aguardandoFamilia && (
        <p role="status" className="mb-3 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900">
          ✓ Contrato gerado com os seus dados. Agora é só baixar o novo arquivo, assinar e enviar.
        </p>
      )}

      {corrigindo && aguardandoFamilia && (
        <div className="space-y-3">
          <p className="text-sm text-slate-700">
            {contrato.dadosPreenchidos
              ? "Corrija o que for preciso. O app gera o contrato de novo com os dados corrigidos."
              : "Opcional: preencha aqui e o app gera o contrato já preenchido, pronto para assinar. Se preferir, cancele e preencha à mão."}
          </p>
          <FormularioDados
            contratoId={contrato.id}
            onCancelar={() => setCorrigindo(false)}
            onGerado={() => {
              setCorrigindo(false);
              setGeradoAgora(true);
              onAtualizar();
            }}
          />
        </div>
      )}

      {contrato.status === "DEVOLVIDO" && contrato.motivoDevolucao && !corrigindo && (
        <div className="mb-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900">
          <p className="font-semibold">A secretaria pediu um ajuste:</p>
          <p className="mt-1">{contrato.motivoDevolucao}</p>
          <p className="mt-1">
            {doApp ? "Se for um dado seu, corrija pelo botão “Preencher meus dados”; depois assine e envie novamente abaixo." : "Corrija e envie o contrato assinado novamente abaixo."}
          </p>
        </div>
      )}

      {aguardandoFamilia && modelo && !corrigindo && (
        <ol className="space-y-4">
          <li>
            <h3 className="text-sm font-semibold text-slate-900">1. Baixe o contrato</h3>
            <p className="mb-2 text-sm text-slate-600">
              Leia com atenção. Se tiver dúvida, fale com a secretaria em Mensagens.
              {doApp &&
                (contrato.dadosPreenchidos
                  ? " O contrato já está com os dados que você preencheu no app."
                  : " Os seus dados podem ser preenchidos à mão no próprio contrato ou, se preferir, aqui no app (opcional).")}
            </p>
            <AcoesPdf
              url={urlArquivo(contrato.id, modelo.id)}
              nome={nomeArquivoPdfSeguro(modelo.nomeArquivo)}
              carregarAntes
              rotuloBaixar="Baixar contrato (PDF)"
              rotuloAbrir="Ler no navegador"
              rotuloCompartilhar="Salvar ou enviar o PDF"
              tituloCompartilhar={contrato.titulo}
              classePrimario={botaoPrimario}
              classeSecundario={botaoSecundario}
            >
              {doApp && (
                <button type="button" onClick={() => setCorrigindo(true)} className={botaoSecundario}>
                  {contrato.dadosPreenchidos ? "Corrigir meus dados" : "Preencher meus dados no app (opcional)"}
                </button>
              )}
            </AcoesPdf>
            <p className="mt-2 text-xs text-slate-500">
              No celular, “Salvar ou enviar o PDF” guarda o arquivo em Arquivos/Downloads ou manda para o seu WhatsApp ou e-mail —
              é esse arquivo que você envia no Assinador gov.br.
            </p>
          </li>
          <li>
            <h3 className="text-sm font-semibold text-slate-900">2. Assine</h3>
            <div className="mt-1 space-y-2 text-sm text-slate-700">
              <div className="rounded-lg bg-slate-50 p-3">
                <p className="font-semibold text-slate-900">Pelo gov.br — grátis, sem imprimir (recomendado)</p>
                <p className="mt-1">
                  Abra o Assinador gov.br, entre com sua conta gov.br (nível prata ou ouro — a mesma do app do banco ou do
                  Meu INSS), envie o PDF, posicione a assinatura e baixe o arquivo assinado.
                </p>
                <a
                  href={LINK_ASSINADOR_GOVBR}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`${botaoSecundario} mt-2`}
                >
                  Abrir o Assinador gov.br ↗
                </a>
              </div>
              <div className="rounded-lg bg-slate-50 p-3">
                <p className="font-semibold text-slate-900">À mão</p>
                <p className="mt-1">
                  Imprima, assine e digitalize em PDF pelo celular (Google Drive → Digitalizar, ou app Notas no iPhone). Depois,
                  entregue a via original na secretaria.
                </p>
              </div>
            </div>
          </li>
          <li>
            <h3 className="mb-2 text-sm font-semibold text-slate-900">3. Envie o PDF assinado</h3>
            <FormularioEnvio
              contrato={contrato}
              onEnviado={() => {
                setEnviadoAgora(true);
                onAtualizar();
              }}
            />
          </li>
        </ol>
      )}

      {contrato.status === "EM_CONFERENCIA" && (
        <p className="text-sm text-slate-700">
          Recebemos o seu contrato{contrato.assinadoEnviadoEm && ` em ${formatarDataHora(contrato.assinadoEnviadoEm)}`}
          {contrato.metodoAssinatura && ` (${METODO_LABEL[contrato.metodoAssinatura].toLowerCase()})`}. A secretaria vai conferir e
          você recebe o aviso por aqui.
        </p>
      )}

      {contrato.status === "AGUARDANDO_ORIGINAL" && (
        <p className="rounded-lg bg-indigo-50 p-3 text-sm text-indigo-900">
          Contrato conferido ✓ Falta só entregar a <strong>via original assinada, em papel,</strong> na secretaria.
        </p>
      )}

      {contrato.status === "COMPLETO" && (
        <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900">
          Contrato completo ✓{" "}
          {contrato.pdfAssinadoPendente
            ? "A escola registrou o contrato assinado em papel; a via original fica arquivada na secretaria. Obrigado!"
            : `${contrato.confirmadoPelaEscola ? "A escola registrou o contrato assinado. " : ""}Obrigado! Guarde uma cópia do arquivo assinado.`}
        </p>
      )}

      {!aguardandoFamilia && (modelo || ultimoEnvio) && (
        <div className="mt-3 space-y-2">
          {ultimoEnvio && (
            <AcoesPdf
              url={urlArquivo(contrato.id, ultimoEnvio.id)}
              nome={nomeArquivoPdfSeguro(ultimoEnvio.nomeArquivo)}
              rotuloBaixar={contrato.confirmadoPelaEscola ? "Baixar o contrato assinado" : "Baixar o contrato que enviei"}
              rotuloAbrir={null}
              rotuloCompartilhar="Salvar ou enviar o assinado"
              tituloCompartilhar={contrato.titulo}
              classePrimario={botaoSecundario}
              classeSecundario={botaoSecundario}
            />
          )}
          {modelo && (
            <AcoesPdf
              url={urlArquivo(contrato.id, modelo.id)}
              nome={nomeArquivoPdfSeguro(modelo.nomeArquivo)}
              rotuloBaixar="Baixar contrato original"
              rotuloAbrir="Ver contrato original"
              rotuloCompartilhar="Salvar ou enviar o original"
              tituloCompartilhar={contrato.titulo}
              classePrimario={botaoSecundario}
              classeSecundario={botaoSecundario}
            />
          )}
        </div>
      )}
    </li>
  );
}

export default function ContratosPage() {
  const [contratos, setContratos] = useState<ContratoFamilia[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  function carregar() {
    apiJson<{ contratos: ContratoFamilia[] }>("/api/contratos")
      .then((data) => {
        setContratos(data.contratos);
        setErro(null);
      })
      .catch((err) => setErro(err instanceof Error ? err.message : "Erro ao carregar os contratos"));
  }

  useEffect(carregar, []);

  return (
    <div className="max-w-2xl space-y-4">
      <div>
        <h1 className="text-xl font-bold">Contratos</h1>
        <p className="text-sm text-slate-600">
          Assine o contrato de matrícula sem sair de casa — de graça, pelo gov.br — e envie por aqui.
        </p>
      </div>

      {erro && (
        <p role="alert" className="text-sm text-red-600">
          {erro}
        </p>
      )}
      {contratos === null && !erro && <p className="text-sm text-slate-500">Carregando…</p>}
      {contratos?.length === 0 && (
        <p className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-600">
          Nenhum contrato para assinar no momento. Quando a escola enviar o contrato de matrícula, ele aparece aqui e você
          recebe um aviso.
        </p>
      )}

      <ul className="space-y-4">
        {contratos?.map((c) => (
          <ContratoCard key={c.id} contrato={c} onAtualizar={carregar} />
        ))}
      </ul>
    </div>
  );
}
