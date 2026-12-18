/**
 * Versão vigente da Política de Privacidade e dos Termos de Uso (Francis, 18/12/2026).
 *
 * A partir da vigência, quem entra no app e ainda não registrou ciência desta versão vê o
 * aviso "Li e concordo"; o servidor grava a versão, a data/hora e o IP (prova de ciência,
 * LGPD art. 8º, §2º). A ciência não substitui os consentimentos específicos de saúde e
 * imagem (ConsentimentoLgpd).
 *
 * Para publicar uma versão nova: troque VERSAO_TERMOS e VIGENCIA_TERMOS e atualize as
 * páginas /privacidade e /termos; todos voltam a ver o aviso a partir da nova vigência.
 */
export const VERSAO_TERMOS = "2027-01-04";

/** 04/01/2027 00:00 em Brasília (UTC-3). */
export const VIGENCIA_TERMOS = new Date("2027-01-04T03:00:00.000Z");

/** Data de vigência como a página mostra. */
export const VIGENCIA_TERMOS_TEXTO = "04/01/2027";

export function precisaAceitarTermos(versaoAceita: string | null | undefined, agora = new Date()): boolean {
  if (agora.getTime() < VIGENCIA_TERMOS.getTime()) return false;
  return versaoAceita !== VERSAO_TERMOS;
}
