import { getCounterProfile, calculateDraftSignal } from "../shared/draft";
import { getMatchupValue } from "../shared/counterMatchupValue";
import { setCounterSyncSnapshot } from "../shared/counterSourceRelations";
import { describe, expect, it } from "vitest";
import { combinarVitoriaEUso } from "../shared/adequacaoAoMapa";
import {
  aplicarFiltroRuido,
  calcularDeltaCounterPuro,
  calcularDeltaSinergiaPura,
  calcularDeltaSinergiaTripla,
  calcularMelhoresLanes3v3,
  calcularPesoPartidaObservada,
  calcularWinRateBayesiano,
  logit,
  sigmoid,
  type ConfrontoObservado,
  type EstatisticasApiMapa,
  type PerfilTaticoBrawler,
} from "../shared/motorApiPerfeito";
import { criarResumoDasPartidas } from "../shared/partidasObservadas";
import { montarDadosDoMotorApi } from "../shared/observedMatchupMatrix";
import { rankDraftEntries, perfisTaticosDoDraft } from "../shared/draft";
import {
  redistribuirPesosPL,
  PESOS_PL_PRODIGY,
  penalidadeBravosDisponiveis,
} from "../shared/motoresDoDraft";
import {
  defaultDraftRuleSettings,
  getStarPlayerPickWeight,
} from "../shared/draftRules";

/*
 * v196: o núcleo do motor da API saiu (ver `shared/motorApiPerfeito.ts`). Ficam
 * os testes dos blocos que continuam: o peso das partidas, as contas bayesianas
 * dos pares, as lanes, a agregação das partidas e a ligação ao Draft.
 */
const agora = Date.parse("2026-10-22T12:00:00Z");
const stats = (id: string, uso = 0.1, wr = 0.5): EstatisticasApiMapa => ({
  brawlerId: id,
  jogosMapa: 1000,
  vitoriasMapa: wr * 1000,
  jogosModo: 2000,
  vitoriasModo: wr * 2000,
  taxaUsoMapa: uso,
});
const par = (wins: number, n = 1000): ConfrontoObservado => ({
  jogosMapa: n,
  vitoriasA: wins * n,
  jogosModo: n * 2,
  vitoriasAModo: wins * n * 2,
});
const perfil = (
  id: string,
  classe: PerfilTaticoBrawler["classe"] = "damage"
): PerfilTaticoBrawler => ({ id, role: "flex", classe, isAntiTank: true });

describe("o uso na nota do mapa (combinarVitoriaEUso)", () => {
  it("mantém o uso neutro na média e limita sua amplitude sem perder a progressão", () => {
    const sinal = (uso: number) => combinarVitoriaEUso(0, uso, 0.7).sinalUso;
    expect(sinal(1)).toBe(0);
    expect(sinal(0)).toBeGreaterThanOrEqual(-0.35);
    expect(sinal(100)).toBeLessThanOrEqual(0.35);
    expect(sinal(1.5)).toBeGreaterThan(0);
    expect(sinal(4)).toBeGreaterThan(sinal(1.5));
    expect(sinal(1 / 4)).toBeCloseTo(-sinal(4));
  });

  it.each([
    [0.58, 1.5, 0.499, 4],
    [0.6, 1.4, 0.48, 4.5],
  ])(
    "no primeiro pick, WR %s com uso %s supera WR %s com uso %s",
    (boa, usoBom, fraca, usoAlto) => {
      const vitoria = 0.7;
      const forte = combinarVitoriaEUso(logit(boa), usoBom, vitoria);
      const popular = combinarVitoriaEUso(logit(fraca), usoAlto, vitoria);
      expect(forte.combinado).toBeGreaterThan(popular.combinado);
      // Nem o maior sinal de uso pode inverter esse caso de vitória negativa.
      expect(forte.combinado).toBeGreaterThan(
        combinarVitoriaEUso(logit(fraca), 100, vitoria).combinado
      );
    }
  );
});

describe("blocos bayesianos do modo API", () => {
  it("pondera elo, nível e meia-vida; nunca dá peso a datas inválidas", () => {
    const p = {
      battleTimeIso: new Date(agora).toISOString(),
      eloMedioRank: "mestre" as const,
      todosNivel11: true,
    };
    expect(calcularPesoPartidaObservada(p, agora)).toBe(3);
    expect(
      calcularPesoPartidaObservada({ ...p, todosNivel11: false }, agora)
    ).toBeCloseTo(0.45);
    expect(
      calcularPesoPartidaObservada({ ...p, eloMedioRank: "lendario" }, agora)
    ).toBe(1.8);
    expect(
      calcularPesoPartidaObservada({ ...p, eloMedioRank: "mitico" }, agora)
    ).toBe(1);
    expect(
      calcularPesoPartidaObservada({ ...p, eloMedioRank: "abaixo" }, agora)
    ).toBe(0.35);
    expect(
      calcularPesoPartidaObservada(
        { ...p, battleTimeIso: new Date(agora - 14 * 86400000).toISOString() },
        agora
      )
    ).toBe(1.5);
    expect(
      calcularPesoPartidaObservada({ ...p, battleTimeIso: "inválida" }, agora)
    ).toBe(0);
  });
  it("ancora a força no mapa e mantém probabilidades finitas", () => {
    expect(
      calcularWinRateBayesiano({
        ...stats("A"),
        jogosMapa: 0,
        vitoriasMapa: 0,
        jogosModo: 0,
        vitoriasModo: 0,
      })
    ).toBe(0.43);
    const s = {
      ...stats("A"),
      jogosModo: 100,
      vitoriasModo: 70,
      jogosMapa: 5,
      vitoriasMapa: 5,
    };
    expect(calcularWinRateBayesiano(s)).toBeCloseTo(
      (5 + 30 * .43) / 35
    );
    expect(logit(0)).toBeCloseTo(Math.log(0.02 / 0.98));
    expect(sigmoid(logit(0.6))).toBeCloseTo(0.6);
  });
  it("preserva o sinal de pares pequenos e tira a força individual do confronto", () => {
    expect(calcularDeltaCounterPuro(0, 0, undefined)).toBe(0);
    expect(calcularDeltaCounterPuro(0, 0, par(1, 3))).toBeGreaterThan(.1);
    expect(calcularDeltaCounterPuro(0, 0, par(0.8, 20))).toBeLessThan(
      calcularDeltaCounterPuro(0, 0, par(0.8))
    );
    const a = logit(0.65),
      b = logit(0.5);
    expect(calcularDeltaCounterPuro(a, b, par(sigmoid(a - b)))).toBe(0);
    expect(aplicarFiltroRuido(0.009)).toBe(0);
  });
  it("não paga sinergia de força individual e aplica a trava anti-carona", () => {
    expect(
      calcularDeltaSinergiaPura(
        logit(0.6),
        logit(0.7),
        par(sigmoid(logit(0.6) + logit(0.7)))
      )
    ).toBe(0);
    const forte = calcularDeltaSinergiaPura(0, 0, par(0.8));
    const fraco = calcularDeltaSinergiaPura(-0.2, 0.2, par(0.8));
    expect(fraco).toBeCloseTo(forte * 0.2);
    expect(calcularDeltaSinergiaTripla([0, 0, 0], [0, 0, 0], par(1, 2))).toBeGreaterThan(0);
  });
  it("atribui três lanes únicas com o Mid correto", () => {
    const ids = ["A", "B", "C", "X", "Y", "Z"];
    const estatisticasMapa = Object.fromEntries(ids.map(id => [id, stats(id)]));
    const perfis = Object.fromEntries(
      ids.map(id => [
        id,
        {
          ...perfil(id),
          role: id === "C" ? ("mid" as const) : ("side" as const),
        },
      ])
    );
    const lanes = calcularMelhoresLanes3v3({
      aliadosIds: ids.slice(0, 3),
      inimigosIds: ids.slice(3),
      estatisticasMapa,
      obterConfronto: (a, b) =>
        (a === "A" && b === "Y") ||
        (a === "B" && b === "Z") ||
        (a === "C" && b === "X")
          ? par(0.8)
          : par(0.5),
      perfisTaticos: perfis,
    });
    expect(new Set(lanes.map(l => l.inimigoId)).size).toBe(3);
    expect(lanes.find(l => l.posicaoSugerida === "Mid")?.aliadoId).toBe("C");
    expect(lanes.find(l => l.aliadoId === "A")?.inimigoId).toBe("Y");
  });
});

describe("agregação e ligação ao Draft", () => {
  it("preserva contagens, pesa por qualidade e usa priors por modo sem misturar mapas", () => {
    const resumo = criarResumoDasPartidas({ ponderar: true, agoraMs: agora });
    resumo.acrescentar([
      {
        mapId: "1",
        mode: "heist",
        vencedores: ["Colt", "Colette", "Brock"],
        derrotados: ["Bull", "Jessie", "Chuck"],
        battleTimeIso: new Date(agora).toISOString(),
        eloMedioRank: "mestre",
        todosNivel11: true,
      },
      {
        mapId: "2",
        mode: "heist",
        vencedores: ["Bull"],
        derrotados: ["Colt"],
        battleTimeIso: new Date(agora - 14 * 86400000).toISOString(),
        eloMedioRank: "mitico",
        todosNivel11: false,
      },
    ]);
    const r = resumo.terminar();
    expect(r.partidas).toBe(2);
    expect(r.partidasPonderadas).toBeCloseTo(3.075);
    expect(r.brawlers.find(b => b.brawler === "Colt")).toMatchObject({
      jogos: 2,
      vitorias: 1,
      jogosPonderados: 3.075,
      vitoriasPonderadas: 3,
    });
    const modelo = montarDadosDoMotorApi(["Colt", "Bull"], {
      partidas: 1,
      partidasPonderadas: 3,
      brawlers: r.brawlersPorMapa["1"],
      confrontos: [],
      sinergias: [],
      priorModo: {
        brawlers: r.brawlersPorModo.heist,
        confrontos: r.confrontosPorModo!.heist,
        sinergias: [],
      },
    });
    expect(modelo.estatisticasMapa.Colt.jogosMapa).toBe(3);
    expect(modelo.estatisticasMapa.Colt.jogosModo).toBeCloseTo(3.075);
    expect(modelo.obterConfronto("COLT", "BULL")?.jogosModo).toBeCloseTo(3.075);
    expect(modelo.obterConfronto("Colt", "Bull")?.jogosMapa).toBe(0);
    const rows = ["Colt", "Bull"].map(brawler => ({
      brawler,
      score: 1,
      tier: "A" as const,
    }));
    const ranking = rankDraftEntries(rows, new Set(["Bull"]), "", "Todos", {
      dadosApi: modelo,
      enemyRows: [rows[1]],
      pickNumber: 6,
    });
    expect(ranking).toHaveLength(1);
    // v196: no modo API os pontos são os base (o líder do mapa vale 100), sem o motor antigo.
    expect(ranking[0].pontosApi).toEqual({ score: 1, scoreMaximo: 1, ajustes: [] });
    expect(ranking[0].finalPoints).toBe(100);
    expect(perfisTaticosDoDraft(["Colt"]).Colt.isWallbreaker).toBe(true);
  });
  it("redistribui o ban sem perder peso, aplica exposição cedo e aumenta Star Player em Roubo", () => {
    expect(redistribuirPesosPL(PESOS_PL_PRODIGY, 3)).toEqual({
      uso: 5,
      vitoria: 23,
      counter: 44,
      encaixe: 16,
      sinergia: 12,
      ban: 0,
    });
    expect(redistribuirPesosPL(PESOS_PL_PRODIGY, 2)).toEqual(PESOS_PL_PRODIGY);
    expect(penalidadeBravosDisponiveis([20, 10], 1, true)).toBe(15);
    expect(penalidadeBravosDisponiveis([20], 4, true)).toBe(0);
    expect(getStarPlayerPickWeight(1, defaultDraftRuleSettings, "heist")).toBe(
      0.18
    );
    expect(getStarPlayerPickWeight(1, defaultDraftRuleSettings, "bounty")).toBe(
      0.12
    );
  });
});

it("o Híbrido aplica o piso de 12% sem duplicar o delta e trava dois inimigos desfavoráveis", () => {
  setCounterSyncSnapshot(undefined, { allowOfflineFallback: true });
  try {
    const inimigos = getCounterProfile("Brock").counteredBy.filter((n) => { const d = getMatchupValue("Brock", n).total; return d < 0 && d > -12; }).slice(0, 2);
    expect(inimigos).toHaveLength(2);
    const row = { brawler: "Brock", score: 75, tier: "A" as const };
    const linhas = inimigos.map((brawler) => ({ ...row, brawler }));
    const contexto = { pickNumber: 1, ruleSettings: { missingMid: 0, missingSide: 0, openingLongRange: 0 } };
    const um = calculateDraftSignal(row, { ...contexto, enemyRows: linhas.slice(0, 1) });
    const dois = calculateDraftSignal(row, { ...contexto, enemyRows: linhas });
    expect(um.draftScore).toBeCloseTo(75 * .88);
    expect(dois.draftScore).toBeCloseTo(75 * (1 - .24 - .15));
  } finally { setCounterSyncSnapshot(undefined, { allowOfflineFallback: false }); }
});
