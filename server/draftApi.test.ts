import { afterEach, describe, expect, it } from "vitest";
import { definirFonteObservada, getMatchupValue, montarFonteObservada, sinergiaObservada } from "@shared/counterMatchupValue";
import { calculateDraftSignal, inferDraftRole } from "@shared/draft";
import { paresDaDica } from "../client/src/lib/paresDaDica";
import { getActiveDraftBonuses } from "../client/src/pages/Draft";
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

/**
 * A Nita ganha 53% no mapa e o Poco 50%. Os pares, encolhidos pelos jogos
 * ((vitórias + 10 × a vitória dele) / (jogos + 10)):
 *  - Nita contra o Bull, 18 de 30 → 58,25% (+5,25)
 *  - Nita contra o Colt, 10 de 40 → 30,6% (−22,4): counterado
 *  - Nita contra a Shelly, 108 de 200 → 53,95% (+0,95): abaixo de 55%
 *  - Poco contra o Colt, 10 de 40: o Colt também counteia o Poco
 *  - Nita com o Poco, 18 de 30 → +5,25; com o Gus, 20 de 50 → −10,83 (anti-sinergia)
 */
function ligarApi() {
  definirFonteObservada(montarFonteObservada({
    brawlers: [{ brawler: "Nita", jogos: 100, vitorias: 53 }, { brawler: "Poco", jogos: 100, vitorias: 50 }],
    confrontos: [
      { a: "Nita", b: "Bull", jogos: 30, vitorias: 18 },
      { a: "Nita", b: "Colt", jogos: 40, vitorias: 10 },
      { a: "Nita", b: "Shelly", jogos: 200, vitorias: 108 },
      { a: "Poco", b: "Colt", jogos: 40, vitorias: 10 },
    ],
    sinergias: [{ a: "Nita", b: "Poco", jogos: 30, vitorias: 18 }, { a: "Nita", b: "Gus", jogos: 50, vitorias: 20 }],
  }));
}
const chips = (sinal: ReturnType<typeof calculateDraftSignal>) => getActiveDraftBonuses(sinal, inferDraftRole("Nita"), "Nita");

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

  it("o counterado da API tira pontos, e o cartão diz quem e quanto", () => {
    ligarApi();
    const sinal = calculateDraftSignal(linha("Nita"), { enemyRows: [linha("Colt")], pickNumber: 2 });
    const delta = getMatchupValue("Nita", "Colt").total;
    expect(delta).toBeCloseTo(-22.4, 6);
    const multiplicador = getCounterPickMultiplier(2, defaultDraftRuleSettings);
    expect(sinal.scoreBreakdown.counterPoints).toBeCloseTo(sinal.scoreBreakdown.hybridPoints * (delta / 100) * multiplicador, 6);
    expect(paresDaDica(sinal).confrontos).toEqual([{ nome: "Colt", texto: "30,6%", efeito: "conta (contra)", conta: true, desbonus: true }]);
    const desbonus = chips(sinal).find((chip) => chip.label === "Desbônus Counter")!;
    expect(desbonus.points).toBeCloseTo(sinal.scoreBreakdown.counterPoints, 6);
    expect(desbonus.source).toContain("Colt");
  });

  it("com a porta de 55%, um confronto da API a 54% não conta; sem ela (o padrão, 50%), conta", () => {
    ligarApi();
    const comPorta = calculateDraftSignal(linha("Nita"), { enemyRows: [linha("Shelly")], pickNumber: 2, ruleSettings: { counterMinimo: 0.55 } });
    expect(comPorta.scoreBreakdown.counterPoints).toBe(0);
    expect(paresDaDica(comPorta).confrontos[0]).toMatchObject({ nome: "Shelly", texto: "54%", efeito: "não conta (abaixo de 55%)", conta: false });
    const semPorta = calculateDraftSignal(linha("Nita"), { enemyRows: [linha("Shelly")], pickNumber: 2 });
    expect(semPorta.scoreBreakdown.counterPoints).toBeGreaterThan(0);
  });

  it("a pressão por aliado usa os confrontos da API e desliga-se na regra do Híbrido", () => {
    ligarApi();
    const contexto = { enemyRows: [linha("Colt")], allyRows: [linha("Poco")], pickNumber: 4 };
    const ligada = calculateDraftSignal(linha("Nita"), contexto);
    expect(ligada.bonusSources.repeatedEnemyCounterPressures).toEqual([{ enemy: "Colt", counteredAllies: ["Poco"], rate: 0.15 }]);
    expect(ligada.scoreBreakdown.repeatedEnemyCounterPressurePoints).toBeCloseTo(ligada.scoreBreakdown.hybridPoints * 0.15, 6);
    expect(calculateDraftSignal(linha("Nita"), { ...contexto, ruleSettings: { desbonusPressaoPorAliado: 0 } }).scoreBreakdown.repeatedEnemyCounterPressurePoints).toBe(0);
  });

  it("o chip da sinergia da API diz que vem das partidas e com quem, com a percentagem do par", () => {
    ligarApi();
    const sinal = calculateDraftSignal(linha("Nita"), { allyRows: [linha("Poco")], pickNumber: 3 });
    const chip = chips(sinal).find((c) => c.label.startsWith("Sinergia"))!;
    expect(chip.label).toBe("Sinergia · API");
    expect(chip.rate).toBeCloseTo(sinergiaObservada("Nita", "Poco")!, 6);
    expect(chip.points).toBeCloseTo(sinal.scoreBreakdown.synergyPoints, 6);
    expect(chip.source).toContain("Poco");
    expect(chip.nota).toBeUndefined();
  });

  it("a anti-sinergia da API tira pontos e tem chip, como o counterado", () => {
    ligarApi();
    const sinal = calculateDraftSignal(linha("Nita"), { allyRows: [linha("Gus")], pickNumber: 3 });
    const delta = sinergiaObservada("Nita", "Gus")!;
    expect(delta).toBeCloseTo(-10.83, 2);
    expect(sinal.scoreBreakdown.synergyPoints).toBeCloseTo(sinal.scoreBreakdown.hybridPoints * (delta / 100), 6);
    const chip = chips(sinal).find((c) => c.label.startsWith("Anti-sinergia"))!;
    expect(chip).toBeDefined();
    expect(chip.points).toBeCloseTo(sinal.scoreBreakdown.synergyPoints, 6);
    expect(chip.source).toContain("Gus");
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
