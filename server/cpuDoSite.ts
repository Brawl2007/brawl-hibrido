/**
 * O CPU que o site gasta, medido e guardado por dia (v195).
 *
 * As regras estão em `shared/orcamentoDeCpu.ts`; aqui só se mede e se guarda.
 * Cada dia (UTC) tem um contador por parte — `cpu:AAAA-MM-DD:recolha`,
 * `…:resumos`, `…:cron` — e um por quem pediu cada volta, na tabela das
 * definições. A soma é feita pela própria base (`somarAoNumero`): várias
 * instâncias da Vercel podem somar ao mesmo tempo sem perder nada.
 *
 * Nada disto pode derrubar o que mede: uma gravação que falha perde a medida,
 * não a recolha nem a página.
 */
import { apagarDefinicoesAntigas, getSettingsFresh, setSetting, somarAoNumero } from "./appSettings";
import {
  ORCAMENTO_DIARIO_MS,
  ORIGENS_DA_VOLTA,
  PARTES_DO_CPU,
  chaveDasVoltas,
  chaveDoCorteDosGastos,
  chaveDoGasto,
  diaUtc,
  msDeCpu,
  orcamentoEsgotado,
  type GastoDoDia,
  type OrigemDaVolta,
  type ParteDoCpu,
} from "@shared/orcamentoDeCpu";
import { diaMenos } from "@shared/partidasCompactas";

/** O CPU por jogador das últimas voltas (ver `cpuPorJogadorDepoisDaVolta`). */
export const CHAVE_DO_CPU_POR_JOGADOR = "cpuPorJogadorDaRecolha";
/** Uma instância com menos tempo de vida do que isto arrancou para este pedido. */
const ARRANQUE_A_FRIO_S = 30;

/**
 * O orçamento diário: o da regra, ou `CPU_DIARIO_MAXIMO_S` (segundos) nas
 * variáveis do projeto, para o apertar ou alargar sem publicar uma versão.
 */
export function orcamentoDiarioMs() {
  const segundos = Number(process.env.CPU_DIARIO_MAXIMO_S);
  return Number.isFinite(segundos) && segundos > 0 ? Math.round(segundos * 1000) : ORCAMENTO_DIARIO_MS;
}

/**
 * Começa uma medida. Numa instância acabada de arrancar, mede-se desde o
 * arranque do processo: carregar o código também é CPU que a Vercel conta, e
 * foi este pedido que o causou. Se outro pedido couber na mesma medida, conta a
 * mais — o lado seguro.
 */
export function comecarMedidaDeCpu(): NodeJS.CpuUsage | undefined {
  return process.uptime() < ARRANQUE_A_FRIO_S ? undefined : process.cpuUsage();
}

export function cpuDesde(inicio: NodeJS.CpuUsage | undefined) {
  return msDeCpu(process.cpuUsage(inicio));
}

export async function somarCpu(parte: ParteDoCpu, ms: number, quando = new Date()) {
  if (!(ms > 0)) return;
  try {
    await somarAoNumero(chaveDoGasto(diaUtc(quando.getTime()), parte), ms);
  } catch (erro) {
    console.warn(`[CPU] Gasto de ${parte} não guardado:`, erro instanceof Error ? erro.message : erro);
  }
}

export async function contarVolta(origem: OrigemDaVolta, quando = new Date()) {
  try {
    await somarAoNumero(chaveDasVoltas(diaUtc(quando.getTime()), origem), 1);
  } catch {
    /* só serve para o painel */
  }
}

export async function guardarCpuPorJogador(ms: number | null) {
  if (ms === null) return;
  await setSetting(CHAVE_DO_CPU_POR_JOGADOR, String(ms)).catch(() => undefined);
}

export type GastosGuardados = {
  hoje: GastoDoDia;
  ontem: GastoDoDia;
  voltasHoje: Record<OrigemDaVolta, number>;
  cpuPorJogadorMs: number | null;
  orcamentoDiarioMs: number;
};

/** Hoje e ontem (UTC), numa só leitura. */
export async function lerGastos(agora = new Date()): Promise<GastosGuardados> {
  const hoje = diaUtc(agora.getTime());
  const ontem = diaMenos(hoje, 1);
  const chaves = [
    ...PARTES_DO_CPU.map((parte) => chaveDoGasto(hoje, parte)),
    ...PARTES_DO_CPU.map((parte) => chaveDoGasto(ontem, parte)),
    ...ORIGENS_DA_VOLTA.map((origem) => chaveDasVoltas(hoje, origem)),
    CHAVE_DO_CPU_POR_JOGADOR,
  ];
  const valores = await getSettingsFresh(chaves);
  const numero = (chave: string) => {
    const n = Number(valores.get(chave));
    return Number.isFinite(n) && n > 0 ? n : 0;
  };
  const doDia = (dia: string) => Object.fromEntries(PARTES_DO_CPU.map((parte) => [parte, numero(chaveDoGasto(dia, parte))])) as GastoDoDia;
  return {
    hoje: doDia(hoje),
    ontem: doDia(ontem),
    voltasHoje: Object.fromEntries(ORIGENS_DA_VOLTA.map((origem) => [origem, numero(chaveDasVoltas(hoje, origem))])) as Record<OrigemDaVolta, number>,
    cpuPorJogadorMs: numero(CHAVE_DO_CPU_POR_JOGADOR) || null,
    orcamentoDiarioMs: orcamentoDiarioMs(),
  };
}

/**
 * O dia já está gasto? As estatísticas perguntam isto antes de cada recálculo;
 * a resposta fica 5 minutos em memória, para não ser mais uma ida à base por
 * página. Sem leitura possível, não se trava nada.
 */
let esgotadoEmMemoria: { em: number; esgotado: boolean } | null = null;
export async function orcamentoDoDiaEsgotado(agora = Date.now()) {
  if (esgotadoEmMemoria && agora - esgotadoEmMemoria.em < 5 * 60_000 && diaUtc(esgotadoEmMemoria.em) === diaUtc(agora)) return esgotadoEmMemoria.esgotado;
  let esgotado = false;
  try {
    const { hoje, orcamentoDiarioMs: orcamento } = await lerGastos(new Date(agora));
    esgotado = orcamentoEsgotado(hoje, orcamento);
  } catch {
    /* sem leitura, não se trava */
  }
  esgotadoEmMemoria = { em: agora, esgotado };
  return esgotado;
}

/** Os contadores com mais de 40 dias já não servem a nenhuma conta. */
export async function apagarGastosAntigos(agora = new Date()) {
  await apagarDefinicoesAntigas("cpu:", chaveDoCorteDosGastos(agora.getTime()));
}
