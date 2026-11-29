import type { DraftSignal } from "@shared/draft";

export const umaCasa = (valor: number) => valor.toLocaleString("pt-PT", { maximumFractionDigits: 1 });
export const sinal = (valor: number) => `${valor >= 0 ? "+" : "−"}${Math.abs(valor).toLocaleString("pt-PT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * Os confrontos e as duplas deste candidato, um por linha, com a percentagem
 * e se contam — o que a dica do cartão mostra por baixo dos fatores.
 */
export function paresDaDica(signal: DraftSignal) {
  const minimo = signal.bonusSources.minimoDoCounterPct ?? 50;
  const confrontos = (signal.bonusSources.confrontosAvaliados ?? []).map((confronto) => {
    const efeito = confronto.conta === "nao" ? (confronto.delta ? `não conta (abaixo de ${Math.round(minimo)}%)` : "não conta (sem vantagem)") : confronto.conta === "bonus" ? "conta" : "conta (contra)";
    return { nome: confronto.inimigo, texto: `${umaCasa(confronto.percentagem)}%`, efeito, conta: confronto.conta !== "nao", desbonus: confronto.conta === "desbonus" };
  });
  const duplas = (signal.bonusSources.duplasAvaliadas ?? []).map((dupla) => {
    const texto = typeof dupla.delta === "number" ? `${dupla.delta >= 0 ? "+" : ""}${umaCasa(dupla.delta)}%${dupla.fonte ? ` · ${dupla.fonte}` : ""}` : "sem número publicado";
    return { nome: dupla.aliado, texto, efeito: dupla.conta ? "conta" : "não conta", conta: dupla.conta, desbonus: false };
  });
  return { confrontos, duplas };
}
