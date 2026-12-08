import { describe, expect, it } from "vitest";
import {
  FORMATO_ARQUIVO_HISTORICO_AVULSO,
  backupHistoricoParaArquivo,
  lerBackupHistorico,
  nomeDoBackupHistorico,
} from "@/lib/historico-avulso-arquivo";
import { MODELO_HISTORICO_PADRAO, historicoAvulsoInicial, type HistoricoAvulso } from "@/lib/historico-escolar";

/** Histórico avulso de exemplo (dados fictícios, aluno sem cadastro). */
function exemplo(): HistoricoAvulso {
  const base = historicoAvulsoInicial(MODELO_HISTORICO_PADRAO, new Date("2026-12-08T12:00:00-03:00"));
  return {
    ...base,
    aluno: {
      nome: "Maria Teste Avulsa",
      codigoInep: "123456789012",
      naturalidade: "Niterói/RJ",
      nacionalidade: "Brasileira",
      nascimento: "10/03/2015",
      filiacao: "Mãe Fictícia e Pai Fictício",
    },
    observacoes: "Transferência fictícia.",
  };
}

describe("backup do histórico avulso (arquivo, como no boletim avulso)", () => {
  it("salva e abre de volta sem perder nada, com aluno e data do backup", () => {
    const h = exemplo();
    const agora = new Date("2026-12-08T15:30:00-03:00");
    const lido = lerBackupHistorico(backupHistoricoParaArquivo(MODELO_HISTORICO_PADRAO, h, agora));
    expect(lido.ok).toBe(true);
    if (!lido.ok) return;
    expect(lido.backup.historico).toEqual(h);
    expect(lido.backup.modelo).toEqual(MODELO_HISTORICO_PADRAO);
    expect(lido.backup.salvoEm).toBe(agora.toISOString());
    expect(nomeDoBackupHistorico(h, agora)).toBe("historico-avulso-maria-teste-avulsa-2026-12-08.json");
  });

  it("backup salvo antes de preencher o nome também reabre", () => {
    const emBranco = historicoAvulsoInicial(MODELO_HISTORICO_PADRAO, new Date("2026-12-08T12:00:00-03:00"));
    const lido = lerBackupHistorico(backupHistoricoParaArquivo(MODELO_HISTORICO_PADRAO, emBranco));
    expect(lido.ok).toBe(true);
  });

  it("recusa arquivo de outro formato, versão mais nova e conteúdo alterado", () => {
    expect(lerBackupHistorico("não é json").ok).toBe(false);
    expect(lerBackupHistorico(JSON.stringify({ formato: "classlink-boletim-avulso", versao: 1 })).ok).toBe(false);
    const futuro = JSON.parse(backupHistoricoParaArquivo(MODELO_HISTORICO_PADRAO, exemplo()));
    futuro.versao = 99;
    const lidoFuturo = lerBackupHistorico(JSON.stringify(futuro));
    expect(lidoFuturo.ok).toBe(false);
    if (!lidoFuturo.ok) expect(lidoFuturo.erro).toContain("versão mais nova");
    const alterado = JSON.parse(backupHistoricoParaArquivo(MODELO_HISTORICO_PADRAO, exemplo()));
    alterado.historico.series = ["1º ano"];
    expect(lerBackupHistorico(JSON.stringify(alterado)).ok).toBe(false);
    expect(FORMATO_ARQUIVO_HISTORICO_AVULSO).toBe("classlink-historico-avulso");
  });
});
