import { PDFDocument, type PDFFont, type PDFImage, type PDFPage, StandardFonts, rgb } from "pdf-lib";
import { LOGO_ESPACO_KIDS_PNG } from "@/lib/boletim-logos";
import type { PaginaTurma, PlanilhaAlunos } from "@/lib/planilha-alunos";

/**
 * Planilha de Alunos em PDF (A4 em pé), no desenho do modelo da escola: logotipo no
 * topo de cada página, página de datas de corte e uma página por turma com a tabela
 * "Alunos(as): | Horário: | Data de nascimento:" e a legenda INTEGRAL / SEMI-INTEGRAL /
 * PARCIAL / ESCOLAR no rodapé. A coluna Horário traz o turno do cadastro do aluno
 * (em branco sem turno). Sem datas de corte (PDF de uma turma só), a página de corte
 * não é desenhada. Turma com muitos alunos continua na página seguinte,
 * repetindo logotipo, nome da turma e cabeçalho da tabela.
 */

const A4: [number, number] = [595.28, 841.89];
const MARGEM = 42;
const LARGURA = A4[0] - 2 * MARGEM;
const LIMITE_INFERIOR = 64; // espaço da legenda no rodapé

const PRETO = rgb(0, 0, 0);
const CINZA = rgb(0.35, 0.37, 0.4);
const BORDA = rgb(0.55, 0.57, 0.6);
const FUNDO_CABECALHO = rgb(0.93, 0.94, 0.96);

const H_LINHA = 21;
const LEGENDA = "INTEGRAL  ·  SEMI-INTEGRAL  ·  PARCIAL  ·  ESCOLAR";

type Fontes = { normal: PDFFont; negrito: PDFFont };

/** Troca o que as fontes padrão (WinAnsi) não desenham (ex.: emoji) por "?". */
function limpar(texto: string, fonte: PDFFont): string {
  let saida = "";
  for (const ch of texto.normalize("NFC")) {
    try {
      fonte.encodeText(ch);
      saida += ch;
    } catch {
      saida += "?";
    }
  }
  return saida;
}

function caber(texto: string, fonte: PDFFont, tamanho: number, largura: number): string {
  if (fonte.widthOfTextAtSize(texto, tamanho) <= largura) return texto;
  let t = texto;
  while (t.length > 1 && fonte.widthOfTextAtSize(`${t}…`, tamanho) > largura) t = t.slice(0, -1);
  return `${t}…`;
}

class Desenho {
  private page!: PDFPage;
  private y = 0;

  constructor(
    private pdf: PDFDocument,
    private fontes: Fontes,
    private logo: PDFImage,
  ) {}

  private texto(texto: string, x: number, y: number, tamanho: number, fonte = this.fontes.normal, cor = PRETO) {
    this.page.drawText(limpar(texto, fonte), { x, y, size: tamanho, font: fonte, color: cor });
  }

  private centro(texto: string, y: number, tamanho: number, fonte = this.fontes.normal, cor = PRETO) {
    const t = limpar(texto, fonte);
    const largura = fonte.widthOfTextAtSize(t, tamanho);
    this.page.drawText(t, { x: (A4[0] - largura) / 2, y, size: tamanho, font: fonte, color: cor });
  }

  /** Página nova com o logotipo no topo; devolve o y logo abaixo dele. */
  private novaPagina(): number {
    this.page = this.pdf.addPage(A4);
    const logo = this.logo.scaleToFit(150, 64);
    const topo = A4[1] - MARGEM;
    this.page.drawImage(this.logo, {
      x: (A4[0] - logo.width) / 2,
      y: topo - logo.height,
      width: logo.width,
      height: logo.height,
    });
    this.y = topo - logo.height - 26;
    return this.y;
  }

  private linhaTabela(colunas: { texto: string; largura: number; negrito?: boolean; centro?: boolean }[], cabecalho = false) {
    const yTopo = this.y;
    if (cabecalho) {
      this.page.drawRectangle({ x: MARGEM, y: yTopo - H_LINHA, width: LARGURA, height: H_LINHA, color: FUNDO_CABECALHO });
    }
    let x = MARGEM;
    for (const coluna of colunas) {
      this.page.drawRectangle({
        x,
        y: yTopo - H_LINHA,
        width: coluna.largura,
        height: H_LINHA,
        borderColor: BORDA,
        borderWidth: 0.6,
      });
      const fonte = coluna.negrito || cabecalho ? this.fontes.negrito : this.fontes.normal;
      const texto = caber(limpar(coluna.texto, fonte), fonte, 10.5, coluna.largura - 12);
      const tx = coluna.centro ? x + (coluna.largura - fonte.widthOfTextAtSize(texto, 10.5)) / 2 : x + 6;
      this.page.drawText(texto, { x: tx, y: yTopo - H_LINHA + 7, size: 10.5, font: fonte, color: PRETO });
      x += coluna.largura;
    }
    this.y = yTopo - H_LINHA;
  }

  paginaDatasDeCorte(planilha: PlanilhaAlunos) {
    this.novaPagina();
    this.centro(planilha.titulo, this.y, 17, this.fontes.negrito);
    this.y -= 30;
    this.centro("Datas de corte", this.y, 13, this.fontes.negrito);
    this.y -= 26;

    const colTurma = LARGURA * 0.45;
    const colFaixa = LARGURA - colTurma;
    this.linhaTabela(
      [
        { texto: "Turma", largura: colTurma },
        { texto: "Faixa de nascimento", largura: colFaixa, centro: true },
      ],
      true,
    );
    if (planilha.datasDeCorte.length === 0) {
      this.linhaTabela([{ texto: "Nenhuma turma com faixa de corte neste ano.", largura: LARGURA }]);
    }
    for (const linha of planilha.datasDeCorte) {
      this.linhaTabela([
        { texto: linha.rotulo, largura: colTurma },
        { texto: linha.faixa, largura: colFaixa, centro: true },
      ]);
    }
  }

  paginaTurma(pagina: PaginaTurma) {
    const colAlunos = LARGURA * 0.55;
    const colHorario = LARGURA * 0.2;
    const colNascimento = LARGURA - colAlunos - colHorario;

    const cabecalho = (continuacao: boolean) => {
      this.novaPagina();
      this.centro(LEGENDA, MARGEM, 9.5, this.fontes.negrito, CINZA);
      this.centro(
        continuacao ? `${pagina.turma} (${pagina.ano}) — continuação` : `${pagina.turma} (${pagina.ano})`,
        this.y,
        15,
        this.fontes.negrito,
      );
      this.y -= 26;
      this.linhaTabela(
        [
          { texto: "Alunos(as):", largura: colAlunos },
          { texto: "Horário:", largura: colHorario, centro: true },
          { texto: "Data de nascimento:", largura: colNascimento, centro: true },
        ],
        true,
      );
    };

    cabecalho(false);
    if (pagina.alunos.length === 0) {
      this.linhaTabela([{ texto: "Nenhum aluno matriculado nesta turma.", largura: LARGURA }]);
    }
    for (const aluno of pagina.alunos) {
      if (this.y - H_LINHA < LIMITE_INFERIOR) cabecalho(true);
      this.linhaTabela([
        { texto: `${aluno.numero}. ${aluno.nome}`, largura: colAlunos },
        { texto: aluno.horario, largura: colHorario, centro: true },
        { texto: aluno.nascimento, largura: colNascimento, centro: true },
      ]);
    }
  }
}

export async function gerarPlanilhaAlunosPdf(planilha: PlanilhaAlunos): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(planilha.titulo);
  pdf.setCreator("ClassLink");
  const fontes = {
    normal: await pdf.embedFont(StandardFonts.Helvetica),
    negrito: await pdf.embedFont(StandardFonts.HelveticaBold),
  };
  const logo = await pdf.embedPng(LOGO_ESPACO_KIDS_PNG);
  const desenho = new Desenho(pdf, fontes, logo);
  if (planilha.datasDeCorte.length > 0) desenho.paginaDatasDeCorte(planilha);
  for (const pagina of planilha.paginas) desenho.paginaTurma(pagina);
  return pdf.save();
}
