/**
 * Os pontos que somam por cima dos pontos base no modo «API oficial».
 *
 * A v196 deixou o modo API só com os pontos base: a nota de cada brawler
 * (70% vitória + 30% uso) a dividir pela do líder do mapa, × 100. O dono do
 * site decidiu as regras seguintes uma a uma (plano de 29/11, valores
 * confirmados a 30/11), e cada uma soma PONTOS, não percentagens, sem teto.
 *
 * v197 — counter e counterado, por cada inimigo já escolhido:
 *  - vitória ajustada: 50 + (vitória − 50) × n / (n + 30). Com poucos jogos, o
 *    par é puxado para os 50%;
 *  - nota da vitória: 50% vale 0 e 65% vale 100 (15 pontos percentuais);
 *  - nota do uso: ln(n) ÷ ln(200) com os jogos do mapa, ou ln(700) com os do
 *    modo, até 100 (cerca do 1% dos pares com mais jogos, medido a 30/11);
 *  - nota do par: 70% a da vitória + 30% a do uso;
 *  - porta de 55% (um interruptor, ligado por omissão): abaixo de 55% de
 *    vitória ajustada, o par não conta. Desligada, ver a v201;
 *  - pontos: + linha do counter × nota ÷ 100 (25 por omissão), e o espelho,
 *    − linha do counterado × nota do adversário ÷ 100.
 *
 * v198 — sinergia e anti-sinergia, por cada aliado já escolhido:
 *  - esperado da dupla: sigmoide(logit(vitória dele) + logit(vitória do
 *    aliado)), cada vitória ajustada pelos jogos (K = 30);
 *  - dupla ajustada: esperado + (vitória da dupla − esperado) × n / (n + 30);
 *  - sinergia: a dupla ajustada ganha 50% ou mais E rende acima do esperado;
 *    nota da vitória = o excesso, em pontos percentuais, ÷ 15 (até 100);
 *    pontos + linha da sinergia × nota ÷ 100 (15 por omissão);
 *  - anti-sinergia, o espelho: abaixo de 50% E abaixo do esperado; tira
 *    − linha da sinergia × nota ÷ 100.
 *
 * v199 — bans:
 *  - alívio: por cada brawler banido que counteia o candidato, + linha do ban
 *    × a nota do counterado ÷ 100 (10 por omissão; a mesma conta e a mesma
 *    porta do counterado). Não diminui com os picks (o plano deixou-o em aberto);
 *  - ban sugerido, nos turnos de ban: pontos base + linha do counter × a nota
 *    do counter do brawler contra o que queres jogar ÷ 100. Sem brawler
 *    pretendido, a ameaça é 0, e o pretendido não entra na lista de bans.
 *
 * v200 — equilíbrio da equipa (só composição, com o candidato na equipa):
 *  - com a equipa completa (dois aliados + ele), −15 se fica sem mid ou sem
 *    lane; um flex conta para as duas;
 *  - −5 por cada aliado da mesma classe;
 *  - uma só linha: 25 = estes valores, 0 desliga, 50 = o dobro.
 *
 * v202 — o equilíbrio também dá pontos: com um aliado ou mais, se a equipa
 * ainda não tem mid, um mid ou um flex ganha +15; se não tem lane, uma lane
 * ou um flex ganha +15 (a mesma linha). Os descontos da v200 ficam.
 *
 * v201 — com a porta desligada, um par conta pela soma dos dois lados:
 *  - o counter e o counterado do mesmo inimigo ficam numa linha, com a soma
 *    (Mortis contra Rico: +15,48 − 6,02 = +9,46). O uso é o mesmo nos dois
 *    sentidos e anula-se: sobra a diferença das vitórias;
 *  - alívio do ban e ameaça ao pick: só o que o outro ganha a mais, a nota
 *    dele menos a do candidato (nunca abaixo de 0);
 *  - com a porta ligada nada muda: só um dos lados pode passar os 55%.
 *
 * Os jogos são os crus, os mesmos que a página «Partidas» mostra (não os
 * ponderados do modelo), para o cartão bater certo com o que se vê lá.
 *
 * Este ficheiro só conta: não sabe de linhas, de equipas nem de ecrã. Quem o
 * usa é `rankApiEntries`, em `shared/draft.ts`.
 */
import type { DadosApiParaMotor } from "./observedMatchupMatrix";

export type FonteDosPares = "mapa" | "modo";

/** As linhas de ajuste e os interruptores do modo API, como ficam guardados no navegador. */
export type RegrasDosPontosDaApi = {
  /** Pontos de um counter perfeito (nota 100), por cada inimigo já escolhido. De 0 a 50. */
  counter: number;
  /** Pontos que tira um counterado perfeito, por cada inimigo já escolhido. De 0 a 50. */
  counterado: number;
  /** v198: pontos de uma sinergia perfeita (e os que tira uma anti-sinergia), por cada aliado. De 0 a 50. */
  sinergia: number;
  /** v199: pontos de alívio por cada counter perfeito banido. De 0 a 50. */
  ban: number;
  /** v200: a linha do equilíbrio da equipa: 25 = −15 sem mid ou lane e −5 por classe repetida; 0 desliga; 50 = o dobro. */
  equilibrio: number;
  /** A porta de 55%: ligada, um confronto só conta com 55% ou mais de vitória ajustada. */
  portaDoCounter: boolean;
  /** De onde vêm os jogos dos pares: do mapa escolhido ou de todos os mapas do modo dele. */
  fonte: FonteDosPares;
};

export const REGRAS_DOS_PONTOS_DA_API: Readonly<RegrasDosPontosDaApi> = Object.freeze({
  counter: 25,
  counterado: 25,
  sinergia: 15,
  ban: 10,
  equilibrio: 25,
  portaDoCounter: true,
  fonte: "mapa",
});

/** Cada linha de ajuste vai de 0 (desliga a regra) a 50 (o dobro do valor de fábrica do counter). */
export const LINHA_MINIMA = 0;
export const LINHA_MAXIMA = 50;

const LINHAS = ["counter", "counterado", "sinergia", "ban", "equilibrio"] as const satisfies ReadonlyArray<keyof RegrasDosPontosDaApi>;

/** Qualquer valor estragado volta ao de fábrica; os outros ficam dentro dos limites. */
export function normalizarRegrasDosPontosDaApi(valor?: unknown): RegrasDosPontosDaApi {
  const bruto = valor && typeof valor === "object" ? (valor as Record<string, unknown>) : {};
  const regras = { ...REGRAS_DOS_PONTOS_DA_API };
  for (const chave of LINHAS) {
    const numero = bruto[chave];
    if (typeof numero === "number" && Number.isFinite(numero)) regras[chave] = Math.min(LINHA_MAXIMA, Math.max(LINHA_MINIMA, numero));
  }
  if (typeof bruto.portaDoCounter === "boolean") regras.portaDoCounter = bruto.portaDoCounter;
  if (bruto.fonte === "mapa" || bruto.fonte === "modo") regras.fonte = bruto.fonte;
  return regras;
}

/** K: os jogos «imaginários» a 50% que puxam um par com poucos jogos para o meio. */
export const JOGOS_DE_CONFIANCA = 30;
/** Pontos percentuais acima de 50% que dão a nota máxima da vitória (65% = 100). */
export const PP_PARA_A_NOTA_MAXIMA = 15;
/** Os jogos do par que dão a nota máxima do uso. */
export const JOGOS_PARA_O_USO_MAXIMO: Readonly<Record<FonteDosPares, number>> = Object.freeze({ mapa: 200, modo: 700 });
/** A porta do counter e do counterado, em % de vitória ajustada. */
export const PORTA_DO_COUNTER = 55;
/** A porta da sinergia: a dupla tem de ganhar pelo menos isto (a anti-sinergia, menos). */
export const PORTA_DA_SINERGIA = 50;
/** v200: o que tira uma equipa completa sem mid ou sem lane, com a linha a 25. */
export const PONTOS_SEM_MID_OU_LANE = 15;
/** v200: o que tira cada aliado da mesma classe, com a linha a 25. */
export const PONTOS_POR_CLASSE_REPETIDA = 5;
/** v200: a linha do equilíbrio em que os valores valem tal e qual (×1). */
export const LINHA_DO_EQUILIBRIO_NORMAL = 25;
/** O peso da vitória na nota de um par; o resto é o uso. */
const PESO_DA_VITORIA = 0.7;

const limitar = (valor: number, minimo: number, maximo: number) => Math.min(maximo, Math.max(minimo, valor));

/** A vitória (em %) puxada para 50% com `JOGOS_DE_CONFIANCA` jogos imaginários. */
export function vitoriaAjustada(vitoria: number, jogos: number, k = JOGOS_DE_CONFIANCA) {
  return jogos > 0 ? 50 + ((vitoria - 50) * jogos) / (jogos + k) : 50;
}

/** 0 com 50% ou menos, 100 com 65% ou mais. */
export function notaDaVitoria(ajustada: number) {
  return limitar((ajustada - 50) / PP_PARA_A_NOTA_MAXIMA, 0, 1) * 100;
}

/** 0 com um jogo, 100 com os jogos de `JOGOS_PARA_O_USO_MAXIMO`, em escala logarítmica. */
export function notaDoUso(jogos: number, fonte: FonteDosPares) {
  if (!(jogos > 1)) return 0;
  return Math.min(1, Math.log(jogos) / Math.log(JOGOS_PARA_O_USO_MAXIMO[fonte])) * 100;
}

export type Contagem = { jogos: number; vitorias: number };

export type AvaliacaoDoPar = {
  jogos: number;
  /** A vitória medida, em % (a da página «Partidas»). */
  vitoria: number;
  ajustada: number;
  notaDaVitoria: number;
  notaDoUso: number;
  /** De 0 a 100. É 0 quando a porta está ligada e o par fica abaixo dela. */
  nota: number;
  passaAPorta: boolean;
};

/** Um confronto visto do lado de quem tem estas vitórias. */
export function avaliarConfronto(contagem: Contagem, fonte: FonteDosPares, porta: boolean): AvaliacaoDoPar {
  const vitoria = contagem.jogos > 0 ? (contagem.vitorias / contagem.jogos) * 100 : 50;
  const ajustada = vitoriaAjustada(vitoria, contagem.jogos);
  const daVitoria = notaDaVitoria(ajustada);
  const doUso = notaDoUso(contagem.jogos, fonte);
  const passaAPorta = ajustada >= PORTA_DO_COUNTER - 1e-9;
  const nota = porta && !passaAPorta ? 0 : PESO_DA_VITORIA * daVitoria + (1 - PESO_DA_VITORIA) * doUso;
  return { jogos: contagem.jogos, vitoria, ajustada, notaDaVitoria: daVitoria, notaDoUso: doUso, nota, passaAPorta };
}

export type AvaliacaoDaDupla = {
  jogos: number;
  /** A vitória medida da dupla, em %. */
  vitoria: number;
  /** O que se esperava da dupla pelas vitórias dos dois, em %. */
  esperado: number;
  ajustada: number;
  /** A dupla ajustada menos o esperado, em pontos percentuais. */
  excesso: number;
  notaDaVitoria: number;
  notaDoUso: number;
  /** De 0 a 100. É 0 quando a dupla não passa a porta dela. */
  nota: number;
  /** +1 sinergia, −1 anti-sinergia, 0 não conta. */
  sentido: 1 | -1 | 0;
};

const logit = (p: number) => {
  const limitada = limitar(p, 0.02, 0.98);
  return Math.log(limitada / (1 - limitada));
};
const sigmoide = (x: number) => 1 / (1 + Math.exp(-x));
/** A vitória de um brawler (fração), ajustada pelos jogos; 50% sem jogos. */
const vitoriaDoBrawler = (contagem: Contagem | null) =>
  contagem && contagem.jogos > 0 ? vitoriaAjustada((contagem.vitorias / contagem.jogos) * 100, contagem.jogos) / 100 : 0.5;

/** Uma dupla, com as vitórias de cada um dos dois sozinho para o esperado. */
export function avaliarDupla(dupla: Contagem, dele: Contagem | null, doAliado: Contagem | null, fonte: FonteDosPares): AvaliacaoDaDupla {
  const vitoria = dupla.jogos > 0 ? (dupla.vitorias / dupla.jogos) * 100 : 50;
  const esperado = sigmoide(logit(vitoriaDoBrawler(dele)) + logit(vitoriaDoBrawler(doAliado))) * 100;
  const ajustada = dupla.jogos > 0 ? esperado + ((vitoria - esperado) * dupla.jogos) / (dupla.jogos + JOGOS_DE_CONFIANCA) : esperado;
  const excesso = ajustada - esperado;
  const sentido = ajustada >= PORTA_DA_SINERGIA - 1e-9 && excesso > 0 ? 1 : ajustada < PORTA_DA_SINERGIA && excesso < 0 ? -1 : 0;
  const daVitoria = limitar(Math.abs(excesso) / PP_PARA_A_NOTA_MAXIMA, 0, 1) * 100;
  const doUso = notaDoUso(dupla.jogos, fonte);
  const nota = sentido ? PESO_DA_VITORIA * daVitoria + (1 - PESO_DA_VITORIA) * doUso : 0;
  return { jogos: dupla.jogos, vitoria, esperado, ajustada, excesso, notaDaVitoria: daVitoria, notaDoUso: doUso, nota, sentido };
}

/** As contagens cruas das partidas do mapa e do modo, prontas a consultar. */
export type ParesDaApi = {
  /** Os jogos de `a` contra `b` e as vitórias de `a`. */
  confronto: (a: string, b: string, fonte: FonteDosPares) => Contagem | null;
  /** v198: os jogos de `a` e `b` na mesma equipa e as vitórias da dupla. */
  dupla: (a: string, b: string, fonte: FonteDosPares) => Contagem | null;
  /** v198: os jogos e as vitórias de um brawler. */
  brawler: (nome: string, fonte: FonteDosPares) => Contagem | null;
};

type DadosDosPares = Pick<DadosApiParaMotor, "confrontos" | "priorModo"> & Partial<Pick<DadosApiParaMotor, "sinergias" | "brawlers">>;

/** A API escreve os nomes em maiúsculas («MR. P»); o site em «Mr. P». */
const chave = (nome: string) => nome.toLowerCase().replace(/[^a-z0-9]/g, "");

export function criarParesDaApi(dados: DadosDosPares): ParesDaApi {
  const indexar = (lista: readonly { a: string; b: string; jogos: number; vitorias: number }[]) => {
    const indice = new Map<string, Contagem>();
    for (const linha of lista) indice.set(`${chave(linha.a)}:${chave(linha.b)}`, { jogos: linha.jogos, vitorias: linha.vitorias });
    return indice;
  };
  const confrontos = { mapa: indexar(dados.confrontos), modo: indexar(dados.priorModo?.confrontos ?? []) };
  // As duplas vêm uma só vez, com os nomes por ordem: a chave também.
  const indexarDuplas = (lista: readonly { a: string; b: string; jogos: number; vitorias: number }[]) => {
    const indice = new Map<string, Contagem>();
    for (const linha of lista) indice.set([chave(linha.a), chave(linha.b)].sort().join(":"), { jogos: linha.jogos, vitorias: linha.vitorias });
    return indice;
  };
  const duplas = { mapa: indexarDuplas(dados.sinergias ?? []), modo: indexarDuplas(dados.priorModo?.sinergias ?? []) };
  const indexarBrawlers = (lista: readonly { brawler: string; jogos: number; vitorias: number }[]) =>
    new Map(lista.map((linha) => [chave(linha.brawler), { jogos: linha.jogos, vitorias: linha.vitorias }]));
  const brawlers = { mapa: indexarBrawlers(dados.brawlers ?? []), modo: indexarBrawlers(dados.priorModo?.brawlers ?? []) };
  return {
    confronto(a, b, fonte) {
      const indice = confrontos[fonte];
      const direto = indice.get(`${chave(a)}:${chave(b)}`);
      if (direto) return direto;
      // Só o outro sentido: os jogos são os mesmos e as vitórias são as derrotas dele.
      const inverso = indice.get(`${chave(b)}:${chave(a)}`);
      return inverso ? { jogos: inverso.jogos, vitorias: inverso.jogos - inverso.vitorias } : null;
    },
    dupla(a, b, fonte) {
      return duplas[fonte].get([chave(a), chave(b)].sort().join(":")) ?? null;
    },
    brawler(nome, fonte) {
      return brawlers[fonte].get(chave(nome)) ?? null;
    },
  };
}

export type RegraDaApi = "counter" | "counterado" | "sinergia" | "antiSinergia" | "alivioDoBan" | "ameacaAoPretendido" | "equilibrio";

/** Uma linha do cartão: a regra, com quem, a conta por extenso e os pontos que somou. */
export type AjusteDaApi = {
  regra: RegraDaApi;
  com: string;
  rotulo: string;
  conta: string;
  pontos: number;
};

const umaCasa = (valor: number) => valor.toFixed(1);
const comSinal = (pontos: number) => `${pontos > 0 ? "+" : pontos < 0 ? "−" : ""}${Math.abs(pontos).toFixed(2)}`;

/** «Counter contra Shade: 63.5% em 74 jogos (ajustada 59.6%) · nota 69.2 → +17.31 pontos». */
export function descreverAjuste(ajuste: AjusteDaApi) {
  return ajuste.pontos ? `${ajuste.rotulo}: ${ajuste.conta} → ${comSinal(ajuste.pontos)} pontos` : `${ajuste.rotulo}: ${ajuste.conta}`;
}

const descreverPar = (par: AvaliacaoDoPar) => `${umaCasa(par.vitoria)}% em ${par.jogos} jogos (ajustada ${umaCasa(par.ajustada)}%)`;

/** O mesmo par visto do outro lado: os mesmos jogos, e as vitórias são as derrotas. */
const inverter = (contagem: Contagem): Contagem => ({ jogos: contagem.jogos, vitorias: contagem.jogos - contagem.vitorias });

/** v201: a nota do outro lado, que se desconta (só aparece com a porta desligada). */
const menosADe = (nome: string, par: AvaliacaoDoPar) => (par.nota ? `, menos a de ${nome} contra ele (${umaCasa(par.nota)})` : "");

/**
 * Os ajustes de um candidato. Só entram os pares com jogos; com a porta
 * ligada e um confronto entre 45% e 55%, fica uma linha a dizer que não conta.
 */
export function ajustesDaApi(p: {
  candidato: string;
  aliados?: readonly string[];
  inimigos: readonly string[];
  /** v199: os brawlers banidos (pelas duas equipas). */
  banidos?: readonly string[];
  /** v199: num turno de ban, só conta a ameaça ao brawler pretendido. */
  fase?: "ban" | "pick";
  pretendido?: string;
  pares: ParesDaApi;
  regras: RegrasDosPontosDaApi;
  /** v200: o papel e a classe de cada brawler (de `shared/draft.ts`); sem eles, não há equilíbrio. */
  papelDe?: (nome: string) => PapelNoDraft;
  classeDe?: (nome: string) => string;
}): AjusteDaApi[] {
  const { candidato, pares, regras } = p;
  const ajustes: AjusteDaApi[] = [];
  if (p.fase === "ban") {
    if (!p.pretendido || chave(p.pretendido) === chave(candidato)) return ajustes;
    const contagem = pares.confronto(candidato, p.pretendido, regras.fonte);
    if (!contagem || contagem.jogos <= 0) return ajustes;
    const ameaca = avaliarConfronto(contagem, regras.fonte, regras.portaDoCounter);
    const doPretendido = avaliarConfronto(inverter(contagem), regras.fonte, regras.portaDoCounter);
    // v201: só conta o que ele ganha a mais; o uso é o mesmo para os dois e anula-se.
    const pontos = Math.max(0, (regras.counter * (ameaca.nota - doPretendido.nota)) / 100);
    ajustes.push(pontos
      ? { regra: "ameacaAoPretendido", com: p.pretendido, rotulo: `Ameaça a ${p.pretendido}`, conta: `${descreverPar(ameaca)} contra ${p.pretendido} · nota ${umaCasa(ameaca.nota)}${menosADe(p.pretendido, doPretendido)}`, pontos }
      : { regra: "ameacaAoPretendido", com: p.pretendido, rotulo: `Contra ${p.pretendido}`, conta: `${descreverPar(ameaca)}: não ameaça o teu pick`, pontos: 0 });
    return ajustes;
  }
  for (const inimigo of p.inimigos) {
    const contagem = pares.confronto(candidato, inimigo, regras.fonte);
    if (!contagem || contagem.jogos <= 0) continue;
    const dele = avaliarConfronto(contagem, regras.fonte, regras.portaDoCounter);
    const doInimigo = avaliarConfronto(inverter(contagem), regras.fonte, regras.portaDoCounter);
    const counter = (regras.counter * dele.nota) / 100;
    const counterado = -(regras.counterado * doInimigo.nota) / 100;
    if (counter && counterado) {
      // v201: os dois lados do mesmo par (só com a porta desligada) ficam numa
      // linha, com a soma. O uso é o mesmo para os dois e anula-se.
      const liquido = counter + counterado;
      const soma = ` · soma do counter (${comSinal(counter)}) e do counterado (${comSinal(counterado)})`;
      if (liquido > 0) {
        ajustes.push({ regra: "counter", com: inimigo, rotulo: `Counter contra ${inimigo}`, conta: `${descreverPar(dele)}${soma}`, pontos: liquido });
      } else if (liquido < 0) {
        ajustes.push({ regra: "counterado", com: inimigo, rotulo: `Counterado por ${inimigo}`, conta: `${inimigo} ganha ${descreverPar(doInimigo)}${soma}`, pontos: liquido });
      } else {
        ajustes.push({ regra: "counter", com: inimigo, rotulo: `Contra ${inimigo}`, conta: `${descreverPar(dele)}${soma}: empata, não conta`, pontos: 0 });
      }
      continue;
    }
    if (counter) {
      ajustes.push({ regra: "counter", com: inimigo, rotulo: `Counter contra ${inimigo}`, conta: `${descreverPar(dele)} · nota ${umaCasa(dele.nota)}`, pontos: counter });
    }
    if (counterado) {
      ajustes.push({ regra: "counterado", com: inimigo, rotulo: `Counterado por ${inimigo}`, conta: `${inimigo} ganha ${descreverPar(doInimigo)} · nota ${umaCasa(doInimigo.nota)}`, pontos: counterado });
    }
    if (!counter && !counterado && regras.portaDoCounter && !dele.passaAPorta && !doInimigo.passaAPorta) {
      ajustes.push({ regra: "counter", com: inimigo, rotulo: `Contra ${inimigo}`, conta: `${descreverPar(dele)}: fora da porta de ${PORTA_DO_COUNTER}%, não conta`, pontos: 0 });
    }
  }
  for (const aliado of p.aliados ?? []) {
    const contagem = pares.dupla(candidato, aliado, regras.fonte);
    if (!contagem || contagem.jogos <= 0) continue;
    const dupla = avaliarDupla(contagem, pares.brawler(candidato, regras.fonte), pares.brawler(aliado, regras.fonte), regras.fonte);
    const conta = `a dupla ganha ${umaCasa(dupla.vitoria)}% em ${dupla.jogos} jogos (ajustada ${umaCasa(dupla.ajustada)}%, esperado ${umaCasa(dupla.esperado)}%)`;
    const pontos = (dupla.sentido * regras.sinergia * dupla.nota) / 100;
    if (pontos > 0) ajustes.push({ regra: "sinergia", com: aliado, rotulo: `Sinergia com ${aliado}`, conta: `${conta} · nota ${umaCasa(dupla.nota)}`, pontos });
    else if (pontos < 0) ajustes.push({ regra: "antiSinergia", com: aliado, rotulo: `Anti-sinergia com ${aliado}`, conta: `${conta} · nota ${umaCasa(dupla.nota)}`, pontos });
    else if (!dupla.sentido) ajustes.push({ regra: "sinergia", com: aliado, rotulo: `Com ${aliado}`, conta: `${conta}: não conta`, pontos: 0 });
  }
  for (const banido of p.banidos ?? []) {
    if (chave(banido) === chave(candidato)) continue;
    const contagem = pares.confronto(banido, candidato, regras.fonte);
    if (!contagem || contagem.jogos <= 0) continue;
    const doBanido = avaliarConfronto(contagem, regras.fonte, regras.portaDoCounter);
    const doCandidato = avaliarConfronto(inverter(contagem), regras.fonte, regras.portaDoCounter);
    // v201: só alivia o que o banido ganhava a mais; o uso é o mesmo para os dois e anula-se.
    const pontos = Math.max(0, (regras.ban * (doBanido.nota - doCandidato.nota)) / 100);
    if (pontos) ajustes.push({ regra: "alivioDoBan", com: banido, rotulo: `Ban de ${banido}`, conta: `${banido} ganhava ${descreverPar(doBanido)} · nota ${umaCasa(doBanido.nota)}${menosADe(candidato, doCandidato)}`, pontos });
  }
  if (p.papelDe && p.classeDe) {
    ajustes.push(...equilibrioDaEquipa({ candidato, aliados: p.aliados ?? [], papelDe: p.papelDe, classeDe: p.classeDe, linha: regras.equilibrio }));
  }
  return ajustes;
}

export type PapelNoDraft = "mid" | "side" | "flex";
const NOME_DO_PAPEL: Record<PapelNoDraft, string> = { mid: "Mid", side: "Lane", flex: "Flex" };

/** v200: o equilíbrio da equipa com o candidato lá dentro (ver o topo do ficheiro). */
export function equilibrioDaEquipa(p: { candidato: string; aliados: readonly string[]; papelDe: (nome: string) => PapelNoDraft; classeDe: (nome: string) => string; linha: number }): AjusteDaApi[] {
  const fator = p.linha / LINHA_DO_EQUILIBRIO_NORMAL;
  if (!(fator > 0)) return [];
  const ajustes: AjusteDaApi[] = [];
  // v202: com um aliado ou mais, quem dá o mid ou a lane que ainda falta ganha pontos.
  if (p.aliados.length) {
    const dosAliados = p.aliados.map(p.papelDe);
    const temMid = dosAliados.some((papel) => papel === "mid" || papel === "flex");
    const temLane = dosAliados.some((papel) => papel === "side" || papel === "flex");
    const papel = p.papelDe(p.candidato);
    const equipaAgora = `a equipa tem ${p.aliados.map((aliado, i) => `${NOME_DO_PAPEL[dosAliados[i]]} (${aliado})`).join(", ")}`;
    if (!temMid && (papel === "mid" || papel === "flex")) {
      ajustes.push({ regra: "equilibrio", com: "falta-mid", rotulo: "Dá o mid que falta", conta: `${equipaAgora} e ainda não tem mid`, pontos: PONTOS_SEM_MID_OU_LANE * fator });
    } else if (!temLane && (papel === "side" || papel === "flex")) {
      ajustes.push({ regra: "equilibrio", com: "falta-lane", rotulo: "Dá a lane que falta", conta: `${equipaAgora} e ainda não tem lane`, pontos: PONTOS_SEM_MID_OU_LANE * fator });
    }
  }
  const equipa = [...p.aliados, p.candidato];
  if (equipa.length >= 3) {
    const papeis = equipa.map(p.papelDe);
    const composicao = `com ${p.candidato}, a equipa fica ${papeis.map((papel) => NOME_DO_PAPEL[papel]).join(", ")} (um flex contaria para as duas)`;
    if (!papeis.some((papel) => papel === "mid" || papel === "flex")) {
      ajustes.push({ regra: "equilibrio", com: "sem-mid", rotulo: "Equipa sem mid", conta: composicao, pontos: -PONTOS_SEM_MID_OU_LANE * fator });
    } else if (!papeis.some((papel) => papel === "side" || papel === "flex")) {
      ajustes.push({ regra: "equilibrio", com: "sem-lane", rotulo: "Equipa sem lane", conta: composicao, pontos: -PONTOS_SEM_MID_OU_LANE * fator });
    }
  }
  const classe = p.classeDe(p.candidato);
  const mesmaClasse = p.aliados.filter((aliado) => p.classeDe(aliado) === classe);
  if (mesmaClasse.length) {
    ajustes.push({
      regra: "equilibrio",
      com: `classe-${classe}`,
      rotulo: `Classe repetida: ${classe}`,
      conta: `${mesmaClasse.length} ${mesmaClasse.length === 1 ? "aliado" : "aliados"} da mesma classe (${mesmaClasse.join(", ")})`,
      pontos: -PONTOS_POR_CLASSE_REPETIDA * mesmaClasse.length * fator,
    });
  }
  return ajustes;
}
