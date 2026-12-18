import Link from "next/link";
import { LogoEspacoKids, LogoInstitutoFokus } from "@/components/Logos";
import { VERSAO_TERMOS, VIGENCIA_TERMOS_TEXTO } from "@/lib/termos";

export const metadata = { title: "Política de Privacidade — ClassLink" };

/**
 * Política de Privacidade (versão 2, vigente a partir de 04/01/2027). A versão 1 foi publicada
 * em 10/08/2026 e revista em 24/09 e 08/10/2026. Texto aprovado por Francis em 18/12/2026.
 * Ao mudar o texto, troque a versão em lib/termos.ts para pedir nova ciência no app.
 */

const DADOS: { titular: string; dados: string; finalidade: string; base: string }[] = [
  { titular: "Responsável", dados: "Nome, telefone, e-mail, senha (guardada cifrada) e vínculo com o aluno", finalidade: "Acesso ao app e comunicação escolar", base: "Execução do contrato (art. 7º, V)" },
  { titular: "Responsável financeiro", dados: "CPF e endereço", finalidade: "Contrato e emissão de boletos", base: "Execução do contrato (art. 7º, V)" },
  { titular: "Aluno", dados: "Nome, data de nascimento, turma, turno e código INEP", finalidade: "Vida escolar e documentos oficiais", base: "Execução do contrato e obrigação legal (art. 7º, II e V; art. 14)" },
  { titular: "Aluno", dados: "Frequência, notas, boletim, histórico escolar, relatório de desenvolvimento e rotina diária", finalidade: "Acompanhamento pedagógico e documentos escolares", base: "Execução do contrato e obrigação legal (art. 7º, II e V; art. 14)" },
  { titular: "Aluno", dados: "Alergias, medicamentos, condições de saúde, restrições alimentares e orientações de emergência", finalidade: "Cuidado e segurança da criança na escola", base: "Consentimento específico do responsável (art. 11, I; art. 14, §1º)" },
  { titular: "Aluno", dados: "Laudo, quando a família decide entregar", finalidade: "Atendimento adequado; acesso só da direção", base: "Consentimento específico do responsável (art. 11, I)" },
  { titular: "Aluno", dados: "Imagem e voz em fotos e vídeos de atividades", finalidade: "Mural e comunicação da escola", base: "Consentimento específico do responsável (art. 14, §1º), revogável a qualquer momento" },
  { titular: "Pessoas autorizadas a buscar", dados: "Nome e dados de identificação informados pela família", finalidade: "Segurança na saída da criança", base: "Legítimo interesse e proteção da criança (art. 7º, IX)" },
  { titular: "Interessados em matrícula", dados: "Nome e telefone do responsável, nome e série do aluno, observações", finalidade: "Atender o pedido de matrícula ou rematrícula", base: "Consentimento marcado no formulário (art. 7º, I)" },
  { titular: "Todos os usuários", dados: "Mensagens, anexos, leitura de comunicados e respostas a enquetes", finalidade: "Comunicação escolar", base: "Execução do contrato (art. 7º, V)" },
  { titular: "Todos os usuários", dados: "Data e hora de acesso, endereço IP e aparelho registrado para notificações", finalidade: "Segurança da conta e envio de avisos", base: "Obrigação legal e legítimo interesse (art. 7º, II e IX)" },
  { titular: "Contrato", dados: "PDF enviado e assinado, quem enviou, data, hora, IP e impressão digital do arquivo (hash SHA-256)", finalidade: "Prova da assinatura", base: "Execução do contrato e exercício de direitos (art. 7º, V e VI)" },
];

const OPERADORES: { empresa: string; finalidade: string; onde: string }[] = [
  { empresa: "Vercel", finalidade: "Hospedagem do app e armazenamento de arquivos", onde: "App em São Paulo; empresa dos EUA" },
  { empresa: "Neon", finalidade: "Banco de dados", onde: "São Paulo; empresa dos EUA" },
  { empresa: "Google (Firebase)", finalidade: "Notificações no celular e no computador", onde: "EUA" },
  { empresa: "Meta (WhatsApp Business)", finalidade: "Mensagens pelo WhatsApp, só para quem recebe aquele envio", onde: "EUA" },
  { empresa: "Mailgun", finalidade: "Envio de e-mails", onde: "EUA/União Europeia" },
  { empresa: "Banco Inter", finalidade: "Emissão e baixa de boletos", onde: "Brasil" },
  { empresa: "GitHub", finalidade: "Cópia de segurança diária, cifrada", onde: "EUA" },
];

function Secao({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="mb-2 font-semibold">{titulo}</h2>
      {children}
    </section>
  );
}

export default function PrivacidadePage() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <div className="mb-8 flex items-center gap-4">
        <LogoEspacoKids className="h-14" />
        <span className="h-10 w-px bg-slate-200" />
        <LogoInstitutoFokus className="h-14" />
      </div>

      <h1 className="mb-2 text-2xl font-bold">Política de Privacidade</h1>
      <p className="mb-8 text-sm text-slate-500">
        ClassLink — Espaço Kids e Instituto Fokus · Versão 2, vigente a partir de {VIGENCIA_TERMOS_TEXTO} ({VERSAO_TERMOS})
      </p>

      <div className="space-y-6 text-sm leading-relaxed text-slate-700">
        <p>
          O ClassLink é o aplicativo de comunicação e gestão entre a escola e as famílias dos alunos. Esta política
          explica quais dados tratamos, para quê, com quem compartilhamos e como exercer seus direitos, conforme a Lei
          Geral de Proteção de Dados (LGPD, Lei nº 13.709/2018) e o Estatuto da Criança e do Adolescente.
        </p>

        <Secao titulo="1. Quem é responsável pelos dados">
          <p>A controladora dos dados depende da etapa do aluno:</p>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li>
              <strong>Educação Infantil:</strong> Espaço Kids Creche Escola Ltda, CNPJ 31.901.560/0001-40.
            </li>
            <li>
              <strong>Ensino Fundamental I:</strong> Instituto de Educação Sil Faria Ltda (Instituto Fokus), CNPJ
              29.946.447/0001-30.
            </li>
          </ul>
          <p className="mt-2">
            Endereço: Rua Professor Carlos Nelson Ferreira dos Santos, 658, Camboinhas, Niterói/RJ, CEP 24358-705.
          </p>
          <p className="mt-2">
            <strong>Contato de privacidade:</strong> a direção da escola, pelo e-mail{" "}
            <a className="text-indigo-700 underline" href="mailto:secretaria@institutofokus.com.br?subject=Privacidade">
              secretaria@institutofokus.com.br
            </a>{" "}
            (assunto &quot;Privacidade&quot;) ou pela secretaria, (21) 96469-9441.
          </p>
        </Secao>

        <Secao titulo="2. Quem usa o aplicativo">
          <p>
            O ClassLink é usado pela equipe da escola e pelos responsáveis dos alunos matriculados. As contas são criadas
            pela escola. Crianças não têm conta nem acesso ao aplicativo.
          </p>
        </Secao>

        <Secao titulo="3. Dados que tratamos">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-slate-300">
                  <th className="py-2 pr-3 font-semibold">Titular</th>
                  <th className="py-2 pr-3 font-semibold">Dados</th>
                  <th className="py-2 pr-3 font-semibold">Para quê</th>
                  <th className="py-2 font-semibold">Base legal (LGPD)</th>
                </tr>
              </thead>
              <tbody>
                {DADOS.map((d) => (
                  <tr key={d.dados} className="border-b border-slate-200 align-top">
                    <td className="py-2 pr-3">{d.titular}</td>
                    <td className="py-2 pr-3">{d.dados}</td>
                    <td className="py-2 pr-3">{d.finalidade}</td>
                    <td className="py-2">{d.base}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2">
            Dados de saúde, laudo e imagem só existem no app com consentimento registrado, com data e versão do termo. O
            consentimento pode ser revogado pela família, e a revogação também fica registrada.
          </p>
        </Secao>

        <Secao titulo="4. Como os dados são usados">
          <p>
            Os dados são usados só para a vida escolar: mural, comunicados, mensagens, agenda, calendário, cardápio,
            frequência, notas, boletins, relatórios, rotina, contratos e boletos. A escola envia avisos e lembretes
            automáticos (por exemplo, de boleto ou de contrato pendente) pelo app, por WhatsApp ou por e-mail.
          </p>
          <p className="mt-2">
            A escola não vende dados de alunos nem de famílias, não os usa para publicidade de terceiros, não os cede
            para treinar inteligência artificial e não usa inteligência artificial para corrigir provas.
          </p>
        </Secao>

        <Secao titulo="5. Com quem compartilhamos (operadores)">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-slate-300">
                  <th className="py-2 pr-3 font-semibold">Empresa</th>
                  <th className="py-2 pr-3 font-semibold">Para quê</th>
                  <th className="py-2 font-semibold">Onde</th>
                </tr>
              </thead>
              <tbody>
                {OPERADORES.map((o) => (
                  <tr key={o.empresa} className="border-b border-slate-200 align-top">
                    <td className="py-2 pr-3">{o.empresa}</td>
                    <td className="py-2 pr-3">{o.finalidade}</td>
                    <td className="py-2">{o.onde}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2">
            Algumas dessas empresas tratam dados fora do Brasil. A transferência se apoia nas cláusulas contratuais
            desses fornecedores (LGPD, art. 33). Também podemos compartilhar dados com autoridades quando a lei exigir.
          </p>
        </Secao>

        <Secao titulo="6. Por quanto tempo guardamos">
          <ul className="list-disc space-y-1 pl-5">
            <li>Dados escolares e documentos oficiais (histórico, frequência, notas): pelo prazo exigido pelas normas educacionais.</li>
            <li>Contratos e dados financeiros: pelo prazo do contrato e pelos prazos legais de cobrança e fiscais.</li>
            <li>Dados de saúde, laudo e imagem: enquanto o consentimento estiver ativo e o aluno estiver matriculado.</li>
            <li>Pedidos de matrícula não concluídos: até 12 meses.</li>
            <li>
              Mensagens: a família vê apenas a conversa do ano letivo em curso e enquanto ela não estiver arquivada. A
              direção pode arquivar uma conversa manualmente durante o ano letivo, por exemplo quando o vínculo com a
              escola se encerra ou a matrícula não será renovada; ao arquivar, a família perde o acesso àquela conversa
              no aplicativo, mas a escola continua podendo consultar o histórico arquivado quando necessário. Ao fim de
              cada ano letivo, as conversas daquele ano são arquivadas automaticamente para as famílias. No ano letivo
              seguinte, uma nova conversa é iniciada, sem reabrir a conversa arquivada do ano anterior para a família. A
              escola guarda as mensagens arquivadas por até 12 meses após o fim do ano letivo e depois as elimina.
            </li>
            <li>
              Mural, comunicados, enquetes, agenda e cardápio: a família vê apenas o conteúdo do ano letivo em curso
              (e, no fim do ano, o conteúdo já preparado para o ano seguinte, quando a matrícula foi renovada). Ao fim de
              cada ano letivo, esse conteúdo é arquivado para as famílias e o ano seguinte começa limpo, sem reabrir o
              ano anterior; quem não renova a matrícula também perde o acesso ao conteúdo do ano encerrado. A escola
              continua podendo consultar o histórico arquivado quando necessário e o guarda por até 12 meses após o fim
              do ano letivo, depois o elimina, salvo prazo maior exigido por norma educacional ou legal.
            </li>
            <li>
              Relatórios, rotina, frequência, notas, ficha de saúde, contratos e boletos de ano encerrado também ficam
              só com a escola; a família acessa os do ano em curso e os documentos do ano seguinte necessários à
              rematrícula.
            </li>
            <li>Registros de acesso: pelo menos 6 meses (Marco Civil da Internet, art. 15); sessões vencidas são apagadas automaticamente.</li>
          </ul>
        </Secao>

        <Secao titulo="7. Seus direitos">
          <p>
            Você pode pedir confirmação, acesso, correção, cópia, anonimização, eliminação, informação sobre
            compartilhamento e revogação do consentimento (LGPD, art. 18). Faça o pedido à direção pelo contato do item 1.
            A declaração completa é entregue em até 15 dias (art. 19, II).
          </p>
          <p className="mt-2">
            A conta pode ser excluída pelo próprio app (Conta → Excluir minha conta). Os dados de identificação são
            anonimizados e o acesso é encerrado. Documentos escolares e contratuais do aluno ficam guardados pelos prazos
            do item 6.
          </p>
        </Secao>

        <Secao titulo="8. Segurança">
          <p>
            Senhas são guardadas cifradas; o acesso de cada pessoa é limitado ao seu perfil; arquivos privados só abrem
            por link temporário; a conexão é sempre cifrada; há cópia de segurança diária cifrada. Em caso de incidente
            de segurança que possa trazer risco ou dano relevante, a escola comunica a ANPD e as famílias afetadas.
          </p>
        </Secao>

        <Secao titulo="9. Alterações">
          <p>
            Esta política pode mudar. A versão e a data ficam no topo da página, e mudanças relevantes são avisadas no
            app. Veja também os <Link className="text-indigo-700 underline" href="/termos">Termos de Uso</Link>.
          </p>
        </Secao>
      </div>
    </div>
  );
}
