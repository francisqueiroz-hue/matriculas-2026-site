import Link from "next/link";
import { LogoEspacoKids, LogoInstitutoFokus } from "@/components/Logos";
import { VERSAO_TERMOS, VIGENCIA_TERMOS_TEXTO } from "@/lib/termos";

export const metadata = { title: "Termos de Uso — ClassLink" };

/**
 * Termos de Uso (versão 1, vigente a partir de 04/01/2027), aprovados por Francis em 18/12/2026.
 * Ao mudar o texto, troque a versão em lib/termos.ts para pedir nova ciência no app.
 */

function Clausula({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <p>
      <strong>{titulo}</strong> {children}
    </p>
  );
}

export default function TermosPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <div className="mb-8 flex items-center gap-4">
        <LogoEspacoKids className="h-14" />
        <span className="h-10 w-px bg-slate-200" />
        <LogoInstitutoFokus className="h-14" />
      </div>

      <h1 className="mb-2 text-2xl font-bold">Termos de Uso</h1>
      <p className="mb-8 text-sm text-slate-500">
        ClassLink — Espaço Kids e Instituto Fokus · Versão 1, vigente a partir de {VIGENCIA_TERMOS_TEXTO} ({VERSAO_TERMOS})
      </p>

      <div className="space-y-4 text-sm leading-relaxed text-slate-700">
        <Clausula titulo="1. O que é.">
          O ClassLink é o aplicativo da escola para comunicação com as famílias e gestão escolar. O uso é gratuito para as
          famílias e faz parte da prestação de serviços educacionais contratada. Responde pelo app a escola da etapa do
          aluno: Espaço Kids Creche Escola Ltda (CNPJ 31.901.560/0001-40), na Educação Infantil, e Instituto de Educação
          Sil Faria Ltda (Instituto Fokus, CNPJ 29.946.447/0001-30), no Ensino Fundamental I.
        </Clausula>
        <Clausula titulo="2. Quem pode usar.">
          Só a equipe da escola e os responsáveis por alunos matriculados, com conta criada pela escola. Crianças não usam
          o aplicativo.
        </Clausula>
        <Clausula titulo="3. Conta e senha.">
          A senha é pessoal. Quem recebe senha provisória deve trocá-la no primeiro acesso. Em caso de suspeita de uso
          indevido, avise a secretaria; a escola pode encerrar sessões e bloquear o acesso.
        </Clausula>
        <Clausula titulo="4. Uso correto.">
          É proibido: compartilhar o acesso com terceiros; copiar, divulgar ou repostar fotos, vídeos, relatórios ou dados
          de outras crianças e famílias; enviar conteúdo ofensivo, discriminatório ou ilegal; tentar acessar áreas ou
          dados de outros usuários.
        </Clausula>
        <Clausula titulo="5. Conteúdo da escola.">
          Fotos, vídeos e textos do Mural e dos comunicados são para uso pessoal da família. Imagens de alunos só são
          publicadas com autorização do responsável, que pode ser revogada a qualquer momento. As famílias veem as
          mensagens e o Mural do ano letivo atual. Pedidos de remoção de conteúdo vão para a direção pelo contato da
          Política de Privacidade.
        </Clausula>
        <Clausula titulo="6. Comunicações.">
          Ao usar o app, o responsável recebe avisos da escola pelo app e, quando cadastrado, por WhatsApp e e-mail,
          incluindo lembretes de pendências (boletos, contratos, documentos). Avisos de marketing só com autorização
          separada.
        </Clausula>
        <Clausula titulo="7. Cobranças.">
          Valores, vencimentos, multa e juros seguem o contrato de prestação de serviços educacionais. O app mostra os
          boletos e os encargos de atraso antes do pagamento. Desistência e arrependimento seguem o contrato e o Código de
          Defesa do Consumidor.
        </Clausula>
        <Clausula titulo="8. Disponibilidade.">
          A escola se esforça para manter o app no ar, mas ele pode ficar indisponível por manutenção ou falha de
          fornecedores. Informações urgentes também são dadas pela secretaria.
        </Clausula>
        <Clausula titulo="9. Privacidade.">
          O tratamento de dados segue a{" "}
          <Link className="text-indigo-700 underline" href="/privacidade">
            Política de Privacidade
          </Link>
          , que faz parte destes Termos.
        </Clausula>
        <Clausula titulo="10. Fim do acesso.">
          O acesso termina quando o aluno deixa a escola, quando o responsável exclui a conta ou em caso de uso indevido.
        </Clausula>
        <Clausula titulo="11. Mudanças e foro.">
          Mudanças relevantes serão avisadas no app. Fica eleito o foro de Niterói/RJ, sem prejuízo do foro do domicílio
          do consumidor.
        </Clausula>
        <p className="pt-2 text-slate-500">
          A partir de {VIGENCIA_TERMOS_TEXTO}, o app pede a cada pessoa que confirme “Li e concordo com os Termos de Uso e
          a Política de Privacidade” e guarda a versão, a data e a hora. Essa ciência não substitui os consentimentos
          específicos de saúde e de imagem.
        </p>
      </div>
    </div>
  );
}
