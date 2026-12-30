/**
 * Nome do atendimento: "Mesa" no restaurante, "Comanda" na padaria ou na balada...
 * O FAST deixa cada loja chamar como quiser, e o FastMobile usa o mesmo nome em todas as telas.
 * Hoje é definido nas Configurações do servidor; com o banco do FAST, passa a vir do cadastro dele.
 */

export type NomeAtendimento = {
  /** Ex.: "Mesa", "Comanda", "Cartão". */
  singular: string;
  /** Ex.: "Mesas", "Comandas", "Cartões". Digitado porque o plural nem sempre é só acrescentar "s". */
  plural: string;
  /** "a mesa", "a comanda" (true) ou "o cartão" (false): acerta "da/do", "na/no", "ocupada/ocupado". */
  feminino: boolean;
};

export const NOME_PADRAO: NomeAtendimento = { singular: "Mesa", plural: "Mesas", feminino: true };

export const SUGESTOES_NOME: NomeAtendimento[] = [
  NOME_PADRAO,
  { singular: "Comanda", plural: "Comandas", feminino: true },
  { singular: "Ficha", plural: "Fichas", feminino: true },
  { singular: "Cartão", plural: "Cartões", feminino: false },
];

const minusculo = (t: string) => t.toLocaleLowerCase("pt-BR");

/** Palavras prontas para montar as frases das telas. */
export function termos(n: NomeAtendimento) {
  const um = minusculo(n.singular);
  const varios = minusculo(n.plural);
  const f = n.feminino;
  return {
    /** "Mesa" */
    Um: n.singular,
    /** "Mesas" */
    Varios: n.plural,
    /** "mesa" */
    um,
    /** "mesas" */
    varios,
    /** "da mesa" / "do cartão" */
    da: `${f ? "da" : "do"} ${um}`,
    /** "na mesa" / "no cartão" */
    na: `${f ? "na" : "no"} ${um}`,
    /** "a mesa" / "o cartão" */
    a: `${f ? "a" : "o"} ${um}`,
    /** Final dos adjetivos: "configurad" + "a" / "o". */
    fim: f ? "a" : "o",
    /** "Ocupada" / "Ocupado" */
    ocupada: f ? "Ocupada" : "Ocupado",
    /** "liberada" / "liberado" */
    liberada: f ? "liberada" : "liberado",
    /** "MESA" sem acentos, para o cupom de 40 colunas. */
    cupom: n.singular.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase(),
  };
}

export type Termos = ReturnType<typeof termos>;
