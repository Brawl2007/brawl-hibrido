import { diagnosticoDasPartidas } from "./erroDasPartidas";
import { createHash } from "node:crypto";
import {
  fetchOfficialBattleLog,
  fetchOfficialRankedPlayers,
  type FalhaDaLeitura,
  isOfficialApiConfigured,
  type OfficialBattleLogEntry,
} from "./brawlStarsApi";
import {
  acrescentarJogadoresALista,
  expirarPartidasAntigas,
  createObservedMatchCollectionRun,
  getObservedMatchCollectionConfig,
  gravarLeiturasDosJogadores,
  lerEstadoDosJogadores,
  listarJogadoresNaAltura,
  recordObservedBattlesBatch,
  reservarJanelaDasPartidas,
  tirarJogadoresParados,
  tirarJogadoresPorTag,
  updateObservedMatchCollectionConfig,
  updateObservedMatchCollectionRun,
  type ObservedMatchupDelta,
} from "./db";
import {
  LIMITE_DA_LISTA,
  LUGARES_DA_BOLA_DE_NEVE,
  TEMPO_SEM_RANKED_PARA_SAIR_MS,
  escolherLeituras,
  normalizarTag,
  proximaLeitura,
  type PartidaDoHistorico,
} from "./bolaDeNeve";
import { RANKED_MAP_SOURCES } from "@shared/rankedMaps";
import { getSetting, getSettingFresh, setSetting } from "./appSettings";
import { ajustarRitmoDaRecolha, lerRitmo, lugaresDaListaNaVolta, RITMO_INICIAL } from "./ritmoDaRecolha";
import { avancarMigracao, DIAS_NOS_PACOTES, lerArmazenamento } from "./migracaoCompacta";
import { compactarDiasFechados, expirarPacotes, gravarEmPacotes } from "./pacotesDePartidas";
import { diaDaBatalha, diaMenos } from "@shared/partidasCompactas";
import { rankDaPartida } from "@shared/ranksDoRanked";
import { inicioDaJanelaDasPartidas, podeRecolherAgora, proximaHoraDasPartidas, RECOLHA_PRESA_MS } from "@shared/agendamentoPartidas";
import { cpuPorJogadorDepoisDaVolta, planoDaVolta, type OrigemDaVolta, type PlanoDaVolta } from "@shared/orcamentoDeCpu";
import { comecarMedidaDeCpu, contarVolta, cpuDesde, guardarCpuPorJogador, lerGastos, orcamentoDiarioMs, somarCpu } from "./cpuDoSite";
export { podeRecolherAgora } from "@shared/agendamentoPartidas";

/**
 * Quantos jogadores cada recolha lê, e quantos de cada vez.
 *
 * Eram 12, três a três: umas dezenas de partidas por dia, e nem essas eram do
 * modo certo (ver `TIPOS_DO_RANKED`). Com a recolha a cada 15 minutos, 120
 * jogadores por volta dão milhares de partidas por semana. O limite de tempo
 * garante que a função da Vercel acaba sempre a tempo de gravar.
 */
export const JOGADORES_POR_RECOLHA = 120;
/** A recolha de hoje começa em 240 jogadores e sobe sozinha: ver `ritmoDaRecolha.ts`. */
export const CHAVE_DO_RITMO = "ritmoDaRecolha";
export const CHAVE_DA_ULTIMA_VOLTA = "ultimaVoltaDaRecolha";
const TEMPO_MAXIMO_A_LER_MS = 60_000;

/**
 * Os tipos de batalha do modo Ranked na API oficial.
 *
 * POR QUE ISTO ESTÁ ESCRITO
 *
 * Na API, `"ranked"` NÃO é o modo Ranked: é o nome antigo dos jogos de
 * troféus. O modo competitivo com draft (o antigo Power League) chama-se
 * `soloRanked` quando se entra sozinho e `teamRanked` em equipa. A recolha
 * antiga aceitava só `"ranked"` e recusava `soloRanked` — juntava jogos de
 * troféus e deitava fora os do Ranked.
 */
export const TIPOS_DO_RANKED = new Set(["soloranked", "teamranked"]);

/**
 * Onde ir buscar jogadores. Os melhores de cada país jogam o Ranked de topo;
 * cada recolha usa o global mais três países, em rotação, para não ler sempre
 * os mesmos. Desde a v160, metade dos lugares vai para a bola de neve
 * (`bolaDeNeve.ts`): os jogadores vistos nas partidas Ranked lidas.
 */
export const PAISES_DA_RECOLHA = ["BR", "US", "MX", "FR", "DE", "ES", "IT", "PT", "TR", "KR", "JP", "PL", "AR", "CL", "CO", "PE", "GB", "UA", "ID", "PH", "VN", "TH", "SA", "EG", "MA", "CA"] as const;

/** A volta desta recolha: muda de 15 em 15 minutos, para rodar países e jogadores. */
export function voltaDaRecolha(agora = new Date()) {
  return Math.floor(agora.getTime() / 900_000);
}

export function paisesDaVolta(volta: number, quantos = 3) {
  return Array.from({ length: quantos }, (_, i) => PAISES_DA_RECOLHA[(volta * quantos + i) % PAISES_DA_RECOLHA.length]);
}

/** Uma fatia do conjunto de jogadores, diferente a cada volta, sem repetidos. */
export function jogadoresDaVolta(tags: readonly string[], volta: number, quantos = JOGADORES_POR_RECOLHA) {
  const unicos = Array.from(new Set(tags.map((tag) => tag.trim().toUpperCase()).filter(Boolean)));
  if (unicos.length <= quantos) return unicos;
  const inicio = (volta * quantos) % unicos.length;
  return Array.from({ length: quantos }, (_, i) => unicos[(inicio + i) % unicos.length]);
}

export type ObservedCollectionTrigger = "scheduled" | "manual" | "bootstrap";
export type NormalizedObservedBattle = {
  fingerprint: string;
  battleTime: Date;
  mapId: string;
  mode: string;
  eventType: string;
  winningTeam: string[];
  todosNivel11: boolean;
  losingTeam: string[];
  sourcePlayerTag: string;
  deltas: ObservedMatchupDelta[];
  /** Nível de rank dos seis jogadores, quando a API o dá. */
  rank: { min: number; max: number; medio: number } | null;
};

function normalizeBrawlerName(value: string | undefined) {
  return value?.trim().replace(/\s+/g, " ") ?? "";
}

export function normalizeObservedMode(value: string | undefined) {
  return (value ?? "").replace(/[^a-z0-9]/gi, "").toLowerCase();
}

export function resolveObservedMapId(mapName: string) {
  return RANKED_MAP_SOURCES.find(([name]) => name.toLocaleLowerCase() === mapName.toLocaleLowerCase())?.[1] ?? null;
}

function normalizeTeam(team: Array<{ brawler?: { name?: string } }>) {
  return team.map(member => normalizeBrawlerName(member.brawler?.name)).filter(Boolean).sort();
}

function teamContainsPlayer(team: Array<{ tag?: string }>, tag: string) {
  return team.some(member => member.tag?.toLocaleUpperCase() === tag.toLocaleUpperCase());
}

function parseBattleTime(value: string | undefined) {
  if (!value || !/^\d{8}T\d{6}\.\d{3}Z$/.test(value)) return null;
  const normalized = `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}T${value.slice(9, 11)}:${value.slice(11, 13)}:${value.slice(13, 15)}.${value.slice(16, 19)}Z`;
  const date = new Date(normalized);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function createMatchupDeltas(
  mapId: string,
  mode: string,
  winners: readonly string[],
  losers: readonly string[]
) {
  const deltas: ObservedMatchupDelta[] = [];
  for (const winner of winners) {
    for (const loser of losers) {
      deltas.push({ mapId, mode, brawler: winner, opponent: loser, wins: 1, losses: 0 });
      deltas.push({ mapId, mode, brawler: loser, opponent: winner, wins: 0, losses: 1 });
    }
  }
  return deltas;
}

/** Aceita somente resultado Ranked com duas equipas e vencedor identificável pela fonte observada. */
export function normalizeObservedBattle(
  entry: OfficialBattleLogEntry,
  sourcePlayerTag: string
): NormalizedObservedBattle | null {
  const battle = entry.battle;
  const event = entry.event;
  const result = battle?.result?.toLowerCase();
  if (!battle?.type || !TIPOS_DO_RANKED.has(battle.type.toLowerCase()) || (result !== "victory" && result !== "defeat")) return null;
  if (!event?.id || !event.mode || !Array.isArray(battle.teams) || battle.teams.length !== 2) return null;

  const sourceTeamIndex = battle.teams.findIndex(team => teamContainsPlayer(team, sourcePlayerTag));
  if (sourceTeamIndex < 0) return null;
  const battleTime = parseBattleTime(entry.battleTime);
  if (!battleTime) return null;

  const sourceTeam = normalizeTeam(battle.teams[sourceTeamIndex]);
  const otherTeam = normalizeTeam(battle.teams[sourceTeamIndex === 0 ? 1 : 0]);
  if (!sourceTeam.length || !otherTeam.length) return null;
  const sourceWon = result === "victory";
  const winningTeam = sourceWon ? sourceTeam : otherTeam;
  const losingTeam = sourceWon ? otherTeam : sourceTeam;
  const mapId = String(event.id);
  const mode = normalizeObservedMode(event.mode);
  const fingerprintPayload = [
    battleTime.toISOString(),
    mapId,
    mode,
    winningTeam.join(","),
    losingTeam.join(","),
  ].join("|");

  return {
    fingerprint: createHash("sha256").update(fingerprintPayload).digest("hex"),
    battleTime,
    mapId,
    mode,
    eventType: battle.type,
    winningTeam,
    losingTeam,
    sourcePlayerTag,
    todosNivel11: battle.teams.flat().length === 6 && battle.teams.flat().every((jogador) => jogador.brawler?.power === 11),
    deltas: createMatchupDeltas(mapId, mode, winningTeam, losingTeam),
    rank: rankDaPartida(battle.teams.flat().map((jogador) => jogador.brawler?.trophies)),
  };
}

/** O histórico de um jogador como a bola de neve o lê: quando foi cada partida e se era Ranked. */
export function partidasDoHistorico(entries: readonly OfficialBattleLogEntry[]): PartidaDoHistorico[] {
  return entries.flatMap((entry) => {
    const quando = parseBattleTime(entry.battleTime);
    return quando ? [{ quando, ranked: TIPOS_DO_RANKED.has(entry.battle?.type?.toLowerCase() ?? "") }] : [];
  });
}

/** Os códigos dos jogadores das partidas Ranked de um histórico — os candidatos à lista. */
export function tagsDasPartidasRanked(entries: readonly OfficialBattleLogEntry[]) {
  const tags = new Set<string>();
  for (const entry of entries) {
    if (!TIPOS_DO_RANKED.has(entry.battle?.type?.toLowerCase() ?? "")) continue;
    for (const jogador of entry.battle?.teams?.flat() ?? []) {
      const tag = normalizarTag(jogador.tag);
      if (tag) tags.add(tag);
    }
  }
  return Array.from(tags);
}

/**
 * Depois de ler: marca quando voltar a ler cada um, tira quem parou e junta à
 * lista os jogadores novos das partidas Ranked.
 */
async function atualizarBolaDeNeve(logs: ReadonlyArray<{ tag: string; entries: OfficialBattleLogEntry[] }>, agora: Date) {
  const lidos = logs.map(({ tag }) => normalizarTag(tag)).filter((tag): tag is string => Boolean(tag));
  const estado = await lerEstadoDosJogadores(lidos);
  const leituras = logs.flatMap(({ tag, entries }) => {
    const normal = normalizarTag(tag);
    if (!normal) return [];
    const anterior = estado.get(normal);
    const leitura = proximaLeitura(partidasDoHistorico(entries), anterior, agora);
    // Quem veio dos rankings só entra na lista se joga mesmo Ranked.
    return anterior || leitura.rankedNovas > 0 ? [{ tag: normal, ...leitura }] : [];
  });
  await gravarLeiturasDosJogadores(leituras);
  await tirarJogadoresParados(new Date(agora.getTime() - TEMPO_SEM_RANKED_PARA_SAIR_MS));
  const jaLidos = new Set(lidos);
  const vistos = logs.flatMap(({ entries }) => tagsDasPartidasRanked(entries)).filter((tag) => !jaLidos.has(tag));
  return acrescentarJogadoresALista(vistos, LIMITE_DA_LISTA);
}

async function mapWithConcurrency<T, R>(items: readonly T[], task: (item: T) => Promise<R>, prazo = Number.POSITIVE_INFINITY, concorrencia = 8) {
  const results: R[] = [];
  let cursor = 0;
  const worker = async () => {
    // Passado o prazo, não se começa nenhum pedido novo: o que já foi lido grava-se.
    while (cursor < items.length && Date.now() < prazo) {
      const item = items[cursor++];
      results.push(await task(item));
    }
  };
  await Promise.all(Array.from({ length: Math.min(concorrencia, items.length) }, worker));
  return results;
}

export async function collectObservedRankedMatches(
  trigger: ObservedCollectionTrigger,
  reserva?: { startedAt: Date; plano?: PlanoDaVolta | null; origem?: OrigemDaVolta },
) {
  let runId: number | undefined;
  const startedAt = reserva?.startedAt ?? new Date();
  // O CPU desta volta, para o orçamento do plano grátis (v195, `shared/orcamentoDeCpu.ts`).
  const medida = comecarMedidaDeCpu();
  const origem = reserva?.origem ?? "outro";
  try {
    runId = await createObservedMatchCollectionRun(trigger);
    if (!reserva) await updateObservedMatchCollectionConfig({ lastStatus: "running", lastStartedAt: startedAt, lastError: null });
    // Sem chave, a API devolve listas vazias em silêncio; dizê-lo evita procurar o problema no sítio errado.
    if (!isOfficialApiConfigured()) throw Object.assign(new Error("Sem chave da API oficial neste ambiente: guarda-a no painel do Draft (as versões de teste da Vercel não usam a base de dados de produção)."), { code: "OFFICIAL_API_NOT_CONFIGURED" });
    // Onde se gravam as partidas desta volta (ver `migracaoCompacta.ts`). Lido sem
    // cache e antes de gastar pedidos à API: se falhar, a volta falha à vista.
    const armazenamento = await lerArmazenamento();
    const volta = voltaDaRecolha(startedAt);
    // O ritmo desta volta (jogadores e pedidos em simultâneo). Sem estado legível, o inicial.
    const ritmo = await (async () => lerRitmo(await getSettingFresh(CHAVE_DO_RITMO)))().catch(() => ({ ...RITMO_INICIAL }));
    // Quantos se leem de facto: o que o ritmo da API deixa, cortado pelo CPU que resta hoje (v195).
    const lugaresDaVolta = Math.max(1, Math.min(ritmo.jogadores, reserva?.plano?.jogadores || ritmo.jogadores));
    const lugaresDaLista = lugaresDaListaNaVolta(lugaresDaVolta);
    // A bola de neve (ver `bolaDeNeve.ts`). Se a lista falhar, a recolha segue só com os rankings.
    const naAltura = await listarJogadoresNaAltura(startedAt, lugaresDaVolta).catch((erro: unknown) => {
      console.warn("[Partidas] Lista da bola de neve não lida:", erro instanceof Error ? erro.message : erro);
      return [] as string[];
    });
    const listas = await Promise.all(["global", ...paisesDaVolta(volta)].map((pais) => fetchOfficialRankedPlayers(pais)));
    const dosRankings = jogadoresDaVolta(
      listas.flat().map(player => player.tag?.trim()).filter((tag): tag is string => Boolean(tag)),
      volta,
      lugaresDaVolta - Math.min(naAltura.length, lugaresDaLista),
    );
    const escolha = escolherLeituras(dosRankings, naAltura, lugaresDaVolta, lugaresDaLista);
    const players = escolha.tags;
    if (!players.length) throw Object.assign(new Error("A API oficial não devolveu jogadores para a amostra."), { code: "OFFICIAL_API_NO_PLAYERS" });

    const prazo = Date.now() + TEMPO_MAXIMO_A_LER_MS;
    const todasAsLeituras = await mapWithConcurrency(players, async tag => {
      let falha: FalhaDaLeitura | undefined;
      const entries = await fetchOfficialBattleLog(tag, (motivo) => { falha = motivo; });
      return { tag, entries, falha };
    }, prazo, ritmo.concorrencia);
    // Uma leitura que falhou NÃO é um jogador sem partidas Ranked: não entra nas contas
    // da bola de neve (o jogador volta a ser lido na próxima volta) nem nas partidas.
    const falhasPorMotivo: Record<string, number> = {};
    for (const leitura of todasAsLeituras) if (leitura.falha !== undefined) falhasPorMotivo[String(leitura.falha)] = (falhasPorMotivo[String(leitura.falha)] ?? 0) + 1;
    const logs = todasAsLeituras.filter((leitura) => leitura.falha === undefined);
    const limitados = falhasPorMotivo["429"] ?? 0;
    const naoLidos = todasAsLeituras.length - logs.length;
    if (todasAsLeituras.length > 0 && logs.length === 0) {
      console.error("[Partidas] Nenhuma leitura de jogador teve resposta:", JSON.stringify(falhasPorMotivo));
      throw Object.assign(new Error("A API oficial recusou todas as leituras."), { code: "OFFICIAL_API_READS_FAILED" });
    }
    // O código 404 quer dizer que o jogador já não existe: sai da lista.
    const inexistentes = todasAsLeituras.filter((leitura) => leitura.falha === 404).map((leitura) => normalizarTag(leitura.tag)).filter((tag): tag is string => Boolean(tag));
    if (inexistentes.length) await tirarJogadoresPorTag(inexistentes).catch(() => undefined);
    /**
     * Que tipos de batalha a API devolveu, para se poder confirmar no ar que o
     * Ranked está mesmo a ser apanhado (e não os jogos de troféus).
     */
    const tiposVistos: Record<string, number> = {};
    for (const { entries } of logs) {
      for (const entry of entries) {
        const tipo = entry.battle?.type ?? "sem tipo";
        tiposVistos[tipo] = (tiposVistos[tipo] ?? 0) + 1;
      }
    }
    await guardarNomesDosMapas(logs.flatMap(({ entries }) => entries)).catch(() => undefined);
    const corte = new Date(startedAt.getTime() - 30 * 86_400_000);
    const candidates = logs.flatMap(({ tag, entries }) =>
      entries.map(entry => normalizeObservedBattle(entry, tag)).filter((battle): battle is NormalizedObservedBattle => Boolean(battle) && battle!.battleTime >= corte)
    );

    const { battlesInserted, pairObservations } = armazenamento === "compacto"
      ? await (async () => {
        const { novas } = await gravarEmPacotes(candidates.map(candidate => ({
          mapId: candidate.mapId,
          mode: candidate.mode,
          batalha: {
            t: Math.floor(candidate.battleTime.getTime() / 1000),
            vencedores: candidate.winningTeam,
            derrotados: candidate.losingTeam,
            rank: candidate.rank?.medio ?? 0,
            nivel11: candidate.todosNivel11,
          },
        })));
        // Cada 3 contra 3 daria 18 observações de par: aqui já não são guardadas.
        return { battlesInserted: novas, pairObservations: novas * 18 };
      })()
      : await recordObservedBattlesBatch(
      candidates.map(candidate => ({
        battle: {
          fingerprint: candidate.fingerprint,
          battleTime: candidate.battleTime,
          mapId: candidate.mapId,
          mode: candidate.mode,
          eventType: candidate.eventType,
          winningTeam: JSON.stringify(candidate.winningTeam),
          losingTeam: JSON.stringify(candidate.losingTeam),
          sourcePlayerTag: candidate.sourcePlayerTag,
        },
        deltas: candidate.deltas,
        rank: candidate.rank,
        todosNivel11: candidate.todosNivel11,
      })),
    );
    const bolaDeNeve = await atualizarBolaDeNeve(logs, startedAt).catch((erro: unknown) => {
      console.warn("[Partidas] Bola de neve não atualizada:", erro instanceof Error ? erro.message : erro);
      return { acrescentados: 0, naLista: null as number | null };
    });
    /** Os níveis de rank vistos, para confirmar a correspondência com os ranks no ar. */
    const niveisVistos: Record<string, number> = {};
    for (const candidate of candidates) {
      const chave = candidate.rank ? String(candidate.rank.medio) : "sem rank";
      niveisVistos[chave] = (niveisVistos[chave] ?? 0) + 1;
    }

    // Falhar a manutenção não transforma uma recolha já gravada numa falha.
    const retencao = await (async () => {
      if (armazenamento === "compacto") {
        const hoje = diaDaBatalha(Math.floor(startedAt.getTime() / 1000));
        const chave = "ultimaLimpezaDosPacotes";
        // Partes de dias já fechados juntam-se sempre; a expiração é diária.
        const juntadas = await compactarDiasFechados(hoje, 25, Date.now() + 20_000);
        if ((await getSetting(chave)) !== hoje) {
          await expirarPacotes(diaMenos(hoje, DIAS_NOS_PACOTES));
          await setSetting(chave, hoje);
        }
        return { pacotes: true, ...juntadas };
      }
      // Durante a migração o histórico antigo não expira: a conferência final compara contagens.
      if (armazenamento === "a_migrar") return { adiada: true, motivo: "migração em curso" };
      const chave = "ultimaLimpezaCompletaDasPartidas";
      const ultima = Number(await getSetting(chave));
      // Sem índice global por data, não varrer a tabela 96 vezes por dia
      // quando não há nada expirado. Com backlog, continuar em cada recolha.
      if (ultima > 0 && startedAt.getTime() - ultima < 86_400_000) return { adiada: true };
      const resultado = await expirarPartidasAntigas(startedAt);
      if (resultado.removidas < 3000) await setSetting(chave, String(startedAt.getTime()));
      return resultado;
    })().catch((erro: unknown) => {
      console.error("[Partidas] Retenção de 30 dias falhou:", diagnosticoDasPartidas(erro).errorCode);
      return { removidas: 0, erro: "Limpeza pendente; será tentada na próxima recolha." };
    });
    console.log("[Partidas] Retenção:", JSON.stringify(retencao));
    // A cópia para os pacotes nunca faz falhar uma recolha já gravada.
    const migracao = armazenamento === "compacto" ? null : await avancarMigracao(startedAt, Date.now() + 25_000).catch((erro: unknown) => {
      console.warn("[Partidas] Migração para pacotes adiada:", diagnosticoDasPartidas(erro).errorCode);
      return null;
    });
    if (migracao) console.log("[Partidas] Migração:", JSON.stringify(migracao));
    const completedAt = new Date();
    await updateObservedMatchCollectionRun(runId ?? 0, {
      status: "success",
      playersSampled: logs.length,
      battlesFetched: logs.reduce((total, log) => total + log.entries.length, 0),
      battlesInserted,
      pairObservations,
      completedAt,
    });
    await updateObservedMatchCollectionConfig({ lastStatus: "success", lastCompletedAt: completedAt, lastError: null });
    const resumoDaBola = { lidosDaLista: escolha.daLista, lidosDosRankings: escolha.dosRankings, ...bolaDeNeve };
    // O ritmo da volta seguinte, e o que aconteceu nesta (para o painel de estado). Nunca faz falhar a volta.
    // Uma volta cortada pelo CPU não prova que a API aguenta mais: o ritmo só sobe com a volta inteira.
    const proximoRitmo = ajustarRitmoDaRecolha(ritmo, { pedidos: todasAsLeituras.length, limitados, falhas: naoLidos - limitados, completa: todasAsLeituras.length === players.length, podeSubir: armazenamento === "compacto" && lugaresDaVolta >= ritmo.jogadores });
    const cpuMs = cpuDesde(medida);
    const cpuPorJogadorMs = cpuPorJogadorDepoisDaVolta(reserva?.plano?.cpuPorJogadorMs ?? null, cpuMs, todasAsLeituras.length);
    const cpu = {
      voltaMs: cpuMs,
      porJogadorMs: cpuPorJogadorMs,
      hojeMs: (reserva?.plano?.gastoHojeMs ?? 0) + cpuMs,
      orcamentoDiarioMs: reserva?.plano?.orcamentoDiarioMs ?? orcamentoDiarioMs(),
      jogadores: lugaresDaVolta,
      teto: ritmo.jogadores,
    };
    await Promise.all([
      setSetting(CHAVE_DO_RITMO, JSON.stringify(proximoRitmo)),
      setSetting(CHAVE_DA_ULTIMA_VOLTA, JSON.stringify({
        em: completedAt.toISOString(), pedidos: players.length, lidos: logs.length, falhas: falhasPorMotivo, novas: battlesInserted, ritmo, proximoRitmo, cpu, origem,
      })),
      somarCpu("recolha", cpuMs, startedAt),
      contarVolta(origem, startedAt),
      guardarCpuPorJogador(cpuPorJogadorMs),
    ]).catch((erro: unknown) => console.warn("[Partidas] Ritmo não guardado:", erro instanceof Error ? erro.message : erro));
    console.log(`[Partidas] ${logs.length} jogadores lidos (${naoLidos} sem resposta: ${JSON.stringify(falhasPorMotivo)}) · ${candidates.length} partidas Ranked · ${battlesInserted} novas · bola de neve: ${JSON.stringify(resumoDaBola)} · ritmo: ${JSON.stringify(ritmo)} → ${JSON.stringify(proximoRitmo)} · CPU: ${cpuMs} ms (${cpuPorJogadorMs ?? "?"} ms/jogador) · origem: ${origem} · tipos: ${JSON.stringify(tiposVistos)}`);
    return { ok: true as const, playersSampled: logs.length, rankedFound: candidates.length, battlesInserted, pairObservations, tiposVistos, niveisVistos, bolaDeNeve: resumoDaBola, armazenamento: migracao?.armazenamento ?? armazenamento, falhas: falhasPorMotivo, ritmo: proximoRitmo, cpu, origem };
  } catch (error) {
    const diagnostico = diagnosticoDasPartidas(error);
    const completedAt = new Date();
    // Se a base recusa escritas, registar a falha também pode falhar. Não perde
    // o diagnóstico original nem deixa a promessa rejeitada por esse motivo.
    const registos = await Promise.allSettled([
      updateObservedMatchCollectionRun(runId ?? 0, { status: "failed", completedAt, error: diagnostico.error }),
      updateObservedMatchCollectionConfig({ lastStatus: "failed", lastCompletedAt: completedAt, lastError: diagnostico.error }),
      // Uma volta falhada também gastou CPU.
      somarCpu("recolha", cpuDesde(medida), startedAt),
    ]);
    console.error("[Partidas] Recolha falhou:", diagnostico.errorCode,
      registos.some((resultado) => resultado.status === "rejected") ? "Não foi possível guardar o estado da falha." : "Estado da falha guardado.");
    return { ok: false as const, ...diagnostico };
  }
}

/**
 * O plano da volta pelo CPU que resta hoje (v195). Sem leitura do orçamento, a
 * volta corre como antes: o ritmo da API continua a mandar.
 */
async function planearVolta(agora: Date): Promise<PlanoDaVolta | null> {
  try {
    const [texto, gastos] = await Promise.all([getSettingFresh(CHAVE_DO_RITMO), lerGastos(agora)]);
    return planoDaVolta({
      agora, hoje: gastos.hoje, ontem: gastos.ontem, cpuPorJogadorMs: gastos.cpuPorJogadorMs,
      teto: lerRitmo(texto).jogadores, orcamentoDiarioMs: gastos.orcamentoDiarioMs,
    });
  } catch (erro) {
    console.warn("[Partidas] Orçamento de CPU não lido; a volta segue o ritmo:", erro instanceof Error ? erro.message : erro);
    return null;
  }
}

/** Uma volta por hora. A base arbitra chamadas concorrentes. */
export async function recolherSeForAltura(trigger: ObservedCollectionTrigger = "scheduled", origem: OrigemDaVolta = "outro") {
  if (!isOfficialApiConfigured()) return { ok: false as const, errorCode: "OFFICIAL_API_NOT_CONFIGURED", error: "Sem chave da API oficial para recolher partidas." };
  const startedAt = new Date();
  // Com o CPU grátis de hoje gasto, nem se reserva a hora: a chamada seguinte volta a ver.
  const plano = await planearVolta(startedAt);
  if (plano && plano.jogadores === 0) {
    console.log(`[Partidas] Volta adiada pelo orçamento de CPU: ${plano.motivo}`);
    return { ok: false as const, saltada: true as const, motivo: plano.motivo ?? "Sem CPU para uma volta nesta hora.", proximaPrevista: proximaHoraDasPartidas(startedAt).toISOString(), cpu: plano };
  }
  let reservada: boolean;
  try {
    reservada = await reservarJanelaDasPartidas(inicioDaJanelaDasPartidas(startedAt), startedAt, new Date(startedAt.getTime() - RECOLHA_PRESA_MS));
  } catch (erro) {
    const diagnostico = diagnosticoDasPartidas(erro);
    console.error("[Partidas] Reserva falhou:", diagnostico.errorCode);
    return { ok: false as const, etapa: "reserva" as const, ...diagnostico };
  }
  if (!reservada) {
    const config = await getObservedMatchCollectionConfig();
    const altura = podeRecolherAgora(config, startedAt);
    return { ok: false as const, saltada: true as const,
      motivo: altura.pode ? "Outra chamada reservou esta hora." : altura.motivo,
      proximaPrevista: altura.proximaPrevista };
  }
  return collectObservedRankedMatches(trigger, { startedAt, plano, origem });
}

/**
 * Nome de cada mapa, pelo número que a API lhe dá.
 *
 * A partida guarda só o número do mapa. A lista de mapas do projeto conhece os
 * da rotação, mas a rotação muda — e um mapa novo aparecia na página como
 * «Mapa 15000xxx». A API diz o nome em cada partida; guarda-se aqui.
 */
export const NOMES_DOS_MAPAS_SETTING = "nomesDosMapasObservados";

export async function lerNomesDosMapas(): Promise<Record<string, string>> {
  try {
    const guardado = await getSetting(NOMES_DOS_MAPAS_SETTING);
    const lido = guardado ? JSON.parse(guardado) : {};
    return lido && typeof lido === "object" ? lido as Record<string, string> : {};
  } catch {
    return {};
  }
}

async function guardarNomesDosMapas(entradas: readonly OfficialBattleLogEntry[]) {
  const novos: Record<string, string> = {};
  for (const entrada of entradas) {
    const id = entrada.event?.id;
    const nome = entrada.event?.map?.trim();
    if (id && nome) novos[String(id)] = nome;
  }
  if (!Object.keys(novos).length) return;
  const atuais = await lerNomesDosMapas();
  if (Object.entries(novos).every(([id, nome]) => atuais[id] === nome)) return;
  await setSetting(NOMES_DOS_MAPAS_SETTING, JSON.stringify({ ...atuais, ...novos }));
}

