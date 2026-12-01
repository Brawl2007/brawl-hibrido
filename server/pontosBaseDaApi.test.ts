import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  calculateDraftHybridScore,
  calculateNormalizedDraftPoints,
  getDraftCounterWindow,
  getDraftMaximumHybridScore,
  rankDraftEntries,
  type DraftRankingContext,
} from "@shared/draft";
import { calculateHybridScoresByMap, TOPBRAWL_SOURCE_WEIGHT, WIN_RATE_HYBRID_WEIGHT } from "@shared/hybridScore";
import { montarDadosDoMotorApi } from "@shared/observedMatchupMatrix";
import { linhasDaApi, linhasDoDraftDaApi } from "../client/src/hooks/useFonteApi";
import { DraftScoreReference } from "../client/src/pages/Draft";

beforeAll(() => vi.stubGlobal("React", React));
afterAll(() => vi.unstubAllGlobals());

/*
 * v196 — o modo «API oficial» do Draft volta ao básico, a pedido do dono do
 * site, que vai reconstruir os pontos uma regra de cada vez.
 *
 * Regra 1: cada brawler tem PONTOS BASE, com a escala do Híbrido. A nota base
 * é 70% vitória + 30% uso, cada parte posta de 0 a 100 entre os brawlers do
 * mapa, e o líder do mapa vale 100 pontos. Ainda não há bónus nem desbónus:
 * os pontos finais são os pontos base. As regras seguintes (counter,
 * sinergia, bans, equilíbrio) vão somar pontos por cima, sem teto.
 */

const MAPA = "Shooting Star";

/*
 * O Piper lidera a vitória e o Brock o uso, para o líder da nota base não
 * ficar com 100 de nota (com o mesmo líder nas duas, a nota dele seria 100 e
 * a divisão pelo máximo não se veria). A Belle e o Gale empatam em tudo.
 *
 *            vitória  uso   nota base (70/30)
 *  Piper       58      6    70 + 18,75 = 88,75   ← líder: 100 pontos base
 *  Brock       55      9    52,5 + 30  = 82,5    → 82,5 ÷ 88,75 × 100 = 92,96
 *  Colt        54      8    46,67 + 26,25 = 72,92
 */
const linhas = calculateHybridScoresByMap([
  { brawler: "Piper", map: MAPA, winRate: 58, usage: 6 },
  { brawler: "Brock", map: MAPA, winRate: 55, usage: 9 },
  { brawler: "Colt", map: MAPA, winRate: 54, usage: 8 },
  { brawler: "Gale", map: MAPA, winRate: 51, usage: 4 },
  { brawler: "Belle", map: MAPA, winRate: 51, usage: 4 },
  { brawler: "Mandy", map: MAPA, winRate: 50, usage: 2 },
  { brawler: "Shelly", map: MAPA, winRate: 46, usage: 1 },
], WIN_RATE_HYBRID_WEIGHT, TOPBRAWL_SOURCE_WEIGHT, 0);
const linha = (nome: string) => linhas.find((l) => l.brawler === nome)!;
const MAXIMO = 88.75;

/** Com `dadosApi`, o Draft está no modo «API oficial» (é o que a página passa com a API ligada). */
function contextoApi(extra: Partial<DraftRankingContext<(typeof linhas)[number]>> = {}): DraftRankingContext<(typeof linhas)[number]> {
  return {
    dadosApi: montarDadosDoMotorApi(linhas.map((l) => l.brawler), { partidas: 0, brawlers: [], confrontos: [], sinergias: [] }),
    mapName: MAPA,
    pickNumber: 1,
    completedPickCount: 0,
    ...extra,
  };
}
const ranking = (bloqueados: string[] = [], extra: Partial<DraftRankingContext<(typeof linhas)[number]>> = {}, pesquisa = "") =>
  rankDraftEntries(linhas, new Set(bloqueados), pesquisa, "Todos", contextoApi(extra));

describe("v196 · pontos base do modo API (líder do mapa = 100)", () => {
  it("o líder da nota base vale exatamente 100; os outros, nota ÷ nota do líder × 100", () => {
    expect(linha("Piper").score).toBeCloseTo(MAXIMO, 10);
    expect(linha("Brock").score).toBeCloseTo(82.5, 10);
    const entradas = ranking();
    expect(entradas[0].row.brawler).toBe("Piper");
    expect(entradas[0].basePoints).toBe(100);
    expect(entradas.find((e) => e.row.brawler === "Brock")!.basePoints).toBeCloseTo((82.5 / MAXIMO) * 100, 10);
    for (const entrada of entradas) expect(entrada.basePoints).toBeCloseTo((entrada.row.score! / MAXIMO) * 100, 10);
    expect(entradas.map((e) => e.rank)).toEqual(entradas.map((_, i) => i + 1));
  });

  it("banir ou escolher o líder não põe o seguinte a 100: a referência do mapa fica fixa", () => {
    const semPiper = ranking(["Piper"], { bannedNames: ["Piper"] });
    expect(semPiper.map((e) => e.row.brawler)).not.toContain("Piper");
    expect(semPiper[0].row.brawler).toBe("Brock");
    expect(semPiper[0].basePoints).toBeCloseTo((82.5 / MAXIMO) * 100, 10);
    expect(semPiper[0].basePoints).toBeLessThan(100);
    const piperEscolhido = ranking(["Piper"], { allyRows: [linha("Piper")], pickNumber: 2, completedPickCount: 1 });
    expect(piperEscolhido[0].basePoints).toBeCloseTo((82.5 / MAXIMO) * 100, 10);
  });

  it("sem os pares das partidas, aliados, inimigos e bans na mesa não mexem nos pontos: os finais são os base", () => {
    const comMesa = ranking(["Mandy", "Shelly", "Gale"], {
      allyRows: [linha("Mandy")], enemyRows: [linha("Shelly")], bannedNames: ["Gale"], pickNumber: 3, completedPickCount: 2,
    });
    expect(comMesa.length).toBe(4);
    for (const entrada of comMesa) {
      expect(entrada.finalPoints).toBe(entrada.basePoints);
      expect(entrada.draftScore).toBe(entrada.row.score);
      expect(entrada).not.toHaveProperty("api");
      expect(entrada).not.toHaveProperty("apiBan");
      // O cartão mostra a conta: a nota do brawler e a do líder do mapa (as regras estão em pontosDaApi.test.ts).
      expect(entrada.pontosApi).toEqual({ score: entrada.row.score, scoreMaximo: MAXIMO, ajustes: [] });
    }
  });

  it("é a mesma escala do Híbrido (calculateNormalizedDraftPoints com a nota do próprio brawler)", () => {
    const maximo = getDraftMaximumHybridScore(linhas);
    expect(maximo).toBeCloseTo(MAXIMO, 10);
    for (const entrada of ranking()) {
      const nota = calculateDraftHybridScore(entrada.row);
      expect({ basePoints: entrada.basePoints, finalPoints: entrada.finalPoints }).toEqual(calculateNormalizedDraftPoints(nota, nota, maximo));
    }
  });

  it("o ranking da API não depende do número do pick", () => {
    const pontos = (pickNumber: number) => ranking([], { pickNumber, completedPickCount: pickNumber - 1 }).map((e) => [e.row.brawler, e.basePoints]);
    for (const pick of [2, 3, 4, 5, 6]) expect(pontos(pick)).toEqual(pontos(1));
  });

  it("as linhas do modo API levam a nota base com o peso fixo do Híbrido (70/30), não o do pick", () => {
    expect(WIN_RATE_HYBRID_WEIGHT).toBe(0.7);
    const publicadas = ["Piper", "Brock", "Colt", "Mandy"].map((brawler) => ({ brawler, map: MAPA, winRate: 50, usage: 5 }));
    const dados = {
      partidas: 400,
      brawlers: [
        { brawler: "Piper", jogos: 300, vitorias: 180 },
        { brawler: "Brock", jogos: 500, vitorias: 270 },
        { brawler: "Colt", jogos: 120, vitorias: 66 },
        { brawler: "Mandy", jogos: 80, vitorias: 34 },
      ],
      confrontos: [],
      sinergias: [],
    };
    const doDraft = linhasDoDraftDaApi(publicadas, dados);
    // A vitória e o uso são os das partidas (`linhasDaApi`); a nota mistura-os a 70/30.
    const daApi = linhasDaApi(publicadas, dados);
    const nota = (peso: number) => calculateHybridScoresByMap(daApi, peso, TOPBRAWL_SOURCE_WEIGHT, 0).map((l) => l.score);
    expect(doDraft.map((l) => l.score)).toEqual(nota(0.7));
    // O peso do último pick (95/5) dá outra nota: o teste distingue os dois.
    expect(doDraft.map((l) => l.score)).not.toEqual(nota(0.95));
    // Guarda do código: a página usa esta função para as linhas da API (o comportamento está testado acima).
    const draft = readFileSync(resolve(process.cwd(), "client/src/pages/Draft.tsx"), "utf8");
    expect(draft).toContain("linhasDoDraftDaApi(doMapaPublicado, fonteApi.dados)");
  });

  it("empates na nota ordenam pelo nome; a pesquisa filtra sem mexer nos pontos", () => {
    const nomes = ranking().map((e) => e.row.brawler);
    expect(nomes.indexOf("Belle")).toBe(nomes.indexOf("Gale") - 1);
    const [colt] = ranking([], {}, "co");
    expect(colt.row.brawler).toBe("Colt");
    expect(colt.basePoints).toBeCloseTo((linha("Colt").score! / MAXIMO) * 100, 10);
  });

  it("sem janela de counters no modo API: as regras dos counters ainda não existem", () => {
    expect(getDraftCounterWindow(linhas, new Set(), "", contextoApi({ pickNumber: 2, enemyRows: [linha("Shelly")] }))).toEqual({
      topRecommendationNames: [],
      counterPenaltyEligibleNames: [],
    });
  });
});

describe("v196 · o painel «Pontuação» no modo API", () => {
  it("diz que o 100 é o líder do mapa na nota base, sem falar de regras de contexto", () => {
    const entradas = ranking().slice(0, 3).map((entrada) => ({ ...entrada, openingBonusActive: false }));
    const html = renderToStaticMarkup(createElement(DraftScoreReference, { entries: entradas, mapName: MAPA, pickNumber: 1 }));
    expect(html).toContain("No modo API, o 100 é o líder do mapa na nota base");
    expect(html).not.toContain("regras contextuais");
    expect(html).toContain("100.00");
  });
});

describe("v196 · o motor antigo da API saiu", () => {
  const raiz = (caminho: string) => resolve(process.cwd(), caminho);
  it("sem o núcleo do motor, a configuração de 42 botões, os painéis e as regras da v170", () => {
    for (const ficheiro of [
      "shared/configDoMotorApi.ts",
      "client/src/hooks/useConfigDoMotorApi.ts",
      "client/src/hooks/useRegrasDaApi.ts",
      "client/src/components/PainelDoMotorApi.tsx",
      "client/src/components/PainelDasRegrasDaApi.tsx",
      "client/src/components/RecomendacaoApi.tsx",
    ]) expect(existsSync(raiz(ficheiro)), ficheiro).toBe(false);
    const motor = readFileSync(raiz("shared/motorApiPerfeito.ts"), "utf8");
    for (const nome of ["ranquearCandidatosApiPerfeito", "avaliarForcaDoMapa", "recomendarBansApi", "calcularPenalidadeTaticaDinamica", "falhasAoFecharEquipa", "ajustarForcaMapaPorUsoETurno", "impactosPercentuais", "proximoTurnoDaEquipa"]) {
      expect(motor, nome).not.toContain(`function ${nome}`);
    }
    // Ficam os blocos que a chance da equipa, as lanes e as regras novas usam.
    for (const nome of ["calcularChanceDaEquipa", "calcularMelhoresLanes3v3", "calcularDeltaCounterPuro", "calcularDeltaSinergiaPura", "calcularProbabilidadeParBayesiana"]) {
      expect(motor, nome).toContain(`function ${nome}`);
    }
    const regras = readFileSync(raiz("shared/draftRules.ts"), "utf8");
    for (const nome of ["DraftApiRuleSettings", "regrasDaApiDoMotor", "pesosDoPickApi", "LIMITES_DAS_REGRAS_DA_API"]) expect(regras, nome).not.toContain(nome);
  });
});
