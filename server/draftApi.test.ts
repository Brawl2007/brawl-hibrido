import { afterEach, describe, expect, it } from "vitest";
import { definirFonteObservada, getMatchupValue, montarFonteObservada, sinergiaObservada } from "@shared/counterMatchupValue";
import { calculateDraftSignal } from "@shared/draft";
import { paresDaDica } from "../client/src/lib/paresDaDica";
import { defaultDraftRuleSettings, getCounterPickMultiplier } from "@shared/draftRules";

/*
 * Da v170 à v195, com «API oficial», o Draft tinha regras próprias para os
 * pares: 55% e 20 jogos, e os pontos de counter, sinergia e ban SOMADOS.
 * Na v196 saíram com o motor da API: o modo API do Draft dá só pontos base
 * (ver `pontosBaseDaApi.test.ts`) e as regras novas entram uma de cada vez.
 *
 * Fica o que o sinal do Híbrido fazia com a API ligada até à v169, que é o que
 * os duelos do fim do draft leem: os confrontos e as duplas vêm das partidas
 * da API, com as regras do Híbrido (55% no counter, a regra da dupla da v168 e
 * uma percentagem da base).
 */

afterEach(() => definirFonteObservada(null));

const linha = (brawler: string, score = 70) => ({ brawler, score, tier: "A" as const, winRate: 50 });

/** A Nita ganha 53% no mapa; contra o Bull, 18 de 30, encolhido pelos jogos: (18 + 10 × 0,53) / 40 = 58,25% (+5,25). */
function ligarApi() {
  definirFonteObservada(montarFonteObservada({
    brawlers: [{ brawler: "Nita", jogos: 100, vitorias: 53 }],
    confrontos: [{ a: "Nita", b: "Bull", jogos: 30, vitorias: 18 }],
    sinergias: [{ a: "Nita", b: "Poco", jogos: 30, vitorias: 18 }],
  }));
}

describe("v196 · com a API ligada, o sinal do Híbrido segue a regra do Híbrido", () => {
  it("o confronto da API conta como percentagem da base, sem as regras da v170", () => {
    ligarApi();
    const sinal = calculateDraftSignal(linha("Nita"), { enemyRows: [linha("Bull")], pickNumber: 2 });
    const delta = getMatchupValue("Nita", "Bull").total;
    expect(delta).toBeCloseTo(5.25, 6);
    const multiplicador = getCounterPickMultiplier(2, defaultDraftRuleSettings);
    expect(sinal.scoreBreakdown.counterPoints).toBeCloseTo(sinal.scoreBreakdown.hybridPoints * (delta / 100) * multiplicador, 6);
    expect(sinal.bonusSources).not.toHaveProperty("regrasDaApi");
    expect(sinal.bonusSources).not.toHaveProperty("countersBanidosDaApi");
  });

  it("a dupla da API conta em percentagem da base, como até à v169", () => {
    ligarApi();
    const sinal = calculateDraftSignal(linha("Nita"), { allyRows: [linha("Poco")], pickNumber: 3 });
    const delta = sinergiaObservada("Nita", "Poco")!;
    expect(delta).toBeGreaterThan(0);
    expect(sinal.scoreBreakdown.synergyPoints).toBeCloseTo(sinal.scoreBreakdown.hybridPoints * (delta / 100), 6);
    expect(sinal.bonusSources.duplasAvaliadas).toEqual([{ aliado: "Poco", delta, fonte: "API", conta: true }]);
  });
});

describe("a dica do cartão mostra cada par, com a percentagem e se conta", () => {
  it("com as fontes: a percentagem do duelo e se conta", () => {
    const sinalDoCartao = calculateDraftSignal(linha("Nita"), { enemyRows: [linha("Bull")], pickNumber: 2 });
    const [bull] = paresDaDica(sinalDoCartao).confrontos;
    expect(bull.nome).toBe("Bull");
    expect(bull.texto).toMatch(/%$/);
    expect(["conta", "conta (contra)", "não conta (sem vantagem)"]).toContain(bull.efeito);
  });
});
