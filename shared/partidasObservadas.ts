/**
 * As contas da página «Partidas», a partir dos jogos Ranked recolhidos da API.
 *
 * POR QUE EXISTE
 *
 * A recolha guarda cada partida inteira: mapa, modo, as três escolhas de quem
 * ganhou e as três de quem perdeu. Daqui sai tudo o que a página mostra, sem
 * cortes — cada brawler, cada confronto 1 contra 1, cada equipa de três e cada
 * par de aliados, com o número de jogos ao lado para se ver o que é amostra a
 * sério e o que é acaso.
 *
 * Fica em `shared/` para ser testada sem base de dados: recebe partidas,
 * devolve contagens. A taxa de vitória calcula-se no ecrã (vitórias / jogos).
 */

import { pesoDaPartidaNoInstante } from "./idadeDosDados";

export type PartidaObservada = {
  mapId: string;
  mode: string;
  vencedores: readonly string[];
  derrotados: readonly string[];
  battleTimeIso?: string;
  /** O mesmo instante em milissegundos; quando existe, poupa ler o texto ISO (v195). */
  battleTimeMs?: number;
  eloMedioRank?: "mitico" | "lendario" | "mestre" | "abaixo";
  todosNivel11?: boolean;
};

export type ContagemPonderada = { jogosPonderados?: number; vitoriasPonderadas?: number };

export type ContagemDeBrawler = ContagemPonderada & { brawler: string; jogos: number; vitorias: number };
/** `a` contra `b`: jogos em que se enfrentaram e quantos `a` ganhou. */
export type ContagemDeConfronto = ContagemPonderada & { a: string; b: string; jogos: number; vitorias: number };
export type ContagemDeEquipa = ContagemPonderada & { membros: string[]; jogos: number; vitorias: number };
/** `a` e `b` na mesma equipa, com `a` < `b` por ordem alfabética. */
export type ContagemDeSinergia = ContagemPonderada & { a: string; b: string; jogos: number; vitorias: number };

export type ResumoDasPartidas = {
  partidas: number;
  partidasPonderadas?: number;
  partidasPonderadasPorMapa?: Record<string, number>;
  confrontosPorModo?: Record<string, ContagemDeConfronto[]>;
  sinergiasPorModo?: Record<string, ContagemDeSinergia[]>;
  equipasPorModo?: Record<string, ContagemDeEquipa[]>;
  brawlers: ContagemDeBrawler[];
  /** Os mesmos números de `brawlers`, separados por modo (para «onde ganha»). */
  brawlersPorModo: Record<string, ContagemDeBrawler[]>;
  /** E separados por mapa, pelo número do mapa (para a secção Mapas com a API ligada). */
  brawlersPorMapa: Record<string, ContagemDeBrawler[]>;
  confrontos: ContagemDeConfronto[];
  equipas: ContagemDeEquipa[];
  sinergias: ContagemDeSinergia[];
};

/** Abaixo disto, a página avisa que a percentagem ainda é pouco fiável. */
export const JOGOS_MINIMOS_FIAVEIS = 30;

/**
 * Chaves dos pares e das equipas: números em vez de texto (v195).
 *
 * Cada nome de brawler ganha um número dentro de um cálculo. Um par passa a ser
 * `a * BASE + b`, uma equipa de até três o mesmo com o tamanho à frente. Antes,
 * cada uma das ~70 contas por partida juntava dois ou três nomes num texto novo
 * e criava uma função só para o caso de a entrada faltar: medido em 60 mil
 * partidas, 3,2 s dos 3,4 s do cálculo inteiro iam nisso. Com mais de 65 mil
 * nomes (não acontece) ou equipas maiores do que três, a chave volta a texto —
 * nunca há duas entradas com a mesma chave.
 */
const BASE_DAS_CHAVES = 65_536;
type ChaveDoPar = number | string;

function chaveDoPar(a: number, b: number): ChaveDoPar {
  return a < BASE_DAS_CHAVES && b < BASE_DAS_CHAVES ? a * BASE_DAS_CHAVES + b : `${a},${b}`;
}

function chaveDaEquipa(numeros: readonly number[]): ChaveDoPar {
  if (numeros.length > 3) return numeros.join(",");
  let chave = numeros.length;
  for (const numero of numeros) {
    if (numero >= BASE_DAS_CHAVES) return numeros.join(",");
    chave = chave * BASE_DAS_CHAVES + numero;
  }
  return chave;
}

function doGrupo<K, T>(onde: Map<string, Map<K, T>>, chave: string) {
  let lista = onde.get(chave);
  if (!lista) {
    lista = new Map();
    onde.set(chave, lista);
  }
  return lista;
}

export function criarResumoDasPartidas(opcoes: { ponderar?: boolean; agoraMs?: number; escopo?: "tudo" | "unico" | "brawlers" } = {}) {
  const agoraMs = opcoes.agoraMs ?? Date.now();
  const escopo = opcoes.escopo ?? "tudo";
  const comPares = escopo !== "brawlers";
  const porModoDosPares = Boolean(opcoes.ponderar) && escopo === "tudo";
  let totalPonderado = 0;
  const partidasPonderadasPorMapa: Record<string, number> = {};
  const confrontosPorModo = new Map<string, Map<ChaveDoPar, ContagemDeConfronto>>();
  const sinergiasPorModo = new Map<string, Map<ChaveDoPar, ContagemDeSinergia>>();
  const equipasPorModo = new Map<string, Map<ChaveDoPar, ContagemDeEquipa>>();
  let total = 0;
  const numeros = new Map<string, number>();
  const numeroDe = (nome: string) => {
    let numero = numeros.get(nome);
    if (numero === undefined) {
      numero = numeros.size;
      numeros.set(nome, numero);
    }
    return numero;
  };
  const brawlers = new Map<number, ContagemDeBrawler>();
  const confrontos = new Map<ChaveDoPar, ContagemDeConfronto>();
  const equipas = new Map<ChaveDoPar, ContagemDeEquipa>();
  const sinergias = new Map<ChaveDoPar, ContagemDeSinergia>();
  const porModo = new Map<string, Map<number, ContagemDeBrawler>>();
  const porMapa = new Map<string, Map<number, ContagemDeBrawler>>();

  /**
   * Uma função por tipo de contagem, e cada contagem nasce já com todos os
   * campos: assim cada sítio do código vê sempre objetos com a mesma forma e o
   * motor de JavaScript não tem de adivinhar. Antes os campos ponderados eram
   * acrescentados à primeira soma e a mesma função somava brawlers, pares e
   * equipas — medido, era mais de metade do tempo que sobrava. A ordem dos
   * campos é a de sempre (os ponderados no fim), e 0 + peso = peso.
   */
  const ponderar = Boolean(opcoes.ponderar);
  function somarBrawler(mapa: Map<number, ContagemDeBrawler>, numero: number, brawler: string, ganhou: boolean, peso?: number) {
    let atual = mapa.get(numero);
    if (atual === undefined) {
      atual = ponderar ? { brawler, jogos: 0, vitorias: 0, jogosPonderados: 0, vitoriasPonderadas: 0 } : { brawler, jogos: 0, vitorias: 0 };
      mapa.set(numero, atual);
    }
    if (peso !== undefined) {
      atual.jogosPonderados = (atual.jogosPonderados as number) + peso;
      atual.vitoriasPonderadas = (atual.vitoriasPonderadas as number) + (ganhou ? peso : 0);
    }
    atual.jogos += 1;
    if (ganhou) atual.vitorias += 1;
  }
  function somarPar<T extends ContagemDeConfronto | ContagemDeSinergia>(mapa: Map<ChaveDoPar, T>, chave: ChaveDoPar, a: string, b: string, ganhou: boolean, peso?: number) {
    let atual = mapa.get(chave);
    if (atual === undefined) {
      atual = (ponderar ? { a, b, jogos: 0, vitorias: 0, jogosPonderados: 0, vitoriasPonderadas: 0 } : { a, b, jogos: 0, vitorias: 0 }) as T;
      mapa.set(chave, atual);
    }
    if (peso !== undefined) {
      atual.jogosPonderados = (atual.jogosPonderados as number) + peso;
      atual.vitoriasPonderadas = (atual.vitoriasPonderadas as number) + (ganhou ? peso : 0);
    }
    atual.jogos += 1;
    if (ganhou) atual.vitorias += 1;
  }
  function somarEquipa(mapa: Map<ChaveDoPar, ContagemDeEquipa>, chave: ChaveDoPar, membros: string[], ganhou: boolean, peso?: number) {
    let atual = mapa.get(chave);
    if (atual === undefined) {
      atual = ponderar ? { membros, jogos: 0, vitorias: 0, jogosPonderados: 0, vitoriasPonderadas: 0 } : { membros, jogos: 0, vitorias: 0 };
      mapa.set(chave, atual);
    }
    if (peso !== undefined) {
      atual.jogosPonderados = (atual.jogosPonderados as number) + peso;
      atual.vitoriasPonderadas = (atual.vitoriasPonderadas as number) + (ganhou ? peso : 0);
    }
    atual.jogos += 1;
    if (ganhou) atual.vitorias += 1;
  }

  function acrescentar(partidas: readonly PartidaObservada[]) {
    for (const partida of partidas) {
      total += 1;
      const peso = opcoes.ponderar ? pesoDaPartidaNoInstante(
        typeof partida.battleTimeMs === "number" ? partida.battleTimeMs : Date.parse(partida.battleTimeIso ?? ""),
        partida.eloMedioRank ?? "abaixo",
        partida.todosNivel11 === true,
        agoraMs,
      ) : undefined;
      totalPonderado += peso ?? 0;
      partidasPonderadasPorMapa[partida.mapId] = (partidasPonderadasPorMapa[partida.mapId] ?? 0) + (peso ?? 0);
      const doModo = doGrupo(porModo, partida.mode);
      const doMapa = doGrupo(porMapa, partida.mapId);
      // Os grupos por modo dos pares nascem quando têm a primeira entrada, como sempre.
      let confrontosDoModo: Map<ChaveDoPar, ContagemDeConfronto> | undefined;
      let sinergiasDoModo: Map<ChaveDoPar, ContagemDeSinergia> | undefined;
      let equipasDoModo: Map<ChaveDoPar, ContagemDeEquipa> | undefined;
      for (let lado = 0; lado < 2; lado += 1) {
        const ganhou = lado === 0;
        const equipa = ganhou ? partida.vencedores : partida.derrotados;
        const membros = Array.from(new Set(equipa)).sort();
        const numerosDosMembros = membros.map(numeroDe);
        const adversarios = comPares ? Array.from(new Set(ganhou ? partida.derrotados : partida.vencedores)) : [];
        const numerosDosAdversarios = adversarios.map(numeroDe);
        for (let i = 0; i < membros.length; i += 1) {
          const brawler = membros[i];
          const numero = numerosDosMembros[i];
          somarBrawler(brawlers, numero, brawler, ganhou, peso);
          somarBrawler(doModo, numero, brawler, ganhou, peso);
          somarBrawler(doMapa, numero, brawler, ganhou, peso);
          for (let k = 0; k < adversarios.length; k += 1) {
            const adversario = adversarios[k];
            if (adversario === brawler) continue;
            const chave = chaveDoPar(numero, numerosDosAdversarios[k]);
            somarPar(confrontos, chave, brawler, adversario, ganhou, peso);
            if (porModoDosPares) somarPar(confrontosDoModo ??= doGrupo(confrontosPorModo, partida.mode), chave, brawler, adversario, ganhou, peso);
          }
        }
        if (comPares) for (let i = 0; i < membros.length; i += 1) {
          for (let j = i + 1; j < membros.length; j += 1) {
            const chave = chaveDoPar(numerosDosMembros[i], numerosDosMembros[j]);
            somarPar(sinergias, chave, membros[i], membros[j], ganhou, peso);
            if (porModoDosPares) somarPar(sinergiasDoModo ??= doGrupo(sinergiasPorModo, partida.mode), chave, membros[i], membros[j], ganhou, peso);
          }
        }
        if (membros.length && (comPares || porModoDosPares)) {
          const chave = chaveDaEquipa(numerosDosMembros);
          if (comPares) somarEquipa(equipas, chave, membros, ganhou, peso);
          if (porModoDosPares) somarEquipa(equipasDoModo ??= doGrupo(equipasPorModo, partida.mode), chave, membros, ganhou, peso);
        }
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

export function resumirPartidas(partidas: readonly PartidaObservada[]): ResumoDasPartidas {
  const resumo = criarResumoDasPartidas();
  resumo.acrescentar(partidas);
  return resumo.terminar();
}

/** Taxa de vitória em percentagem, ou null sem jogos. */
export function taxaDeVitoria(contagem: { jogos: number; vitorias: number }) {
  return contagem.jogos > 0 ? (contagem.vitorias / contagem.jogos) * 100 : null;
}

/**
 * Taxa de uso: em quantas partidas o brawler apareceu, em percentagem. Cada
 * partida tem duas equipas, por isso um brawler aparece no máximo uma vez por
 * equipa — a conta é por partida, não por escolha.
 */
export function taxaDeUso(jogos: number, partidas: number) {
  return partidas > 0 ? (jogos / partidas) * 100 : null;
}

/** Nomes dos modos como o site os escreve, a partir do nome normalizado da API. */
export const NOMES_DOS_MODOS: Record<string, string> = {
  gemgrab: "Pique-Gema",
  brawlball: "Fute-Brawl",
  heist: "Roubo",
  bounty: "Caça-Estrelas",
  hotzone: "Zona Estratégica",
  knockout: "Nocaute",
  wipeout: "Eliminação",
  basketbrawl: "Basket-Brawl",
};

export function nomeDoModo(mode: string) {
  return NOMES_DOS_MODOS[mode] ?? mode;
}

