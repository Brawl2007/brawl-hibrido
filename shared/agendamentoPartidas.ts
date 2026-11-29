/** Partidas têm um relógio próprio; o cron diário dos mapas não as agenda. */
// De hora a hora desde a v190: a cada 15 minutos passava o limite de CPU do Hobby da Vercel.
export const INTERVALO_DAS_PARTIDAS_MS = 60 * 60_000;
export const RECOLHA_PRESA_MS = 10 * 60_000;
// Alguns agendadores enviam o pedido segundos antes do minuto marcado.
const MARGEM_DO_AGENDADOR_MS = 30_000;
const MARGEM_DO_ALERTA_MS = 90_000;

/**
 * Quem pede a volta de cada hora (v195).
 *
 * Até à v194 era só o GitHub Actions, e o GitHub descarta agendamentos quando
 * tem muito trabalho: em novembro de 2026 a volta "de hora a hora" correu uma
 * vez a cada 5 a 9 horas — 11 voltas em 4 dias, ~6 mil partidas cada, com 49 mil
 * jogadores à espera de leitura. Agora a Vercel pede-a (`schedules` no
 * `vercel.json`; no plano grátis chega até 15 minutos depois da hora marcada)
 * e o GitHub fica de reserva, ao minuto 07. Pedirem os dois na mesma hora não
 * faz mal: só a primeira chamada de cada hora recolhe.
 */
export const AGENDAMENTO_DAS_PARTIDAS = {
  intervaloMinutos: 60,
  /** O do GitHub Actions, de reserva. */
  cron: "7 * * * *",
  /** O da Vercel, o principal. */
  cronDaVercel: "0 * * * *",
  descricao: "uma vez por hora: pedida pela Vercel, com o GitHub Actions de reserva",
  fonte: "vercel.json (schedules) e .github/workflows/recolher-partidas.yml (reserva)",
  horarioPrincipal: "entre o minuto 00 e o 15 de cada hora",
} as const;

/**
 * De onde veio o pedido, para o painel saber qual dos agendadores está a
 * trabalhar. A Vercel manda o `CRON_SECRET` no cabeçalho `Authorization`; o
 * GitHub identifica-se no `User-Agent` (ver o workflow). Não é autenticação: a
 * rota é pública de propósito, e o que a protege é uma volta por hora.
 */
export function origemDoPedido(cabecalhos: { authorization?: string | null; userAgent?: string | null }, segredo?: string | null) {
  const esperado = (segredo ?? "").trim();
  if (esperado && cabecalhos.authorization === `Bearer ${esperado}`) return "vercel" as const;
  const agente = cabecalhos.userAgent ?? "";
  if (/github/i.test(agente)) return "github" as const;
  if (/vercel/i.test(agente)) return "vercel" as const;
  return "outro" as const;
}

type EstadoGuardado = {
  lastStatus?: string | null;
  lastStartedAt?: Date | string | null;
  lastCompletedAt?: Date | string | null;
  lastError?: string | null;
};

function instante(valor: Date | string | null | undefined) {
  const ms = valor ? new Date(valor).getTime() : NaN;
  return Number.isFinite(ms) ? ms : null;
}

/** Uma janela por hora, sem saltar uma volta por poucos segundos de variação. */
export function inicioDaJanelaDasPartidas(agora = new Date()) {
  return new Date(Math.floor((agora.getTime() + MARGEM_DO_AGENDADOR_MS) / INTERVALO_DAS_PARTIDAS_MS)
    * INTERVALO_DAS_PARTIDAS_MS - MARGEM_DO_AGENDADOR_MS);
}

export function proximaHoraDasPartidas(desde = new Date()) {
  return new Date(inicioDaJanelaDasPartidas(desde).getTime() + MARGEM_DO_AGENDADOR_MS + INTERVALO_DAS_PARTIDAS_MS);
}

export function podeRecolherAgora(config: EstadoGuardado | undefined, agora = new Date()) {
  const inicio = instante(config?.lastStartedAt);
  const proximaPrevista = proximaHoraDasPartidas(inicio === null ? agora : new Date(inicio)).toISOString();
  if (inicio !== null && config?.lastStatus === "running" && agora.getTime() - inicio < RECOLHA_PRESA_MS) {
    return { pode: false as const, motivo: "Já há uma recolha a correr.", proximaPrevista };
  }
  if (inicio !== null && inicio >= inicioDaJanelaDasPartidas(agora).getTime()) {
    return { pode: false as const, motivo: "Esta hora já teve uma recolha.", proximaPrevista };
  }
  return { pode: true as const, proximaPrevista };
}

/** Descreve o que aconteceu; uma hora prevista não é prova de execução. */
export function estadoDaCadenciaDasPartidas(config: EstadoGuardado | undefined, temChave: boolean, agora = new Date()) {
  const inicio = instante(config?.lastStartedAt);
  const concluida = instante(config?.lastCompletedAt);
  const proxima = proximaHoraDasPartidas(inicio === null ? agora : new Date(inicio));
  const atrasada = inicio !== null && agora.getTime() > proxima.getTime() + MARGEM_DO_ALERTA_MS;
  const aCorrer = config?.lastStatus === "running" && inicio !== null && agora.getTime() - inicio < RECOLHA_PRESA_MS;
  const estado = !temChave ? "sem_chave" : inicio === null ? "sem_recolhas"
    : aCorrer ? "a_recolher" : config?.lastStatus === "failed" ? "falhou"
    : atrasada || config?.lastStatus === "running" ? "atrasada" : "em_dia";
  return {
    estado,
    intervaloMinutos: INTERVALO_DAS_PARTIDAS_MS / 60_000,
    ultimaTentativa: inicio === null ? null : new Date(inicio).toISOString(),
    ultimaConclusao: config?.lastStatus === "success" && concluida !== null ? new Date(concluida).toISOString() : null,
    proximaPrevista: proxima.toISOString(),
    erro: config?.lastError ?? null,
  };
}
