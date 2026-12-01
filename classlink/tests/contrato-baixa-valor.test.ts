import { describe, expect, it } from "vitest";
import { PREFIXO_BAIXA, avisoDeValorAberto, baixaDosEventos, conferirValor, podeDarBaixa } from "@/lib/contrato-modelo/conferencia";

describe("baixa do aviso de valor do contrato 2027", () => {
  const semValor = conferirValor({ parcelaBruta: 0 }, { mensalidade: 2074, bolsista: false });

  it("só permite baixa de contrato assinado com divergência", () => {
    expect(semValor.situacao).toBe("SEM_VALOR");
    expect(podeDarBaixa(semValor.situacao, true)).toBe(true);
    expect(podeDarBaixa(semValor.situacao, false)).toBe(false);
    expect(podeDarBaixa("OK", true)).toBe(false);
    expect(podeDarBaixa("AJUSTADO", true)).toBe(false);
  });

  it("lê a última baixa dos eventos com quem, quando e motivo", () => {
    const eventos = [
      { tipo: "CONFERIDO", detalhe: null, createdAt: new Date("2026-10-14T11:51:09Z"), usuario: null },
      { tipo: "PENDENCIA_VALOR_BAIXADA", detalhe: `${PREFIXO_BAIXA}Autorizado pelo Francis`, createdAt: new Date("2026-12-01T18:00:00Z"), usuario: { name: "Direção" } },
    ];
    expect(baixaDosEventos(eventos)).toEqual({ em: "2026-12-01T18:00:00.000Z", por: "Direção", motivo: "Autorizado pelo Francis" });
    expect(baixaDosEventos(eventos.slice(0, 1))).toBeNull();
  });

  it("aviso some com a baixa e continua sem ela", () => {
    expect(avisoDeValorAberto({ situacao: "SEM_VALOR", baixa: null })).toBe(true);
    expect(avisoDeValorAberto({ situacao: "SEM_VALOR", baixa: { em: "x", por: null, motivo: null } })).toBe(false);
    expect(avisoDeValorAberto({ situacao: "OK" })).toBe(false);
    expect(avisoDeValorAberto(null)).toBe(false);
  });
});
