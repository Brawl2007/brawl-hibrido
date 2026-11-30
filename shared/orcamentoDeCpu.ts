/**
 * O orçamento de CPU do site (v195).
 *
 * POR QUE ISTO EXISTE
 *
 * O plano grátis da Vercel (Hobby) dá 4 horas de CPU ativo por mês. A 19/11/2026
 * esse limite passou e a Vercel pausou o site. A recolha passou então a correr
 * de hora a hora — mas sem medir nada: "de hora a hora gasta cerca de quatro
 * vezes menos" era uma conta de cabeça, e a única forma de saber se chegava era
 * esperar pela próxima pausa.
 *
 * A Vercel não deixa ver o CPU gasto sem pagar (a consulta de observabilidade é
 * do plano Pro; a de custos responde vazia no Hobby). Por isso o site mede-se a
 * si próprio: cada trabalho pesado — a recolha de partidas, o recálculo das
 * estatísticas e o cron diário — conta o CPU que gastou (`process.cpuUsage()`),
 * e o total de cada dia fica guardado na base (`server/cpuDoSite.ts`).
 *
 * A REGRA
 *
 * - Para o que se mede vai `PARTE_MEDIDA_DO_PLANO` das 4 horas, repartida por
 *   igual pelos dias. Assim qualquer janela de 30 dias fica dentro do limite,
 *   seja qual for o dia em que o mês da Vercel começa. O resto fica para os
 *   pedidos pequenos das páginas, os arranques a frio e o erro da medida.
 * - As estatísticas e o cron gastam o que gastam; a recolha fica com o que
 *   sobra. Para eles reserva-se o maior de hoje e de ontem, porque o dia ainda
 *   não acabou.
 * - O que sobra do dia divide-se pelas horas que faltam (uma volta por hora), e
 *   cada volta lê os jogadores que cabem na sua parte, pelo CPU por jogador das
 *   voltas anteriores.
 * - Com o dia gasto, a recolha espera pela meia-noite (UTC) e as estatísticas
 *   mostram a última conta em vez de a refazer.
 *
 * Este ficheiro só decide: não mede nem vai à base. É por isso que se testa.
 */
import { diaMenos } from "./partidasCompactas";

/** As 4 horas de CPU ativo por mês do plano Hobby da Vercel. */
export const CPU_DO_PLANO_POR_MES_MS = 4 * 3_600_000;
/** A parte do plano para o trabalho medido. */
export const PARTE_MEDIDA_DO_PLANO = 0.6;
/** 4 h × 60% ÷ 30 dias = 4 min 48 s por dia. */
export const ORCAMENTO_DIARIO_MS = Math.round((CPU_DO_PLANO_POR_MES_MS * PARTE_MEDIDA_DO_PLANO) / 30);
/** Abaixo disto uma volta não compensa o arranque: fica para mais tarde. */
export const MINIMO_DE_JOGADORES_POR_VOLTA = 60;
/** Com menos leituras do que isto, a medida por jogador não é de fiar. */
const MINIMO_PARA_MEDIR = 30;

export const PARTES_DO_CPU = ["recolha", "resumos", "cron"] as const;
export type ParteDoCpu = (typeof PARTES_DO_CPU)[number];
export type GastoDoDia = Record<ParteDoCpu, number>;
export const GASTO_VAZIO: Readonly<GastoDoDia> = { recolha: 0, resumos: 0, cron: 0 };

/** Quem pediu a volta: o agendador da Vercel, o GitHub Actions (reserva) ou outro. */
export const ORIGENS_DA_VOLTA = ["vercel", "github", "outro"] as const;
export type OrigemDaVolta = (typeof ORIGENS_DA_VOLTA)[number];

export function diaUtc(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function chaveDoGasto(dia: string, parte: ParteDoCpu) {
  return `cpu:${dia}:${parte}`;
}

export function chaveDasVoltas(dia: string, origem: OrigemDaVolta) {
  return `cpu:${dia}:voltas-${origem}`;
}

/** As chaves mais antigas do que isto já não servem (ver `apagarGastosAntigos`). */
export function chaveDoCorteDosGastos(agoraMs: number, dias = 40) {
  return `cpu:${diaMenos(diaUtc(agoraMs), dias)}`;
}

export function gastoTotal(gasto: Readonly<GastoDoDia>) {
  return gasto.recolha + gasto.resumos + gasto.cron;
}

/** O resultado de `process.cpuUsage()` (microssegundos) em milissegundos. */
export function msDeCpu(uso: { user: number; system: number }) {
  return Math.max(0, Math.round((uso.user + uso.system) / 1000));
}

/** "4 min 48 s", "52 s", "1 h 3 min". */
export function tempoDeCpu(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  const min = Math.floor(s / 60);
  if (min < 60) return s % 60 ? `${min} min ${s % 60} s` : `${min} min`;
  return min % 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${Math.floor(min / 60)} h`;
}

export type PlanoDaVolta = {
  /** Quantos jogadores esta volta lê; 0 quer dizer que não corre. */
  jogadores: number;
  /** O que o ritmo da API deixava ler. */
  teto: number;
  orcamentoDiarioMs: number;
  /** Tudo o que já se gastou hoje, de todas as partes. */
  gastoHojeMs: number;
  /** O que fica guardado para as estatísticas e o cron. */
  reservadoMs: number;
  /** O que ainda sobra hoje para a recolha. */
  sobraHojeMs: number;
  /** A parte desta volta. */
  daVoltaMs: number;
  cpuPorJogadorMs: number | null;
  motivo?: string;
};

export function planoDaVolta(p: {
  agora: Date;
  hoje: Readonly<GastoDoDia>;
  ontem?: Readonly<GastoDoDia> | null;
  cpuPorJogadorMs: number | null;
  teto: number;
  orcamentoDiarioMs?: number;
}): PlanoDaVolta {
  const orcamento = p.orcamentoDiarioMs ?? ORCAMENTO_DIARIO_MS;
  const foraHoje = p.hoje.resumos + p.hoje.cron;
  const foraOntem = p.ontem ? p.ontem.resumos + p.ontem.cron : 0;
  const reservado = Math.max(foraHoje, foraOntem);
  const sobra = Math.max(0, orcamento - reservado - p.hoje.recolha);
  const horasQueFaltam = 24 - p.agora.getUTCHours();
  const daVolta = Math.floor(sobra / horasQueFaltam);
  const porJogador = p.cpuPorJogadorMs && p.cpuPorJogadorMs > 0 ? p.cpuPorJogadorMs : null;
  const base = {
    teto: p.teto,
    orcamentoDiarioMs: orcamento,
    gastoHojeMs: gastoTotal(p.hoje),
    reservadoMs: reservado,
    sobraHojeMs: sobra,
    daVoltaMs: daVolta,
    cpuPorJogadorMs: porJogador,
  };
  if (sobra <= 0) {
    return { ...base, jogadores: 0, motivo: `O CPU grátis de hoje já foi gasto (${tempoDeCpu(base.gastoHojeMs)} de ${tempoDeCpu(orcamento)}): a recolha volta depois da meia-noite (UTC).` };
  }
  // Sem medida ainda, a volta lê o que o ritmo deixa e serve ela própria de medida.
  if (porJogador === null) return { ...base, jogadores: p.teto };
  const jogadores = Math.min(p.teto, Math.floor(daVolta / porJogador));
  if (jogadores < MINIMO_DE_JOGADORES_POR_VOLTA) {
    return { ...base, jogadores: 0, motivo: `Nesta hora só cabiam ${Math.max(0, jogadores)} jogadores no CPU que resta hoje (${tempoDeCpu(sobra)}): a volta fica para mais tarde.` };
  }
  return { ...base, jogadores };
}

/**
 * O CPU por jogador depois de uma volta: sobe logo que uma volta sai mais cara,
 * desce devagar quando sai mais barata. Uma volta de manutenção (a limpeza
 * diária) sai cara e encolhe as seguintes — é o lado seguro.
 */
export function cpuPorJogadorDepoisDaVolta(anterior: number | null, cpuMs: number, jogadores: number): number | null {
  if (jogadores < MINIMO_PARA_MEDIR || !(cpuMs > 0)) return anterior;
  const medido = cpuMs / jogadores;
  const novo = anterior === null || !(anterior > 0) || medido >= anterior ? medido : anterior * 0.7 + medido * 0.3;
  return Math.round(novo * 100) / 100;
}

/** As estatísticas só se refazem enquanto o dia não estiver gasto. */
export function orcamentoEsgotado(hoje: Readonly<GastoDoDia>, orcamentoDiarioMs = ORCAMENTO_DIARIO_MS) {
  return gastoTotal(hoje) >= orcamentoDiarioMs;
}

/**
 * Quando refazer um resumo das estatísticas que já existe (v195).
 *
 * Os números só mudam quando uma volta da recolha grava partidas novas — uma
 * vez por hora. Até à v194 cada resumo refazia-se 10 minutos depois do último,
 * houvesse ou não partidas novas: até seis contas por hora por página aberta,
 * cada uma a ler as partidas dos 30 dias inteiros (~50 µs por partida, medido).
 * Com mais partidas recolhidas, era aqui que o CPU grátis acabava.
 *
 * Agora: só depois de uma recolha posterior à última conta (e nunca antes de
 * 10 minutos), ou ao fim de 6 horas sem nenhuma, porque a janela dos 30 dias
 * anda. O peso das partidas decai ao mesmo ritmo para todas, por isso as taxas
 * não mudam com o tempo sozinho. Com o CPU do dia gasto, fica a última conta.
 */
export const INTERVALO_MINIMO_DOS_RESUMOS_MS = 10 * 60_000;
export const IDADE_MAXIMA_SEM_RECOLHA_MS = 6 * 3_600_000;

export function precisaDeRecalcular(p: { geradoEm: number; agora: number; ultimaRecolha: number | null; esgotado: boolean }) {
  const idade = p.agora - p.geradoEm;
  if (p.esgotado || idade < INTERVALO_MINIMO_DOS_RESUMOS_MS) return false;
  if (idade >= IDADE_MAXIMA_SEM_RECOLHA_MS) return true;
  return p.ultimaRecolha !== null && p.ultimaRecolha > p.geradoEm;
}
