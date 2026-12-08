/**
 * Nome da turma para exibição onde o ano letivo já é a referência da tela
 * (Francis, 08/12/2026): na lista de Turmas, o seletor de ano basta — não se
 * repete "(2027)" ao lado de cada turma. Algumas turmas foram cadastradas com
 * o ano no fim do nome ("1º Ano A (2027)"); aqui ele sai só da apresentação,
 * sem renomear o registro nem afetar buscas, planilha ou PDF.
 *
 * Só remove o ano entre parênteses no fim quando ele é o ano da turma; um ano
 * diferente no nome continua visível, pois pode distinguir a turma.
 */
export function nomeTurmaSemAno(nome: string, ano: number): string {
  const semAno = nome.replace(new RegExp(`\\s*\\(${ano}\\)\\s*$`), "").trim();
  return semAno || nome;
}
