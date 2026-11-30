/**
 * Entidades de HTML para texto, numa só função.
 *
 * POR QUE ISTO EXISTE
 *
 * Cada leitor de páginas de terceiros tinha a sua lista de entidades à mão, e
 * nenhuma conhecia a forma hexadecimal. O índice de rankeds do TopBrawl passou a
 * escrever o apóstrofo como `&#x27;`, e o mapa chegou ao site como
 * «Belle&#x27;s Rock»: era esse o nome no ecrã, e era com esse nome que se
 * pedia a página do Brawl Planet — que respondia 404 todos os dias
 * (produção, novembro de 2026).
 *
 * Aqui entra qualquer entidade numérica (decimal ou hexadecimal) e as nomeadas
 * que aparecem nestas páginas. Uma entidade desconhecida fica como está, em vez
 * de desaparecer.
 */
const NOMEADAS: Record<string, string> = {
  amp: "&",
  quot: '"',
  apos: "'",
  nbsp: " ",
  lt: "<",
  gt: ">",
  rsquo: "’",
  lsquo: "‘",
  rdquo: "”",
  ldquo: "“",
  ndash: "–",
  mdash: "—",
  hellip: "…",
};

export function decodificarEntidades(texto: string): string {
  return texto.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (inteira, corpo: string) => {
    if (corpo[0] === "#") {
      const codigo = corpo[1] === "x" || corpo[1] === "X" ? parseInt(corpo.slice(2), 16) : parseInt(corpo.slice(1), 10);
      return Number.isFinite(codigo) && codigo > 0 && codigo <= 0x10ffff ? String.fromCodePoint(codigo) : inteira;
    }
    return NOMEADAS[corpo.toLowerCase()] ?? inteira;
  });
}

/**
 * Para nomes (mapas, brawlers): o jogo e a API escrevem o apóstrofo reto, e é
 * com ele que os nomes se comparam entre fontes. O curvo vira reto.
 */
export function nomeLimpo(texto: string): string {
  return decodificarEntidades(texto).replace(/[‘’ʼ]/g, "'");
}
