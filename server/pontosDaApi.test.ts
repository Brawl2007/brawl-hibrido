import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { getBrawlerClass, inferDraftRole, rankDraftEntries, type DraftRankingContext } from "@shared/draft";
import { calculateHybridScoresByMap, TOPBRAWL_SOURCE_WEIGHT, WIN_RATE_HYBRID_WEIGHT } from "@shared/hybridScore";
import { montarDadosDoMotorApi } from "@shared/observedMatchupMatrix";
import {
  REGRAS_DOS_PONTOS_DA_API,
  ajustesDaApi,
  avaliarConfronto,
  criarParesDaApi,
  descreverAjuste,
  normalizarRegrasDosPontosDaApi,
  notaDoUso,
  vitoriaAjustada,
  type RegrasDosPontosDaApi,
} from "@shared/pontosDaApi";
import { InterruptoresDosPares, PainelDosPontosDaApi, SeletorDoPretendido } from "../client/src/components/PainelDosPontosDaApi";

beforeAll(() => vi.stubGlobal("React", React));
afterAll(() => vi.unstubAllGlobals());

/*
 * v197 — counter e counterado no modo «API oficial», como o dono do site os
 * decidiu (plano de 29/11, valores confirmados a 30/11):
 *  - vitória ajustada: 50 + (vitória − 50) × n / (n + 30);
 *  - nota da vitória: 50% = 0 e 65% = 100 (15 pontos percentuais);
 *  - nota do uso: ln(n) ÷ ln(200) no mapa (ln(700) no modo), até 100;
 *  - nota do par: 70% vitória + 30% uso;
 *  - porta de 55% (interruptor, ligada): abaixo dela o par não conta;
 *  - pontos SOMADOS: até 25 por counter e −25 por counterado, por inimigo.
 */

const MAPA = "Shooting Star";
const linhas = calculateHybridScoresByMap([
  { brawler: "Piper", map: MAPA, winRate: 58, usage: 6 },
  { brawler: "Brock", map: MAPA, winRate: 55, usage: 9 },
  { brawler: "Colt", map: MAPA, winRate: 54, usage: 8 },
  { brawler: "Gale", map: MAPA, winRate: 51, usage: 4 },
  { brawler: "Shade", map: MAPA, winRate: 50, usage: 2 },
], WIN_RATE_HYBRID_WEIGHT, TOPBRAWL_SOURCE_WEIGHT, 0);
const linha = (nome: string) => linhas.find((l) => l.brawler === nome)!;
// O Piper lidera a nota base do mapa: vale 100 pontos base.
const MAXIMO = Math.max(...linhas.map((l) => l.score!));
const BASE_DO_BROCK = (linha("Brock").score! / MAXIMO) * 100;
const BASE_DO_COLT = (linha("Colt").score! / MAXIMO) * 100;
/** O counter do Brock contra o Shade: 25 × 69,2422 ÷ 100. */
const COUNTER_DO_BROCK = 17.3105;

/** Os pares vêm da API com os nomes em maiúsculas e nos dois sentidos, como em produção. */
const confrontos = [
  { a: "BROCK", b: "SHADE", jogos: 74, vitorias: 47 },
  { a: "SHADE", b: "BROCK", jogos: 74, vitorias: 27 },
  { a: "COLT", b: "SHADE", jogos: 40, vitorias: 10 },
  { a: "SHADE", b: "COLT", jogos: 40, vitorias: 30 },
  { a: "PIPER", b: "SHADE", jogos: 1922, vitorias: 1009 },
  { a: "SHADE", b: "PIPER", jogos: 1922, vitorias: 913 },
];
const pares = criarParesDaApi({
  confrontos,
  // No modo, o Brock e o Shade empatam: 150 de 300.
  priorModo: { brawlers: [], sinergias: [], confrontos: [{ a: "BROCK", b: "SHADE", jogos: 300, vitorias: 150 }] },
});

function contexto(regras: Partial<RegrasDosPontosDaApi> = {}, extra: Partial<DraftRankingContext<(typeof linhas)[number]>> = {}): DraftRankingContext<(typeof linhas)[number]> {
  return {
    dadosApi: montarDadosDoMotorApi(linhas.map((l) => l.brawler), { partidas: 0, brawlers: [], confrontos: [], sinergias: [] }),
    paresApi: pares,
    regrasDosPontosDaApi: { ...REGRAS_DOS_PONTOS_DA_API, ...regras },
    mapName: MAPA,
    enemyRows: [linha("Shade")],
    pickNumber: 2,
    completedPickCount: 1,
    ...extra,
  };
}
const ranking = (regras: Partial<RegrasDosPontosDaApi> = {}, extra: Partial<DraftRankingContext<(typeof linhas)[number]>> = {}) =>
  rankDraftEntries(linhas, new Set(["Shade"]), "", "Todos", contexto(regras, extra));
const de = (lista: ReturnType<typeof ranking>, nome: string) => lista.find((e) => e.row.brawler === nome)!;

describe("v197 · a conta de um confronto", () => {
  it("Brock contra Shade, 63,5% em 74 jogos: ajustada 59,6%, nota 69,2, +17,31 pontos", () => {
    const par = avaliarConfronto({ jogos: 74, vitorias: 47 }, "mapa", true);
    expect(par.vitoria).toBeCloseTo((47 / 74) * 100, 10);
    expect(par.ajustada).toBeCloseTo(50 + ((47 / 74) * 100 - 50) * (74 / 104), 10);
    expect(par.ajustada).toBeCloseTo(59.6154, 4);
    expect(par.notaDaVitoria).toBeCloseTo(64.1026, 4);
    expect(par.notaDoUso).toBeCloseTo((Math.log(74) / Math.log(200)) * 100, 10);
    expect(par.notaDoUso).toBeCloseTo(81.2346, 4);
    expect(par.nota).toBeCloseTo(69.2422, 4);
    expect(par.passaAPorta).toBe(true);
    expect((25 * par.nota) / 100).toBeCloseTo(17.31, 2);
  });

  it("a porta de 55%: o Piper a 52,5% em 1.922 jogos e um par de 6 jogos a 66,7% não contam com ela ligada", () => {
    const piper = { jogos: 1922, vitorias: 1009 };
    expect(avaliarConfronto(piper, "mapa", true)).toMatchObject({ nota: 0, passaAPorta: false });
    // Sem a porta, o uso soma: 0,7 × 16,4 + 0,3 × 100 = 41,5.
    const semPorta = avaliarConfronto(piper, "mapa", false);
    expect(semPorta.ajustada).toBeCloseTo(52.459, 3);
    expect(semPorta.nota).toBeCloseTo(0.7 * ((52.459 - 50) / 15) * 100 + 30, 2);
    // Seis jogos a 66,7% ficam a 52,8% depois de ajustados: a porta corta.
    expect(avaliarConfronto({ jogos: 6, vitorias: 4 }, "mapa", true).nota).toBe(0);
    expect(vitoriaAjustada(66.6667, 6)).toBeCloseTo(52.778, 3);
  });

  it("sem a porta, um confronto que se perde dá só a parte do uso: o Colt (47,1% em 1.314 jogos) daria +7,5", () => {
    const colt = avaliarConfronto({ jogos: 1314, vitorias: 619 }, "mapa", false);
    expect(colt.notaDaVitoria).toBe(0);
    expect((25 * colt.nota) / 100).toBeCloseTo(7.5, 10);
  });

  it("o uso: 0 com 1 jogo, 100 a partir de 200 jogos no mapa ou 700 no modo, em escala logarítmica", () => {
    expect(notaDoUso(1, "mapa")).toBe(0);
    expect(notaDoUso(0, "mapa")).toBe(0);
    expect(notaDoUso(10, "mapa")).toBeCloseTo((Math.log(10) / Math.log(200)) * 100, 10);
    expect(notaDoUso(200, "mapa")).toBe(100);
    expect(notaDoUso(5000, "mapa")).toBe(100);
    expect(notaDoUso(200, "modo")).toBeCloseTo((Math.log(200) / Math.log(700)) * 100, 10);
    expect(notaDoUso(700, "modo")).toBe(100);
  });
});

describe("v197 · counter e counterado no Draft", () => {
  it("o Brock passa o Piper (o líder, 100) com o counter contra o Shade já escolhido", () => {
    const lista = ranking();
    expect(lista[0].row.brawler).toBe("Brock");
    const brock = de(lista, "Brock");
    expect(brock.basePoints).toBeCloseTo(BASE_DO_BROCK, 10);
    expect(brock.basePoints).toBeLessThan(100);
    expect(brock.finalPoints).toBeCloseTo(BASE_DO_BROCK + COUNTER_DO_BROCK, 3);
    expect(brock.finalPoints).toBeGreaterThan(100);
    expect(brock.pontosApi!.ajustes).toHaveLength(1);
    const [counter] = brock.pontosApi!.ajustes;
    expect(counter).toMatchObject({ regra: "counter", com: "Shade", rotulo: "Counter contra Shade" });
    expect(descreverAjuste(counter)).toBe("Counter contra Shade: 63.5% em 74 jogos (ajustada 59.6%) · nota 69.2 → +17.31 pontos");
    // O líder continua a ser a referência dos 100 pontos base.
    expect(de(lista, "Piper").basePoints).toBe(100);
    expect(de(lista, "Piper").finalPoints).toBe(100);
  });

  it("o Colt é counterado pelo Shade (75% em 40 jogos): tira pontos, com a conta do lado do Shade", () => {
    const colt = de(ranking(), "Colt");
    const [counterado] = colt.pontosApi!.ajustes;
    expect(counterado).toMatchObject({ regra: "counterado", com: "Shade", rotulo: "Counterado por Shade" });
    const nota = avaliarConfronto({ jogos: 40, vitorias: 30 }, "mapa", true).nota;
    expect(counterado.pontos).toBeCloseTo((-25 * nota) / 100, 10);
    expect(counterado.pontos).toBeCloseTo(-21.89, 2);
    expect(descreverAjuste(counterado)).toBe("Counterado por Shade: Shade ganha 75.0% em 40 jogos (ajustada 64.3%) · nota 87.6 → −21.89 pontos");
    expect(colt.finalPoints).toBeCloseTo(BASE_DO_COLT - 21.89, 2);
  });

  it("com a porta ligada, um confronto entre 45% e 55% diz que não conta e não mexe nos pontos", () => {
    const piper = de(ranking(), "Piper");
    expect(piper.pontosApi!.ajustes).toEqual([expect.objectContaining({ regra: "counter", com: "Shade", pontos: 0, rotulo: "Contra Shade" })]);
    expect(piper.pontosApi!.ajustes[0].conta).toBe("52.5% em 1922 jogos (ajustada 52.5%): fora da porta de 55%, não conta");
  });

  it("sem a porta, o Piper fica com uma linha só: o uso do counter e o do counterado anulam-se (v201)", () => {
    const piper = de(ranking({ portaDoCounter: false }), "Piper");
    expect(piper.pontosApi!.ajustes).toHaveLength(1);
    const [par] = piper.pontosApi!.ajustes;
    expect(par).toMatchObject({ regra: "counter", com: "Shade", rotulo: "Counter contra Shade" });
    const dele = avaliarConfronto({ jogos: 1922, vitorias: 1009 }, "mapa", false);
    expect(par.pontos).toBeCloseTo((25 * dele.nota) / 100 - 25 * 0.3, 10);
    expect(par.pontos).toBeCloseTo((25 * 0.7 * dele.notaDaVitoria) / 100, 10);
    expect(piper.finalPoints).toBeCloseTo(100 + par.pontos, 10);
  });

  it("as linhas de ajuste: 0 desliga, 50 dobra; cada regra tem a sua", () => {
    expect(de(ranking({ counter: 0 }), "Brock").finalPoints).toBeCloseTo(BASE_DO_BROCK, 10);
    expect(de(ranking({ counter: 50 }), "Brock").finalPoints).toBeCloseTo(BASE_DO_BROCK + 2 * COUNTER_DO_BROCK, 3);
    expect(de(ranking({ counterado: 0 }), "Colt").finalPoints).toBeCloseTo(BASE_DO_COLT, 10);
    expect(de(ranking({ counterado: 0 }), "Brock").finalPoints).toBeCloseTo(BASE_DO_BROCK + COUNTER_DO_BROCK, 3);
  });

  it("com os pares do modo, o Brock e o Shade empatam (150 de 300) e o counter não conta", () => {
    const brock = de(ranking({ fonte: "modo" }), "Brock");
    expect(brock.finalPoints).toBeCloseTo(BASE_DO_BROCK, 10);
    expect(brock.pontosApi!.ajustes[0].conta).toContain("300 jogos");
  });

  it("sem inimigos escolhidos, ou sem jogos do par, nada muda", () => {
    const semInimigos = ranking({}, { enemyRows: [] });
    for (const entrada of semInimigos) expect(entrada.finalPoints).toBe(entrada.basePoints);
    // O Gale nunca jogou contra o Shade: sem jogos, sem linha no cartão.
    expect(de(ranking(), "Gale").pontosApi!.ajustes).toEqual([]);
  });
});

describe("v197 · as regras guardadas no navegador", () => {
  it("valores de fábrica, limites de 0 a 50 e valores estragados", () => {
    expect(REGRAS_DOS_PONTOS_DA_API).toMatchObject({ counter: 25, counterado: 25, portaDoCounter: true, fonte: "mapa" });
    expect(normalizarRegrasDosPontosDaApi(undefined)).toEqual(REGRAS_DOS_PONTOS_DA_API);
    expect(normalizarRegrasDosPontosDaApi({ counter: 80, counterado: -3, portaDoCounter: false, fonte: "modo" })).toMatchObject({ counter: 50, counterado: 0, portaDoCounter: false, fonte: "modo" });
    expect(normalizarRegrasDosPontosDaApi({ counter: Number.NaN, fonte: "tudo", portaDoCounter: "sim" })).toMatchObject({ counter: 25, fonte: "mapa", portaDoCounter: true });
  });
});

describe("v197 · no ecrã", () => {
  it("a porta de 55% e a fonte dos pares estão à vista, ao lado do período e do rank", () => {
    const html = renderToStaticMarkup(createElement(InterruptoresDosPares, { regras: REGRAS_DOS_PONTOS_DA_API, onChange: () => {} }));
    expect(html).toContain("Porta 55%");
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain("Mapa");
    expect(html).toContain("Modo");
  });

  it("o painel «Regras %» do modo API tem uma linha para o counter e outra para o counterado", () => {
    const html = renderToStaticMarkup(createElement(PainelDosPontosDaApi, { regras: REGRAS_DOS_PONTOS_DA_API, onChange: () => {}, onRepor: () => {} }));
    for (const texto of ["Counter", "Counterado", "Porta de 55%", "Pares do mapa"]) expect(html).toContain(texto);
    expect(html).toContain('type="range"');
    expect(html).toContain('max="50"');
  });

  it("o Draft dá os pares e as regras ao ranking, e mostra os interruptores e o painel com a API ligada", () => {
    const draft = readFileSync(resolve(process.cwd(), "client/src/pages/Draft.tsx"), "utf8");
    expect(draft).toContain("paresApi, regrasDosPontosDaApi: regrasDosPontos.regras");
    expect(draft).toContain("<InterruptoresDosPares");
    expect(draft).toContain("<PainelDosPontosDaApi");
  });
});

/*
 * v198 — sinergia e anti-sinergia, por cada aliado já escolhido:
 *  - esperado da dupla: sigmoide(logit(vitória dele) + logit(vitória do aliado)),
 *    cada uma ajustada pelos jogos (K = 30);
 *  - dupla ajustada: esperado + (vitória da dupla − esperado) × n / (n + 30);
 *  - sinergia: dupla ajustada ≥ 50% e acima do esperado; nota da vitória =
 *    excesso em pontos percentuais ÷ 15; pontos + 15 × nota ÷ 100;
 *  - anti-sinergia, o espelho: abaixo de 50% e abaixo do esperado; − 15 × nota ÷ 100.
 */
describe("v198 · sinergia e anti-sinergia", () => {
  const ESPERADO_DA_NITA = 52.3077;
  const paresDasDuplas = criarParesDaApi({
    confrontos: [],
    brawlers: [
      { brawler: "NITA", jogos: 100, vitorias: 53 },
      { brawler: "POCO", jogos: 100, vitorias: 50 },
      { brawler: "GUS", jogos: 100, vitorias: 50 },
      { brawler: "BIBI", jogos: 100, vitorias: 60 },
    ],
    // Uma só vez por dupla, com os nomes por ordem, como em produção.
    sinergias: [
      { a: "NITA", b: "POCO", jogos: 30, vitorias: 18 },
      { a: "GUS", b: "NITA", jogos: 50, vitorias: 20 },
      { a: "BIBI", b: "NITA", jogos: 200, vitorias: 110 },
    ],
    priorModo: {
      brawlers: [{ brawler: "NITA", jogos: 100, vitorias: 53 }, { brawler: "POCO", jogos: 100, vitorias: 50 }],
      confrontos: [],
      sinergias: [{ a: "NITA", b: "POCO", jogos: 200, vitorias: 120 }],
    },
  });
  const ajustes = (aliados: string[], regras: Partial<RegrasDosPontosDaApi> = {}) =>
    ajustesDaApi({ candidato: "Nita", aliados, inimigos: [], pares: paresDasDuplas, regras: { ...REGRAS_DOS_PONTOS_DA_API, ...regras } });

  it("Nita com o Poco, 60% em 30 jogos: esperado 52,3%, ajustada 56,2%, nota 37,2, +5,58 pontos", () => {
    const [sinergia] = ajustes(["Poco"]);
    expect(sinergia).toMatchObject({ regra: "sinergia", com: "Poco", rotulo: "Sinergia com Poco" });
    expect(sinergia.pontos).toBeCloseTo(5.581, 3);
    expect(descreverAjuste(sinergia)).toBe(`Sinergia com Poco: a dupla ganha 60.0% em 30 jogos (ajustada 56.2%, esperado ${ESPERADO_DA_NITA.toFixed(1)}%) · nota 37.2 → +5.58 pontos`);
  });

  it("Nita com o Gus, 40% em 50 jogos: anti-sinergia, −8,71 pontos", () => {
    const [anti] = ajustes(["Gus"]);
    expect(anti).toMatchObject({ regra: "antiSinergia", com: "Gus", rotulo: "Anti-sinergia com Gus" });
    expect(anti.pontos).toBeCloseTo(-8.7072, 3);
  });

  it("uma dupla acima de 50% mas abaixo do esperado (Nita com a Bibi) não conta", () => {
    const [bibi] = ajustes(["Bibi"]);
    expect(bibi).toMatchObject({ regra: "sinergia", com: "Bibi", rotulo: "Com Bibi", pontos: 0 });
    expect(bibi.conta).toContain("não conta");
  });

  it("a linha da sinergia vale para as duas (0 desliga, 30 dobra) e os pares do modo usam os jogos do modo", () => {
    expect(ajustes(["Poco", "Gus"], { sinergia: 0 }).filter((a) => a.pontos)).toEqual([]);
    expect(ajustes(["Poco"], { sinergia: 30 })[0].pontos).toBeCloseTo(2 * 5.581, 3);
    expect(ajustes(["Gus"], { sinergia: 30 })[0].pontos).toBeCloseTo(2 * -8.7072, 3);
    const [doModo] = ajustes(["Poco"], { fonte: "modo" });
    // No modo, o uso chega a 100 com 700 jogos: 200 jogos dão ln(200) ÷ ln(700) = 80,9.
    expect(doModo.pontos).toBeCloseTo(8.3217, 3);
    expect(doModo.conta).toContain("200 jogos");
  });

  it("no ranking, a sinergia soma aos pontos base da Nita", () => {
    const linhasDaNita = calculateHybridScoresByMap([
      { brawler: "Nita", map: MAPA, winRate: 53, usage: 5 },
      { brawler: "Poco", map: MAPA, winRate: 50, usage: 8 },
      { brawler: "Gus", map: MAPA, winRate: 50, usage: 3 },
    ], WIN_RATE_HYBRID_WEIGHT, TOPBRAWL_SOURCE_WEIGHT, 0);
    const lista = rankDraftEntries(linhasDaNita, new Set(["Poco"]), "", "Todos", {
      dadosApi: montarDadosDoMotorApi(linhasDaNita.map((l) => l.brawler), { partidas: 0, brawlers: [], confrontos: [], sinergias: [] }),
      paresApi: paresDasDuplas,
      regrasDosPontosDaApi: REGRAS_DOS_PONTOS_DA_API,
      allyRows: [linhasDaNita.find((l) => l.brawler === "Poco")!],
      pickNumber: 3,
    });
    const nita = lista.find((e) => e.row.brawler === "Nita")!;
    expect(nita.pontosApi!.ajustes.find((a) => a.regra === "sinergia")!.pontos).toBeCloseTo(5.581, 3);
    // v202: com o Poco (mid) escolhido, a Nita também dá a lane que falta.
    expect(nita.pontosApi!.ajustes.filter((a) => a.regra === "equilibrio").map((a) => [a.rotulo, a.pontos])).toEqual([["Dá a lane que falta", 15]]);
    expect(nita.finalPoints).toBeCloseTo(nita.basePoints + 5.581 + 15, 3);
  });

  it("o painel tem a linha da sinergia (15 de fábrica)", () => {
    expect(REGRAS_DOS_PONTOS_DA_API.sinergia).toBe(15);
    const html = renderToStaticMarkup(createElement(PainelDosPontosDaApi, { regras: REGRAS_DOS_PONTOS_DA_API, onChange: () => {}, onRepor: () => {} }));
    expect(html).toContain("Sinergia");
    expect(html).toContain('id="pontos-api-sinergia"');
  });
});

/*
 * v199 — bans:
 *  - alívio: por cada brawler banido que counteia o candidato, + linha do ban
 *    (10) × a nota do counterado ÷ 100 (a mesma conta, com a porta de 55%);
 *  - ban sugerido, nos turnos de ban: pontos base + linha do counter × a nota
 *    do counter do brawler contra o que queres jogar ÷ 100. Sem brawler
 *    pretendido, a ameaça é 0. O pretendido não aparece na lista de bans.
 */
describe("v199 · bans", () => {
  const paresDosBans = criarParesDaApi({
    confrontos: [
      ...confrontos,
      { a: "COLT", b: "PIPER", jogos: 80, vitorias: 60 },
      { a: "PIPER", b: "COLT", jogos: 80, vitorias: 20 },
    ],
  });
  const naMesa = (extra: Partial<DraftRankingContext<(typeof linhas)[number]>>, bloqueados: string[] = [], regras: Partial<RegrasDosPontosDaApi> = {}) =>
    rankDraftEntries(linhas, new Set(bloqueados), "", "Todos", { ...contexto(regras, { enemyRows: [], ...extra }), paresApi: paresDosBans });

  it("banir o Shade alivia o Colt, que ele counteia (75% em 40 jogos): + 10 × 87,6 ÷ 100 = +8,76", () => {
    const colt = de(naMesa({ bannedNames: ["Shade"] }, ["Shade"]), "Colt");
    expect(colt.pontosApi!.ajustes).toEqual([expect.objectContaining({ regra: "alivioDoBan", com: "Shade", rotulo: "Ban de Shade" })]);
    expect(colt.pontosApi!.ajustes[0].pontos).toBeCloseTo(8.7554, 3);
    expect(colt.finalPoints).toBeCloseTo(BASE_DO_COLT + 8.7554, 3);
    expect(descreverAjuste(colt.pontosApi!.ajustes[0])).toBe("Ban de Shade: Shade ganhava 75.0% em 40 jogos (ajustada 64.3%) · nota 87.6 → +8.76 pontos");
  });

  it("um ban que não counteia o candidato não dá nada; a linha do ban a 0 desliga o alívio", () => {
    const lista = naMesa({ bannedNames: ["Shade"] }, ["Shade"]);
    // O Shade não ganha ao Brock (36,5%): não há alívio para o Brock.
    expect(de(lista, "Brock").pontosApi!.ajustes.filter((a) => a.pontos)).toEqual([]);
    expect(de(naMesa({ bannedNames: ["Shade"] }, ["Shade"], { ban: 0 }), "Colt").finalPoints).toBeCloseTo(BASE_DO_COLT, 10);
  });

  it("nos bans, quem counteia o brawler que queres jogar sobe: o Colt contra o Piper (75% em 80 jogos), +23,70", () => {
    const lista = naMesa({ faseDoDraft: "ban", brawlerPretendido: "Piper", pickNumber: 1, completedPickCount: 0 });
    expect(lista.map((e) => e.row.brawler)).not.toContain("Piper");
    const colt = de(lista, "Colt");
    expect(colt.pontosApi!.ajustes).toEqual([expect.objectContaining({ regra: "ameacaAoPretendido", com: "Piper", rotulo: "Ameaça a Piper" })]);
    expect(colt.pontosApi!.ajustes[0].pontos).toBeCloseTo(23.703, 3);
    expect(lista[0].row.brawler).toBe("Colt");
  });

  it("nos bans sem brawler pretendido, a lista é a dos pontos base", () => {
    const lista = naMesa({ faseDoDraft: "ban", pickNumber: 1, completedPickCount: 0 });
    for (const entrada of lista) expect(entrada.finalPoints).toBe(entrada.basePoints);
    expect(lista[0].row.brawler).toBe("Piper");
  });

  it("o painel tem a linha do alívio do ban (10 de fábrica) e o Draft passa a fase e o pretendido ao ranking", () => {
    expect(REGRAS_DOS_PONTOS_DA_API.ban).toBe(10);
    const html = renderToStaticMarkup(createElement(PainelDosPontosDaApi, { regras: REGRAS_DOS_PONTOS_DA_API, onChange: () => {}, onRepor: () => {} }));
    expect(html).toContain('id="pontos-api-ban"');
    const seletor = renderToStaticMarkup(createElement(SeletorDoPretendido, { nomes: ["Piper", "Brock"], valor: "Piper", onChange: () => {} }));
    expect(seletor).toContain("Quero jogar");
    expect(seletor).toContain('<option value="Piper" selected="">Piper</option>');
    const draft = readFileSync(resolve(process.cwd(), "client/src/pages/Draft.tsx"), "utf8");
    expect(draft).toContain("faseDoDraft: analysisDraftStep?.kind, brawlerPretendido: pretendidoApi || undefined");
    expect(draft).toContain("<SeletorDoPretendido");
  });
});

/*
 * v200 — equilíbrio da equipa (só composição, com o candidato na equipa):
 *  - com a equipa completa (dois aliados + ele), −15 se fica sem mid ou sem
 *    lane; um flex conta para as duas;
 *  - −5 por cada aliado da mesma classe;
 *  - uma só linha: 25 = estes valores, 0 desliga, 50 = o dobro.
 */
describe("v200 · equilíbrio da equipa", () => {
  const semPares = criarParesDaApi({ confrontos: [] });
  const equilibrio = (candidato: string, aliados: string[], regras: Partial<RegrasDosPontosDaApi> = {}, fase?: "ban" | "pick") =>
    ajustesDaApi({ candidato, aliados, inimigos: [], fase, pares: semPares, regras: { ...REGRAS_DOS_PONTOS_DA_API, ...regras }, papelDe: inferDraftRole, classeDe: getBrawlerClass })
      .filter((ajuste) => ajuste.regra === "equilibrio");
  const soma = (ajustes: { pontos: number }[]) => ajustes.reduce((total, ajuste) => total + ajuste.pontos, 0);

  it("Piper e Brock escolhidos (mid, Artilheiros): a Mandy deixa a equipa sem lane e repete a classe duas vezes, −25", () => {
    const mandy = equilibrio("Mandy", ["Piper", "Brock"]);
    expect(mandy).toEqual([
      expect.objectContaining({ rotulo: "Equipa sem lane", pontos: -15 }),
      expect.objectContaining({ rotulo: "Classe repetida: Artilheiro", pontos: -10 }),
    ]);
    expect(descreverAjuste(mandy[0])).toBe("Equipa sem lane: com Mandy, a equipa fica Mid, Mid, Mid (um flex contaria para as duas) → −15.00 pontos");
    expect(descreverAjuste(mandy[1])).toBe("Classe repetida: Artilheiro: 2 aliados da mesma classe (Piper, Brock) → −10.00 pontos");
  });

  it("o Bull (lane, Tank) e o Colt (flex) dão a lane que falta: +15; o Gus (mid, Suporte) só perde a lane", () => {
    expect(equilibrio("Bull", ["Piper", "Brock"])).toEqual([expect.objectContaining({ rotulo: "Dá a lane que falta", pontos: 15 })]);
    expect(equilibrio("Colt", ["Piper", "Brock"])).toEqual([expect.objectContaining({ rotulo: "Dá a lane que falta", pontos: 15 })]);
    expect(soma(equilibrio("Gus", ["Piper", "Brock"]))).toBe(-15);
  });

  it("Bull e Edgar escolhidos (lanes): o Frank deixa a equipa sem mid e repete o Tank, −20", () => {
    expect(equilibrio("Frank", ["Bull", "Edgar"]).map((a) => [a.rotulo, a.pontos])).toEqual([["Equipa sem mid", -15], ["Classe repetida: Tank", -5]]);
  });

  it("com a equipa por completar, só conta a classe repetida", () => {
    expect(equilibrio("Mandy", ["Piper"]).map((a) => [a.rotulo, a.pontos])).toEqual([["Classe repetida: Artilheiro", -5]]);
    expect(equilibrio("Bull", [])).toEqual([]);
  });

  it("a linha: 0 desliga, 50 dobra; nos bans o equilíbrio não conta", () => {
    expect(equilibrio("Mandy", ["Piper", "Brock"], { equilibrio: 0 })).toEqual([]);
    expect(soma(equilibrio("Mandy", ["Piper", "Brock"], { equilibrio: 50 }))).toBe(-50);
    expect(equilibrio("Mandy", ["Piper", "Brock"], {}, "ban")).toEqual([]);
    expect(REGRAS_DOS_PONTOS_DA_API.equilibrio).toBe(25);
  });

  it("no ranking, o equilíbrio tira aos pontos base, e o painel tem a linha dele", () => {
    const equipa = calculateHybridScoresByMap(["Piper", "Brock", "Mandy", "Bull", "Colt"].map((brawler, i) => ({ brawler, map: MAPA, winRate: 50 + i, usage: 5 + i })), WIN_RATE_HYBRID_WEIGHT, TOPBRAWL_SOURCE_WEIGHT, 0);
    const lista = rankDraftEntries(equipa, new Set(["Piper", "Brock"]), "", "Todos", {
      dadosApi: montarDadosDoMotorApi(equipa.map((l) => l.brawler), { partidas: 0, brawlers: [], confrontos: [], sinergias: [] }),
      paresApi: semPares,
      regrasDosPontosDaApi: REGRAS_DOS_PONTOS_DA_API,
      allyRows: equipa.filter((l) => l.brawler === "Piper" || l.brawler === "Brock"),
      pickNumber: 5,
    });
    const mandy = lista.find((e) => e.row.brawler === "Mandy")!;
    expect(mandy.finalPoints).toBeCloseTo(mandy.basePoints - 25, 10);
    const bull = lista.find((e) => e.row.brawler === "Bull")!;
    expect(bull.finalPoints).toBeCloseTo(bull.basePoints + 15, 10);
    const html = renderToStaticMarkup(createElement(PainelDosPontosDaApi, { regras: REGRAS_DOS_PONTOS_DA_API, onChange: () => {}, onRepor: () => {} }));
    expect(html).toContain('id="pontos-api-equilibrio"');
  });
});

/*
 * v201 — com a porta desligada, um par conta pela soma dos dois lados.
 *
 * O dono do site viu no cartão do Mortis «Counter contra Rico +15,48» e
 * «Counterado por Rico −6,02», e no do Rico um «Counter contra Mortis +6,02»
 * com o Rico a perder 59,4% dos jogos. O uso (os jogos do par) é o mesmo nos
 * dois sentidos: não diz quem ganha, por isso anula-se, e o par fica numa
 * linha só com a soma (15,48 − 6,02 = 9,46). Os bans e a ameaça ao pick
 * seguem o mesmo critério: só conta o que o outro ganha a mais.
 * Com a porta ligada nada muda: só um dos lados pode passar os 55%.
 */
describe("v201 · porta desligada: uma linha por par, com a soma", () => {
  const paresDoModo = criarParesDaApi({
    confrontos: [],
    priorModo: {
      brawlers: [],
      sinergias: [],
      confrontos: [
        { a: "MORTIS", b: "RICO", jogos: 192, vitorias: 114 },
        { a: "RICO", b: "MORTIS", jogos: 192, vitorias: 78 },
      ],
    },
  });
  const cartao = (candidato: string, inimigo: string, portaDoCounter: boolean) =>
    ajustesDaApi({ candidato, inimigos: [inimigo], pares: paresDoModo, regras: { ...REGRAS_DOS_PONTOS_DA_API, fonte: "modo", portaDoCounter } });

  it("Mortis contra Rico (59,4% em 192 jogos do modo): +15,48 − 6,02 = +9,46, numa linha", () => {
    const mortis = cartao("Mortis", "Rico", false);
    expect(mortis).toHaveLength(1);
    expect(mortis[0]).toMatchObject({ regra: "counter", com: "Rico", rotulo: "Counter contra Rico" });
    expect(mortis[0].pontos).toBeCloseTo(9.4595, 4);
    expect(descreverAjuste(mortis[0])).toBe("Counter contra Rico: 59.4% em 192 jogos (ajustada 58.1%) · soma do counter (+15.48) e do counterado (−6.02) → +9.46 pontos");
  });

  it("do lado do Rico, o espelho: −9,46, sem um «counter» a favor de quem perde", () => {
    const rico = cartao("Rico", "Mortis", false);
    expect(rico).toHaveLength(1);
    expect(rico[0]).toMatchObject({ regra: "counterado", com: "Mortis", rotulo: "Counterado por Mortis" });
    expect(rico[0].pontos).toBeCloseTo(-9.4595, 4);
    expect(descreverAjuste(rico[0])).toBe("Counterado por Mortis: Mortis ganha 59.4% em 192 jogos (ajustada 58.1%) · soma do counter (+6.02) e do counterado (−15.48) → −9.46 pontos");
  });

  it("com a porta ligada fica como estava: +15,48 para o Mortis e −15,48 para o Rico", () => {
    const [mortis] = cartao("Mortis", "Rico", true);
    expect(mortis).toMatchObject({ regra: "counter", rotulo: "Counter contra Rico" });
    expect(mortis.pontos).toBeCloseTo(15.4785, 4);
    const rico = cartao("Rico", "Mortis", true);
    expect(rico).toHaveLength(1);
    expect(rico[0]).toMatchObject({ regra: "counterado", rotulo: "Counterado por Mortis" });
    expect(rico[0].pontos).toBeCloseTo(-15.4785, 4);
  });

  it("um par empatado (150 de 300 no modo) diz que não conta", () => {
    const brock = de(ranking({ fonte: "modo", portaDoCounter: false }), "Brock");
    expect(brock.finalPoints).toBeCloseTo(BASE_DO_BROCK, 10);
    expect(brock.pontosApi!.ajustes).toEqual([expect.objectContaining({ regra: "counter", com: "Shade", rotulo: "Contra Shade", pontos: 0 })]);
    expect(brock.pontosApi!.ajustes[0].conta).toContain("empata, não conta");
  });

  const paresDosBans = criarParesDaApi({
    confrontos: [
      ...confrontos,
      { a: "COLT", b: "PIPER", jogos: 80, vitorias: 60 },
      { a: "PIPER", b: "COLT", jogos: 80, vitorias: 20 },
    ],
  });
  const naMesa = (extra: Partial<DraftRankingContext<(typeof linhas)[number]>>, bloqueados: string[], regras: Partial<RegrasDosPontosDaApi>) =>
    rankDraftEntries(linhas, new Set(bloqueados), "", "Todos", { ...contexto(regras, { enemyRows: [], ...extra }), paresApi: paresDosBans });

  it("bans sem a porta: o Shade banido alivia o Colt só pelo que ganha a mais, + 10 × 0,7 × 95,2 ÷ 100 = +6,67", () => {
    const colt = de(naMesa({ bannedNames: ["Shade"] }, ["Shade"], { portaDoCounter: false }), "Colt");
    expect(colt.pontosApi!.ajustes).toEqual([expect.objectContaining({ regra: "alivioDoBan", com: "Shade" })]);
    expect(colt.pontosApi!.ajustes[0].pontos).toBeCloseTo(6.6667, 3);
    expect(descreverAjuste(colt.pontosApi!.ajustes[0])).toBe("Ban de Shade: Shade ganhava 75.0% em 40 jogos (ajustada 64.3%) · nota 87.6, menos a de Colt contra ele (20.9) → +6.67 pontos");
  });

  it("bans sem a porta: banir quem perde contra o candidato não alivia nada (o Shade perde 63,5% contra o Brock)", () => {
    const brock = de(naMesa({ bannedNames: ["Shade"] }, ["Shade"], { portaDoCounter: false }), "Brock");
    expect(brock.pontosApi!.ajustes.filter((a) => a.pontos)).toEqual([]);
    expect(brock.finalPoints).toBeCloseTo(BASE_DO_BROCK, 10);
  });

  it("ameaça ao pick sem a porta: o Colt contra o Piper (75% em 80 jogos) vale + 25 × 0,7 × 100 ÷ 100 = +17,50", () => {
    const colt = de(naMesa({ faseDoDraft: "ban", brawlerPretendido: "Piper", pickNumber: 1, completedPickCount: 0 }, [], { portaDoCounter: false }), "Colt");
    expect(colt.pontosApi!.ajustes).toEqual([expect.objectContaining({ regra: "ameacaAoPretendido", com: "Piper" })]);
    expect(colt.pontosApi!.ajustes[0].pontos).toBeCloseTo(17.5, 3);
    // Quem perde contra o Piper não o ameaça, mesmo com muitos jogos: o Shade (47,5% em 1.922).
    const shade = naMesa({ faseDoDraft: "ban", brawlerPretendido: "Piper", pickNumber: 1, completedPickCount: 0 }, [], { portaDoCounter: false }).find((e) => e.row.brawler === "Shade")!;
    expect(shade.finalPoints).toBe(shade.basePoints);
  });

  it("o painel explica a porta desligada como a soma dos dois lados, sem dizer que o uso soma sempre", () => {
    const html = renderToStaticMarkup(createElement(PainelDosPontosDaApi, { regras: REGRAS_DOS_PONTOS_DA_API, onChange: () => {}, onRepor: () => {} }));
    expect(html).toContain("anula-se");
    expect(html).not.toContain("soma sempre");
    const botao = renderToStaticMarkup(createElement(InterruptoresDosPares, { regras: { ...REGRAS_DOS_PONTOS_DA_API, portaDoCounter: false }, onChange: () => {} }));
    expect(botao).toContain("diferença das vitórias");
    expect(botao).not.toContain("pouca vitória");
  });
});

/*
 * v202 — o equilíbrio também dá pontos: com um aliado ou mais já escolhido,
 * se a equipa ainda não tem mid, um mid ou um flex ganha +15; se não tem lane,
 * uma lane ou um flex ganha +15. Usa a mesma linha (25 = ×1). Os descontos da
 * v200 ficam como estavam.
 */
describe("v202 · o equilíbrio dá pontos a quem preenche o que falta", () => {
  const semPares = criarParesDaApi({ confrontos: [] });
  const equilibrio = (candidato: string, aliados: string[], regras: Partial<RegrasDosPontosDaApi> = {}) =>
    ajustesDaApi({ candidato, aliados, inimigos: [], pares: semPares, regras: { ...REGRAS_DOS_PONTOS_DA_API, ...regras }, papelDe: inferDraftRole, classeDe: getBrawlerClass })
      .filter((ajuste) => ajuste.regra === "equilibrio");

  it("com o Bull (lane) escolhido, falta o mid: o Piper (mid) e o Colt (flex) ganham +15, o Edgar (lane) não", () => {
    const piper = equilibrio("Piper", ["Bull"]);
    expect(piper).toEqual([expect.objectContaining({ regra: "equilibrio", com: "falta-mid", rotulo: "Dá o mid que falta", pontos: 15 })]);
    expect(descreverAjuste(piper[0])).toBe("Dá o mid que falta: a equipa tem Lane (Bull) e ainda não tem mid → +15.00 pontos");
    expect(equilibrio("Colt", ["Bull"])).toEqual([expect.objectContaining({ rotulo: "Dá o mid que falta", pontos: 15 })]);
    expect(equilibrio("Edgar", ["Bull"]).filter((a) => a.pontos > 0)).toEqual([]);
  });

  it("com o Piper (mid) escolhido, falta a lane: o Bull e o Colt ganham +15, a Mandy (mid) não", () => {
    expect(equilibrio("Bull", ["Piper"])).toEqual([expect.objectContaining({ com: "falta-lane", rotulo: "Dá a lane que falta", pontos: 15 })]);
    expect(equilibrio("Colt", ["Piper"])).toEqual([expect.objectContaining({ rotulo: "Dá a lane que falta", pontos: 15 })]);
    expect(equilibrio("Mandy", ["Piper"]).filter((a) => a.pontos > 0)).toEqual([]);
  });

  it("um flex aliado conta para as duas: nada falta; sem aliados também não há bónus", () => {
    expect(equilibrio("Piper", ["Colt"]).filter((a) => a.pontos > 0)).toEqual([]);
    expect(equilibrio("Bull", ["Colt"]).filter((a) => a.pontos > 0)).toEqual([]);
    expect(equilibrio("Piper", [])).toEqual([]);
  });

  it("a mesma linha: 0 desliga, 50 dobra", () => {
    expect(equilibrio("Piper", ["Bull"], { equilibrio: 0 })).toEqual([]);
    expect(equilibrio("Piper", ["Bull"], { equilibrio: 50 })[0].pontos).toBe(30);
  });

  it("o painel diz que o equilíbrio também dá pontos", () => {
    const html = renderToStaticMarkup(createElement(PainelDosPontosDaApi, { regras: REGRAS_DOS_PONTOS_DA_API, onChange: () => {}, onRepor: () => {} }));
    expect(html).toContain("+15 a quem dá o mid ou a lane que falta");
  });
});
