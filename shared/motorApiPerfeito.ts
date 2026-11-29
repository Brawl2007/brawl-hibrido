/**
 * Os blocos do modo «API oficial» que ficam depois da v196.
 *
 * Até à v195 este ficheiro era o motor da API: dava a cada brawler uma chance
 * de vitória a partir da força no mapa, com dez ajustes por cima (counter,
 * hard-counter, sinergia, risco, equilíbrio da equipa, pouco uso, alívio dos
 * bans, função escassa, proteção e resposta tática) e 42 botões para os
 * afinar. O dono do site mandou apagar esse balanceamento e reconstruir os
 * pontos uma regra de cada vez; a regra 1 (os pontos base, com o líder do mapa
 * a 100) está em `rankApiEntries`, em `shared/draft.ts`.
 *
 * Ficam aqui os tipos dos dados das partidas, as contas bayesianas dos pares
 * (que as fichas, a Matriz e as regras novas usam) e as duas leituras da
 * análise do Draft: a chance da equipa (com os pesos da calibração diária) e
 * as melhores lanes.
 */
import { calcularWinRateBayesiano } from "./amostraPequena";
import type { ReferenciaMapaApi } from "./adequacaoAoMapa";

export interface PerfilTaticoBrawler {
  id: string;
  role: "mid" | "side" | "flex";
  classe:
    | "sniper"
    | "thrower"
    | "tank"
    | "assassin"
    | "controller"
    | "damage"
    | "support";
  isWallbreaker?: boolean;
  isAntiTank?: boolean;
  isHeistDps?: boolean;
  dependsOnWalls?: boolean;
  dependsOnBushes?: boolean;
  isBodyguard?: boolean;
  isMobileAssassin?: boolean;
  lowSustainedDps?: boolean;
  hasCloseDefense?: boolean;
  hasEscape?: boolean;
  hasSpawnerOrShield?: boolean;
  effectiveRange?: number;
}

export interface EstatisticasApiMapa {
  brawlerId: string;
  vitoriasMapa: number;
  jogosMapa: number;
  vitoriasModo: number;
  jogosModo: number;
  referenciaMapa?: ReferenciaMapaApi;
  razaoUsoMapa?: number;
  taxaUsoMapa: number; // Unidade consistente por mapa; o motor usa a razão à média.
}

export interface ConfrontoObservado {
  vitoriasA: number;
  jogosMapa: number;
  vitoriasAModo: number;
  jogosModo: number;
  jogosPrior?: number;
}

export interface PareamentoLane3v3 {
  aliadoId: string;
  inimigoId: string;
  posicaoSugerida: "Mid" | "Side A" | "Side B";
  vantagemLogit: number;
  vantagemPercentualEstimada: number;
}

const LIMIAR_RUIDO = 0.01;
export const CONFIANCA_DE_PARES = { counter: 15, dupla: 25, trio: 40 } as const;

export interface ApoioDoMotorApi {
  obterCounterDeReserva?: (a: string, b: string) => number | undefined;
  obterSinergiaDeReserva?: (a: string, b: string) => number | undefined;
  counterDeReservaExcluido?: (a: string, b: string) => boolean;
}

export function logit(p: number): number {
  const limitado = Math.max(0.02, Math.min(0.98, p));
  return Math.log(limitado / (1 - limitado));
}
export const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));
export const sigmoidPercent = (x: number) =>
  Number((100 * sigmoid(x)).toFixed(1));
export { calcularPesoPartidaObservada } from "./idadeDosDados";
export { calcularWinRateBayesiano } from "./amostraPequena";

/** Uma zona morta pequena; nenhum segundo multiplicador de volume. */
export function aplicarFiltroRuido(valor: number, limiar = LIMIAR_RUIDO) {
  const magnitude = Math.max(0, Math.abs(valor) - limiar);
  return magnitude ? Math.sign(valor) * magnitude : 0;
}

export { razoesDeUso } from "./adequacaoAoMapa";

/** O modo inclui o mapa: só a parte fora do mapa entra outra vez como evidência. */
export function calcularProbabilidadeParBayesiana(
  par: ConfrontoObservado | undefined,
  esperado: number,
  k: number = CONFIANCA_DE_PARES.counter
) {
  const nMapa = Math.max(0, par?.jogosMapa ?? 0);
  const nFora = Math.max(0, (par?.jogosModo ?? 0) - nMapa);
  const wMapa = Math.max(0, Math.min(nMapa, par?.vitoriasA ?? 0));
  const wFora = Math.max(0, Math.min(nFora, (par?.vitoriasAModo ?? 0) - wMapa));
  const n = nMapa + 0.35 * nFora;
  const confianca = n / (n + Math.max(1, par?.jogosPrior ?? k));
  const pObservado = n > 0 ? (wMapa + 0.35 * wFora) / n : esperado;
  return {
    pSuavizado: confianca * pObservado + (1 - confianca) * esperado,
    pObservado,
    confianca,
    amostraEfetiva: n,
  };
}

function residualPar(
  base: number,
  par: ConfrontoObservado | undefined,
  reserva: number,
  k: number
) {
  const { pObservado, confianca } = calcularProbabilidadeParBayesiana(
    par,
    sigmoid(base),
    k
  );
  // Uma única ponderação N/(N+K), aplicada ao residual; a matriz preenche o complemento.
  const observado = confianca > 0 ? logit(pObservado) - base : 0;
  return aplicarFiltroRuido(confianca * observado + (1 - confianca) * reserva);
}
export function calcularDeltaCounterPuro(
  a: number,
  b: number,
  par?: ConfrontoObservado,
  reserva = 0
) {
  return residualPar(a - b, par, reserva, CONFIANCA_DE_PARES.counter);
}
export function calcularDeltaSinergiaPura(
  a: number,
  b: number,
  par?: ConfrontoObservado,
  reserva = 0
) {
  const delta = residualPar(a + b, par, reserva, CONFIANCA_DE_PARES.dupla);
  return delta * (delta > 0 && a < logit(0.47) ? 0.2 : 1);
}
export function calcularDeltaSinergiaTripla(
  betas: number[],
  duplas: number[],
  trio?: ConfrontoObservado
) {
  if (!trio) return 0;
  const base =
    betas.reduce((a, b) => a + b, 0) + duplas.reduce((a, b) => a + b, 0);
  const delta = residualPar(base, trio, 0, CONFIANCA_DE_PARES.trio);
  return delta * (delta > 0 && betas[0] < logit(0.47) ? 0.2 : 1);
}

/** Os dados de um mapa que a chance da equipa e as lanes leem (`montarDadosDoMotorApi`). */
export type ParametrosMotorApi = ApoioDoMotorApi & {
  aliadosIds: string[];
  inimigosIds: string[];
  estatisticasMapa: Record<string, EstatisticasApiMapa>;
  obterConfronto: (a: string, b: string) => ConfrontoObservado | undefined;
  obterSinergia: (a: string, b: string) => ConfrontoObservado | undefined;
  obterTrio?: (ids: string[]) => ConfrontoObservado | undefined;
  perfisTaticos: Record<string, PerfilTaticoBrawler>;
};

/**
 * A chance estimada da equipa com os picks já feitos (v185).
 *
 * É a conta que a calibração mede (`shared/calibracaoDoMotorApi.ts`): força dos
 * brawlers, counters e sinergias, cada uma com o peso medido nas partidas
 * reais. Um lugar por escolher conta como o brawler médio (zero), por isso a
 * estimativa encolhe para 50% no início do draft.
 */
export function calcularChanceDaEquipa(
  p: Pick<ParametrosMotorApi, "aliadosIds" | "inimigosIds" | "estatisticasMapa" | "obterConfronto" | "obterSinergia"> & {
    pesos: { forca: number; counter: number; sinergia: number };
  }
) {
  const beta = (id: string) =>
    logit(
      calcularWinRateBayesiano(
        p.estatisticasMapa[id] ?? { vitoriasMapa: 0, jogosMapa: 0, vitoriasModo: 0, jogosModo: 0 }
      )
    );
  const betas = (ids: readonly string[]) => ids.map(beta);
  const forca =
    betas(p.aliadosIds).reduce((s, v) => s + v, 0) -
    betas(p.inimigosIds).reduce((s, v) => s + v, 0);
  let counter = 0;
  for (const a of p.aliadosIds)
    for (const e of p.inimigosIds)
      counter += calcularDeltaCounterPuro(beta(a), beta(e), p.obterConfronto(a, e));
  const sinergiaDe = (ids: readonly string[]) => {
    let total = 0;
    for (let i = 0; i < ids.length; i++)
      for (let j = i + 1; j < ids.length; j++)
        total += calcularDeltaSinergiaPura(beta(ids[i]), beta(ids[j]), p.obterSinergia(ids[i], ids[j]));
    return total;
  };
  const sinergia = sinergiaDe(p.aliadosIds) - sinergiaDe(p.inimigosIds);
  const z = p.pesos.forca * forca + p.pesos.counter * counter + p.pesos.sinergia * sinergia;
  return { chance: sigmoidPercent(z), fatores: { forca, counter, sinergia } };
}

/** Posição e confronto entram juntos na procura; o Mid verdadeiro ocupa o centro. */
export function calcularMelhoresLanes3v3(
  p: Pick<
    ParametrosMotorApi,
    | "aliadosIds"
    | "inimigosIds"
    | "estatisticasMapa"
    | "obterConfronto"
    | "perfisTaticos"
    | "obterCounterDeReserva"
  >
): PareamentoLane3v3[] {
  const n = Math.min(3, p.aliadosIds.length, p.inimigosIds.length);
  if (!n) return [];
  const posicoes = ["Mid", "Side A", "Side B"] as const;
  const beta = (id: string) =>
    p.estatisticasMapa[id]
      ? logit(calcularWinRateBayesiano(p.estatisticasMapa[id]))
      : 0;
  const role = (id: string) => p.perfisTaticos[id]?.role ?? "flex";
  const temMid = (ids: string[]) => ids.some(id => role(id) === "mid");
  const adequacao = (id: string, meio: boolean) =>
    meio
      ? role(id) === "mid"
        ? 0.6
        : role(id) === "flex"
          ? 0.15
          : -0.7
      : role(id) === "side"
        ? 0.15
        : role(id) === "flex"
          ? 0.1
          : -0.3;
  let melhor = -Infinity,
    resultado: PareamentoLane3v3[] = [];
  const procurar = (
    aliados: string[],
    inimigos: string[],
    slots: number[],
    pares: PareamentoLane3v3[],
    score: number
  ) => {
    if (pares.length === n) {
      if (score > melhor) {
        melhor = score;
        resultado = pares;
      }
      return;
    }
    for (const slot of slots)
      for (const a of aliados)
        for (const e of inimigos) {
          if (
            slot === 0 &&
            ((temMid(p.aliadosIds) && role(a) !== "mid") ||
              (temMid(p.inimigosIds) && role(e) !== "mid"))
          )
            continue;
          // Num 3v3 completo não deslocar um Mid para os lados para evitar o confronto central.
          if (
            n === 3 &&
            slot !== 0 &&
            ((p.aliadosIds.filter(id => role(id) === "mid").length === 1 &&
              role(a) === "mid") ||
              (p.inimigosIds.filter(id => role(id) === "mid").length === 1 &&
                role(e) === "mid"))
          )
            continue;
          const delta = calcularDeltaCounterPuro(
            beta(a),
            beta(e),
            p.obterConfronto(a, e),
            p.obterCounterDeReserva?.(a, e) ?? 0
          );
          const vantagem = beta(a) - beta(e) + delta;
          procurar(
            aliados.filter(id => id !== a),
            inimigos.filter(id => id !== e),
            slots.filter(s => s !== slot),
            [
              ...pares,
              {
                aliadoId: a,
                inimigoId: e,
                posicaoSugerida: posicoes[slot],
                vantagemLogit: vantagem,
                vantagemPercentualEstimada: sigmoidPercent(vantagem),
              },
            ],
            score +
              vantagem -
              2.6 * Math.max(0, -delta) ** 2 +
              adequacao(a, slot === 0) +
              adequacao(e, slot === 0)
          );
        }
  };
  procurar(p.aliadosIds, p.inimigosIds, [0, 1, 2], [], 0);
  return resultado.sort(
    (a, b) =>
      posicoes.indexOf(a.posicaoSugerida) - posicoes.indexOf(b.posicaoSugerida)
  );
}
