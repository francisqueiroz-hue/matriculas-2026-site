import { PDFDocument, type PDFFont, type PDFImage, type PDFPage, StandardFonts, rgb } from "pdf-lib";
import { LOGO_ESPACO_KIDS_PNG } from "@/lib/boletim-logos";
import {
  CAMPOS_EXPERIENCIA,
  ROTULO_SEMESTRE,
  tituloRelatorio,
  type ConteudoRelatorio,
  type Semestre,
} from "@/lib/relatorio-infantil";

/**
 * Relatório individual da Educação Infantil em PDF (A4 em pé), no desenho do modelo da escola
 * (relatório da Valentina): círculos coloridos nos cantos, logo do Espaço Kids clarinha ao fundo,
 * moldura, quadro de identificação com marcadores, o mesmo título repetido acima do texto,
 * campos de experiência com o título em negrito, texto justificado, e o endereço da escola no
 * rodapé de cada página. Textos longos continuam na página seguinte.
 */

const A4: [number, number] = [595.28, 841.89];
const MARGEM_X = 48;
const TOPO = 60;
const RODAPE = 70;
const LARGURA = A4[0] - 2 * MARGEM_X;
const PAD = 8;
const TAM = 11;
const ENTRELINHA = 14.2;

const PRETO = rgb(0, 0, 0);
const BORDA = rgb(0.2, 0.2, 0.2);
const ROXO_RODAPE = rgb(0.29, 0.18, 0.47);

export const RODAPE_RELATORIO = [
  "Rua Professor Carlos Nelson Ferreira dos Santos, nº 658 – Camboinhas – Niterói – RJ",
  "Tel: (21) 3492-2852 – (21) 96469-9441 – e-mail: secretaria@institutofokus.com.br",
];

export interface DadosRelatorioPdf {
  nomeAluno: string;
  ano: number;
  semestre: Semestre;
  conteudo: ConteudoRelatorio;
}

type Fontes = { normal: PDFFont; negrito: PDFFont };

/** Troca o que as fontes padrão (WinAnsi) não desenham (ex.: emoji) por "?". */
function limpar(texto: string, fonte: PDFFont): string {
  let saida = "";
  for (const ch of texto.normalize("NFC").replace(/[‘’]/g, "'").replace(/[“”]/g, '"')) {
    if (ch === "\n") {
      saida += ch;
      continue;
    }
    try {
      fonte.encodeText(ch);
      saida += ch;
    } catch {
      saida += "?";
    }
  }
  return saida;
}

/** Quebra um parágrafo em linhas (palavras grandes demais são cortadas). */
function linhasDe(paragrafo: string, fonte: PDFFont, tamanho: number, largura: number): string[] {
  const linhas: string[] = [];
  let atual = "";
  for (const palavra of paragrafo.split(/\s+/).filter(Boolean)) {
    const tentativa = atual ? `${atual} ${palavra}` : palavra;
    if (fonte.widthOfTextAtSize(tentativa, tamanho) <= largura) {
      atual = tentativa;
      continue;
    }
    if (atual) linhas.push(atual);
    let p = palavra;
    while (fonte.widthOfTextAtSize(p, tamanho) > largura && p.length > 1) {
      let corte = p.length - 1;
      while (corte > 1 && fonte.widthOfTextAtSize(p.slice(0, corte), tamanho) > largura) corte--;
      linhas.push(p.slice(0, corte));
      p = p.slice(corte);
    }
    atual = p;
  }
  if (atual) linhas.push(atual);
  return linhas;
}

class Desenho {
  page!: PDFPage;
  y = 0;
  /** Topo da moldura na página atual (a moldura é fechada ao trocar de página e no fim). */
  private topoMoldura = 0;
  paginas = 0;

  constructor(
    private pdf: PDFDocument,
    private f: Fontes,
    private logo: PDFImage,
  ) {}

  private decorar() {
    const [W, H] = A4;
    const p = this.page;
    // Círculos dos cantos, como no modelo (verde em cima, lilás e amarelo embaixo).
    p.drawEllipse({ x: 20, y: H - 18, xScale: 62, yScale: 52, color: rgb(0.8, 0.93, 0.7), opacity: 0.85 });
    p.drawEllipse({ x: W - 18, y: H - 14, xScale: 64, yScale: 56, color: rgb(0.62, 0.86, 0.45), opacity: 0.85 });
    p.drawEllipse({ x: 22, y: 24, xScale: 52, yScale: 46, color: rgb(0.8, 0.72, 0.94), opacity: 0.85 });
    p.drawEllipse({ x: W - 22, y: 22, xScale: 60, yScale: 50, color: rgb(0.95, 0.93, 0.5), opacity: 0.85 });
    // Logo ao fundo, bem clara.
    const d = this.logo.scaleToFit(LARGURA - 20, 420);
    p.drawImage(this.logo, { x: (W - d.width) / 2, y: (H - d.height) / 2 + 10, width: d.width, height: d.height, opacity: 0.13 });
    // Rodapé com o endereço da escola.
    RODAPE_RELATORIO.forEach((linha, i) => {
      const s = limpar(linha, this.f.negrito);
      const w = this.f.negrito.widthOfTextAtSize(s, 7.5);
      p.drawText(s, { x: (W - w) / 2, y: 44 - i * 10, size: 7.5, font: this.f.negrito, color: ROXO_RODAPE });
    });
  }

  novaPagina() {
    if (this.paginas > 0) this.fecharMoldura();
    this.page = this.pdf.addPage(A4);
    this.paginas++;
    this.decorar();
    this.topoMoldura = A4[1] - TOPO;
    this.y = this.topoMoldura;
  }

  fecharMoldura() {
    const base = Math.min(this.y, this.topoMoldura) - 6;
    this.page.drawRectangle({
      x: MARGEM_X,
      y: base,
      width: LARGURA,
      height: this.topoMoldura - base,
      borderColor: BORDA,
      borderWidth: 0.8,
    });
  }

  /** Garante espaço para `altura`; se não houver, continua na próxima página. */
  garantir(altura: number) {
    if (this.y - altura < RODAPE) this.novaPagina();
  }

  linhaHorizontal() {
    this.page.drawLine({
      start: { x: MARGEM_X, y: this.y },
      end: { x: MARGEM_X + LARGURA, y: this.y },
      thickness: 0.8,
      color: BORDA,
    });
  }

  marcador(x: number, yBase: number, tamanho: number) {
    this.page.drawCircle({ x: x + 2.2, y: yBase + tamanho * 0.32, size: 1.9, color: PRETO });
  }

  centro(t: string, tamanho: number, fonte: PDFFont, comMarcador = false) {
    const s = limpar(t, fonte);
    const w = fonte.widthOfTextAtSize(s, tamanho);
    const x = MARGEM_X + (LARGURA - w) / 2 + (comMarcador ? 6 : 0);
    this.y -= tamanho + 4;
    if (comMarcador) this.marcador(x - 14, this.y, tamanho);
    this.page.drawText(s, { x, y: this.y, size: tamanho, font: fonte, color: PRETO });
    this.y -= 4;
  }

  /** Linha do quadro de identificação: "• RÓTULO: valor", com valor opcional em negrito. */
  itemCabecalho(partes: { t: string; negrito?: boolean }[], tamanho = 10.5, direita?: string) {
    const x0 = MARGEM_X + PAD + 12;
    const largura = (LARGURA - PAD * 2 - 12) * (direita ? 0.5 : 1);
    // Junta tudo para quebrar como um parágrafo, mantendo o negrito por trecho simples.
    const textoTodo = partes.map((p) => p.t).join("");
    const negrito = partes.some((p) => p.negrito) && partes.length === 2 ? partes[0].t.length : null;
    const linhas = linhasDe(limpar(textoTodo, this.f.normal), this.f.normal, tamanho, largura);
    this.y -= tamanho + 2.5;
    this.marcador(MARGEM_X + PAD, this.y, tamanho);
    linhas.forEach((linha, i) => {
      if (i > 0) this.y -= tamanho + 2.5;
      if (i === 0 && negrito !== null) {
        const rotulo = linha.slice(0, negrito);
        const resto = linha.slice(negrito);
        this.page.drawText(rotulo, { x: x0, y: this.y, size: tamanho, font: this.f.normal, color: PRETO });
        const w = this.f.normal.widthOfTextAtSize(rotulo, tamanho);
        this.page.drawText(resto, { x: x0 + w, y: this.y, size: tamanho, font: this.f.negrito, color: PRETO });
      } else {
        this.page.drawText(linha, { x: x0, y: this.y, size: tamanho, font: this.f.normal, color: PRETO });
      }
    });
    if (direita) {
      const d = linhasDe(limpar(direita, this.f.normal), this.f.normal, tamanho, largura - 6)[0] ?? "";
      this.page.drawText(d, { x: x0 + largura + 6, y: this.y + (linhas.length - 1) * (tamanho + 2.5), size: tamanho, font: this.f.normal, color: PRETO });
    }
    this.y -= 3;
  }

  tituloSecao(t: string) {
    const x0 = MARGEM_X + PAD + 26;
    const largura = LARGURA - PAD * 2 - 26;
    const linhas = linhasDe(limpar(t, this.f.negrito), this.f.negrito, TAM, largura);
    this.garantir(linhas.length * ENTRELINHA + 3 * ENTRELINHA);
    this.y -= 6;
    linhas.forEach((linha, i) => {
      this.y -= ENTRELINHA;
      if (i === 0) this.marcador(MARGEM_X + PAD + 14, this.y, TAM);
      this.page.drawText(linha, { x: x0, y: this.y, size: TAM, font: this.f.negrito, color: PRETO });
    });
    this.y -= 2;
  }

  /** Parágrafos justificados (a última linha de cada parágrafo fica alinhada à esquerda). */
  paragrafos(texto: string, justificar = true) {
    const x0 = MARGEM_X + PAD;
    const largura = LARGURA - PAD * 2;
    const fonte = this.f.normal;
    for (const paragrafo of limpar(texto, fonte).split(/\n+/).filter((p) => p.trim())) {
      const linhas = linhasDe(paragrafo, fonte, TAM, largura);
      linhas.forEach((linha, i) => {
        this.garantir(ENTRELINHA + 2);
        this.y -= ENTRELINHA;
        const palavras = linha.split(" ");
        const ultima = i === linhas.length - 1;
        if (!justificar || ultima || palavras.length < 2) {
          this.page.drawText(linha, { x: x0, y: this.y, size: TAM, font: fonte, color: PRETO });
          return;
        }
        const ocupado = palavras.reduce((s, p) => s + fonte.widthOfTextAtSize(p, TAM), 0);
        const espaco = (largura - ocupado) / (palavras.length - 1);
        let x = x0;
        for (const p of palavras) {
          this.page.drawText(p, { x, y: this.y, size: TAM, font: fonte, color: PRETO });
          x += fonte.widthOfTextAtSize(p, TAM) + espaco;
        }
      });
      this.y -= 4;
    }
  }
}

export async function gerarRelatorioPdf(d: DadosRelatorioPdf): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const titulo = tituloRelatorio(d.conteudo);
  pdf.setTitle(`${titulo} – ${d.nomeAluno} – ${ROTULO_SEMESTRE[d.semestre]} de ${d.ano}`);
  pdf.setCreator("ClassLink");
  pdf.setProducer("ClassLink");
  const f: Fontes = {
    normal: await pdf.embedFont(StandardFonts.Helvetica),
    negrito: await pdf.embedFont(StandardFonts.HelveticaBold),
  };
  const logo = await pdf.embedPng(Buffer.from(LOGO_ESPACO_KIDS_PNG, "base64"));
  const c = d.conteudo;
  const dz = new Desenho(pdf, f, logo);
  dz.novaPagina();

  // Quadro de identificação.
  dz.centro(titulo, 14, f.normal, true);
  dz.linhaHorizontal();
  dz.itemCabecalho([{ t: `ESCOLA: ${c.escola}` }]);
  dz.linhaHorizontal();
  dz.itemCabecalho([{ t: "NOME: " }, { t: d.nomeAluno, negrito: true }]);
  dz.linhaHorizontal();
  dz.itemCabecalho([{ t: `PROFESSOR(A): ${c.professora}` }]);
  dz.linhaHorizontal();
  dz.itemCabecalho([{ t: `SÉRIE: ${c.serie}` }], 10.5, c.turno ? `TURNO: ${c.turno}` : undefined);
  dz.linhaHorizontal();
  dz.itemCabecalho([{ t: `Período avaliativo: ${ROTULO_SEMESTRE[d.semestre].toUpperCase()} DE ${d.ano}` }]);
  if (c.eixos) dz.itemCabecalho([{ t: `Eixos estruturantes avaliados: ${c.eixos}` }]);
  dz.y -= 2;
  dz.linhaHorizontal();

  // Corpo.
  dz.centro(titulo, 11, f.negrito);
  if (c.eixos) {
    dz.tituloSecao("Eixos Estruturantes Avaliados:");
    dz.paragrafos(c.eixos);
  }
  if (c.introducao) dz.paragrafos(c.introducao);
  for (const { chave, titulo: nomeCampo } of CAMPOS_EXPERIENCIA) {
    const t = c.campos[chave];
    if (!t) continue;
    dz.tituloSecao(`Campo de Experiência: ${nomeCampo}`);
    dz.paragrafos(t);
  }
  if (c.consideracoes) {
    dz.tituloSecao("Considerações Finais");
    dz.paragrafos(c.consideracoes);
  }
  if (c.assinatura) {
    dz.y -= 4;
    dz.paragrafos(c.assinatura.split("\n").join("\n"), false);
  }
  dz.fecharMoldura();
  return pdf.save();
}
