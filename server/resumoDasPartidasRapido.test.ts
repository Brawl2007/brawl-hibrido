import { describe, expect, it } from "vitest";
import { calcularPesoPartidaObservada, pesoDaPartidaNoInstante } from "@shared/idadeDosDados";
import {
  criarResumoDasPartidas,
  type ContagemDeBrawler,
  type ContagemDeConfronto,
  type ContagemDeEquipa,
  type ContagemDeSinergia,
  type ContagemPonderada,
  type PartidaObservada,
  type ResumoDasPartidas,
} from "@shared/partidasObservadas";

/**
 * O cálculo da página «Partidas» foi reescrito para gastar menos CPU (v195) e
 * tem de dar EXATAMENTE o mesmo: mesmas entradas, pela mesma ordem, com os
 * mesmos números até ao último bit. A referência abaixo é a versão anterior,
 * copiada sem mudar uma linha (só o nome), e as duas comparam-se em partidas
 * geradas ao acaso — com equipas incompletas, brawlers repetidos dos dois
 * lados, datas inválidas e campos em falta.
 */

/* ---------- referência: a versão anterior, intacta ---------- */
function somarDeReferencia<T extends ContagemPonderada & { jogos: number; vitorias: number }>(mapa: Map<string, T>, chave: string, criar: () => T, ganhou: boolean, peso?: number) {
  let atual = mapa.get(chave);
  if (!atual) {
    atual = criar();
    mapa.set(chave, atual);
  }
  if (peso !== undefined) {
    atual.jogosPonderados = (atual.jogosPonderados ?? 0) + peso;
    atual.vitoriasPonderadas = (atual.vitoriasPonderadas ?? 0) + (ganhou ? peso : 0);
  }
  atual.jogos += 1;
  if (ganhou) atual.vitorias += 1;
}

/**
 * `escopo` diz o que se conta:
 *  - "tudo" (por omissão): brawlers, confrontos, duplas e trios, e as mesmas contas por modo;
 *  - "unico": o mesmo, sem a segunda cópia por modo (para um mapa ou um modo já filtrados);
 *  - "brawlers": só as contagens por brawler, por modo e por mapa (a secção Mapas).
 */
function criarResumoDeReferencia(opcoes: { ponderar?: boolean; agoraMs?: number; escopo?: "tudo" | "unico" | "brawlers" } = {}) {
  const agoraMs = opcoes.agoraMs ?? Date.now();
  const escopo = opcoes.escopo ?? "tudo";
  const comPares = escopo !== "brawlers";
  const porModoDosPares = opcoes.ponderar && escopo === "tudo";
  let totalPonderado = 0;
  const partidasPonderadasPorMapa: Record<string, number> = {};
  const confrontosPorModo = new Map<string, Map<string, ContagemDeConfronto>>();
  const sinergiasPorModo = new Map<string, Map<string, ContagemDeSinergia>>();
  const equipasPorModo = new Map<string, Map<string, ContagemDeEquipa>>();
  const paresDoModo = <T,>(onde: Map<string, Map<string, T>>, modo: string) => {
    if (!onde.has(modo)) onde.set(modo, new Map());
    return onde.get(modo)!;
  };
  let total = 0;
  const brawlers = new Map<string, ContagemDeBrawler>();
  const confrontos = new Map<string, ContagemDeConfronto>();
  const equipas = new Map<string, ContagemDeEquipa>();
  const sinergias = new Map<string, ContagemDeSinergia>();
  const porModo = new Map<string, Map<string, ContagemDeBrawler>>();
  const porMapa = new Map<string, Map<string, ContagemDeBrawler>>();
  const grupo = (onde: Map<string, Map<string, ContagemDeBrawler>>, chave: string) => {
    let lista = onde.get(chave);
    if (!lista) {
      lista = new Map();
      onde.set(chave, lista);
    }
    return lista;
  };

  function acrescentar(partidas: readonly PartidaObservada[]) {
    for (const partida of partidas) {
      total += 1;
      const peso = opcoes.ponderar ? calcularPesoPartidaObservada({
        battleTimeIso: partida.battleTimeIso ?? "",
        eloMedioRank: partida.eloMedioRank ?? "abaixo",
        todosNivel11: partida.todosNivel11 === true,
      }, agoraMs) : undefined;
      totalPonderado += peso ?? 0;
      partidasPonderadasPorMapa[partida.mapId] = (partidasPonderadasPorMapa[partida.mapId] ?? 0) + (peso ?? 0);
      const doModo = grupo(porModo, partida.mode);
      const doMapa = grupo(porMapa, partida.mapId);
      for (const [equipa, adversarios, ganhou] of [
        [partida.vencedores, partida.derrotados, true],
        [partida.derrotados, partida.vencedores, false],
      ] as const) {
        const membros = Array.from(new Set(equipa)).sort();
        for (const brawler of membros) {
          somarDeReferencia(brawlers, brawler, () => ({ brawler, jogos: 0, vitorias: 0 }), ganhou, peso);
          somarDeReferencia(doModo, brawler, () => ({ brawler, jogos: 0, vitorias: 0 }), ganhou, peso);
          somarDeReferencia(doMapa, brawler, () => ({ brawler, jogos: 0, vitorias: 0 }), ganhou, peso);
          if (comPares) for (const adversario of new Set(adversarios)) {
            if (adversario === brawler) continue;
            somarDeReferencia(confrontos, `${brawler}\u0000${adversario}`, () => ({ a: brawler, b: adversario, jogos: 0, vitorias: 0 }), ganhou, peso);
            if (porModoDosPares) somarDeReferencia(paresDoModo(confrontosPorModo, partida.mode), `${brawler}\u0000${adversario}`, () => ({ a: brawler, b: adversario, jogos: 0, vitorias: 0 }), ganhou, peso);
          }
        }
        if (comPares) for (let i = 0; i < membros.length; i += 1) {
          for (let j = i + 1; j < membros.length; j += 1) {
            somarDeReferencia(sinergias, `${membros[i]}\u0000${membros[j]}`, () => ({ a: membros[i], b: membros[j], jogos: 0, vitorias: 0 }), ganhou, peso);
            if (porModoDosPares) somarDeReferencia(paresDoModo(sinergiasPorModo, partida.mode), `${membros[i]}\u0000${membros[j]}`, () => ({ a: membros[i], b: membros[j], jogos: 0, vitorias: 0 }), ganhou, peso);
          }
        }
        if (comPares && membros.length) somarDeReferencia(equipas, membros.join("\u0000"), () => ({ membros, jogos: 0, vitorias: 0 }), ganhou, peso);
        if (porModoDosPares && membros.length) somarDeReferencia(paresDoModo(equipasPorModo, partida.mode), membros.join("\u0000"), () => ({ membros, jogos: 0, vitorias: 0 }), ganhou, peso);
      }
    }

  }

  function terminar(): ResumoDasPartidas {
    const porJogos = <T extends { jogos: number; vitorias: number }>(lista: T[]) =>
      lista.sort((x, y) => y.jogos - x.jogos || y.vitorias - x.vitorias);
    return {
      partidas: total,
      ...(opcoes.ponderar ? {
        partidasPonderadas: totalPonderado,
        partidasPonderadasPorMapa,
      } : {}),
      ...(porModoDosPares ? {
        confrontosPorModo: Object.fromEntries([...confrontosPorModo].map(([modo, lista]) => [modo, [...lista.values()]])),
        sinergiasPorModo: Object.fromEntries([...sinergiasPorModo].map(([modo, lista]) => [modo, [...lista.values()]])),
        equipasPorModo: Object.fromEntries([...equipasPorModo].map(([modo, lista]) => [modo, [...lista.values()]])),
      } : {}),
      brawlers: porJogos(Array.from(brawlers.values())),
      brawlersPorModo: Object.fromEntries(Array.from(porModo, ([modo, lista]) => [modo, porJogos(Array.from(lista.values()))])),
      brawlersPorMapa: Object.fromEntries(Array.from(porMapa, ([mapa, lista]) => [mapa, porJogos(Array.from(lista.values()))])),
      confrontos: porJogos(Array.from(confrontos.values())),
      equipas: porJogos(Array.from(equipas.values())),
      sinergias: porJogos(Array.from(sinergias.values())),
    };
  }
  return { acrescentar, terminar };
}


/* ---------- partidas ao acaso, sempre as mesmas (semente fixa) ---------- */

function gerador(semente: number) {
  let estado = semente >>> 0;
  return () => {
    estado = (estado + 0x6d2b79f5) >>> 0;
    let t = estado;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const NOMES = ["SHELLY", "COLT", "BULL", "BROCK", "RICO", "SPIKE", "BARLEY", "JESSIE", "NITA", "DYNAMIKE", "EL PRIMO", "MORTIS", "CROW", "POCO", "BO", "PIPER", "PAM", "TARA", "DARRYL", "PENNY", "8-BIT", "MR. P", "LOLA", "JANET", "R-T", "Ç-ACENTO", "名字"];
const MODOS = ["gemGrab", "brawlBall", "heist", "bounty", "hotZone", "knockout"];
const ELOS = ["mitico", "lendario", "mestre", "abaixo", undefined] as const;
const AGORA = Date.parse("2026-11-29T12:00:00Z");

function partidasAoAcaso(quantas: number, semente: number, comoMs = false): PartidaObservada[] {
  const r = gerador(semente);
  const nome = () => NOMES[Math.floor(Math.pow(r(), 1.6) * NOMES.length)];
  const equipa = () => {
    const tamanho = r() < 0.9 ? 3 : Math.floor(r() * 5); // 0 a 4, às vezes com repetidos
    return Array.from({ length: tamanho }, nome);
  };
  return Array.from({ length: quantas }, () => {
    const dataMs = AGORA - Math.floor(r() * 35 * 86_400) * 1000;
    const data = r() < 0.03 ? "não é uma data" : r() < 0.03 ? undefined : new Date(dataMs).toISOString();
    const partida: PartidaObservada = {
      mapId: String(15000000 + Math.floor(r() * 9)),
      mode: MODOS[Math.floor(r() * MODOS.length)],
      vencedores: equipa(),
      derrotados: equipa(),
      eloMedioRank: ELOS[Math.floor(r() * ELOS.length)],
      todosNivel11: r() < 0.1 ? undefined : r() < 0.6,
    };
    if (comoMs && data !== undefined && data !== "não é uma data") partida.battleTimeMs = dataMs;
    else partida.battleTimeIso = data;
    return partida;
  });
}

function emLotes(partidas: readonly PartidaObservada[], lote: number) {
  const lotes: PartidaObservada[][] = [];
  for (let i = 0; i < partidas.length; i += lote) lotes.push(partidas.slice(i, i + lote));
  return lotes;
}

describe("o cálculo rápido da página Partidas dá o mesmo que o anterior", () => {
  const casos = [
    { escopo: "tudo" as const, ponderar: true },
    { escopo: "tudo" as const, ponderar: false },
    { escopo: "tudo" as const, ponderar: undefined },
    { escopo: "unico" as const, ponderar: true },
    { escopo: "brawlers" as const, ponderar: true },
    { escopo: undefined, ponderar: true },
  ];
  for (const caso of casos) {
    it(`escopo ${caso.escopo ?? "(omisso)"}, ponderar ${String(caso.ponderar)}`, () => {
      const partidas = partidasAoAcaso(4000, 7);
      const antes = criarResumoDeReferencia({ ...caso, agoraMs: AGORA });
      const depois = criarResumoDasPartidas({ ...caso, agoraMs: AGORA });
      for (const lote of emLotes(partidas, 333)) {
        antes.acrescentar(lote);
        depois.acrescentar(lote);
      }
      const a = antes.terminar();
      const b = depois.terminar();
      expect(b).toStrictEqual(a);
      // A mesma ordem das chaves e os mesmos números até ao último algarismo.
      expect(JSON.stringify(b)).toBe(JSON.stringify(a));
    });
  }

  it("o instante em milissegundos dá o mesmo peso que o texto ISO", () => {
    const comTexto = partidasAoAcaso(3000, 11, false);
    const comMs = partidasAoAcaso(3000, 11, true);
    const antes = criarResumoDeReferencia({ ponderar: true, agoraMs: AGORA });
    const depois = criarResumoDasPartidas({ ponderar: true, agoraMs: AGORA });
    antes.acrescentar(comTexto);
    depois.acrescentar(comMs);
    expect(JSON.stringify(depois.terminar())).toBe(JSON.stringify(antes.terminar()));
  });

  it("o peso pelo instante é o peso de sempre, ao bit", () => {
    const r = gerador(3);
    for (let i = 0; i < 2000; i += 1) {
      const ms = AGORA - Math.floor(r() * 40 * 86_400_000);
      const elo = (["mitico", "lendario", "mestre", "abaixo"] as const)[i % 4];
      const nivel = i % 3 === 0;
      expect(pesoDaPartidaNoInstante(ms, elo, nivel, AGORA)).toBe(calcularPesoPartidaObservada({ battleTimeIso: new Date(ms).toISOString(), eloMedioRank: elo, todosNivel11: nivel }, AGORA));
    }
    expect(pesoDaPartidaNoInstante(Number.NaN, "mestre", true, AGORA)).toBe(0);
  });

  it("partidas sem equipas não criam grupos de pares vazios por modo", () => {
    const vazias: PartidaObservada[] = [{ mapId: "1", mode: "heist", vencedores: [], derrotados: [], battleTimeIso: new Date(AGORA).toISOString() }];
    const antes = criarResumoDeReferencia({ ponderar: true, agoraMs: AGORA });
    const depois = criarResumoDasPartidas({ ponderar: true, agoraMs: AGORA });
    antes.acrescentar(vazias);
    depois.acrescentar(vazias);
    expect(JSON.stringify(depois.terminar())).toBe(JSON.stringify(antes.terminar()));
    expect(depois.terminar().confrontosPorModo).toEqual({});
  });
});
