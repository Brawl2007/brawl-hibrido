/**
 * A rotação Ranked tirada das partidas que o próprio site recolhe da API
 * oficial da Supercell.
 *
 * POR QUE ISTO EXISTE
 *
 * A cada temporada a Supercell troca os mapas do Ranked. Até aqui o site só
 * sabia a lista nova por três caminhos, todos de fora: o índice do TopBrawl (que
 * já recusou pedidos vindos do alojamento durante meses), a leitura pela
 * extensão no navegador (que precisa de alguém a abri-la) e, no fim, a lista
 * escrita à mão no projeto — que fica velha no dia em que a temporada muda.
 *
 * Mas o site recolhe, de hora a hora, milhares de partidas Ranked a sério, e
 * cada uma diz em que mapa foi jogada. A rotação é simplesmente o conjunto de
 * mapas onde se está a jogar Ranked agora. Medido em produção (novembro de
 * 2026): 60 537 partidas em 7 dias, todas em exatamente 24 mapas — quatro por
 * modo —, com 400 a 500 partidas por mapa por dia. Os dois mapas que a lista à
 * mão ainda tinha (Beach Ball e Spiraling Out) não tiveram uma única partida.
 *
 * A REGRA
 *
 * - Conta-se hoje (UTC). Se hoje ainda há poucas partidas, junta-se ontem; assim
 *   uma troca de temporada aparece no próprio dia, e de madrugada não se decide
 *   com meia dúzia de jogos.
 * - Um mapa entra se tiver pelo menos `MINIMO_DE_PARTIDAS` partidas e pelo menos
 *   `FRACAO_MINIMA` do total: um mapa de verdade anda nos 4%; um engano não.
 * - O nome vem da própria API (guardado pela recolha); na falta dele, da lista
 *   do projeto. Um mapa sem nome nenhum fica de fora, em vez de entrar como
 *   «Mapa 15000xxx».
 * - Só é uma leitura completa com `MIN_PLAUSIBLE_MAPS` mapas. Abaixo disso
 *   (recolha parada, chave da API em baixo) é incompleta e decide o resto da
 *   cadeia, como antes — a ausência de partidas nunca apaga a rotação.
 *
 * Esta função só decide: não vai à base nem à rede. É por isso que se testa.
 */
import { MIN_PLAUSIBLE_MAPS, MODE_BY_LABEL, brawlPlanetSlug, type DiscoveredRankedMap, type RankedRotationReading } from "./rankedRotationSource";

export type PartidasDoMapa = { mapId: string; mode: string; partidas: number };

/** Um mapa com menos partidas do que isto, na janela, não conta. */
export const MINIMO_DE_PARTIDAS = 20;
/** Nem com menos do que esta parte do total (um mapa da rotação anda nos 4%). */
export const FRACAO_MINIMA = 0.01;
/** Com pelo menos isto hoje, decide-se só com hoje. */
export const MINIMO_PARA_DECIDIR_SO_COM_HOJE = 1500;

const ORDEM_DOS_MODOS = ["gem-grab", "brawl-ball", "heist", "bounty", "hot-zone", "knockout"];

function somar(linhas: readonly PartidasDoMapa[], destino = new Map<string, PartidasDoMapa>()) {
  for (const linha of linhas) {
    if (!linha?.mapId) continue;
    const modo = (linha.mode ?? "").replace(/[^a-z0-9]/gi, "").toLowerCase();
    const chave = `${linha.mapId}|${modo}`;
    const atual = destino.get(chave);
    const partidas = Number(linha.partidas) || 0;
    if (atual) atual.partidas += partidas;
    else destino.set(chave, { mapId: String(linha.mapId), mode: modo, partidas });
  }
  return destino;
}

export function rotacaoDasPartidas(
  hoje: readonly PartidasDoMapa[],
  ontem: readonly PartidasDoMapa[],
  nomesDaApi: Readonly<Record<string, string>>,
  listaDoProjeto: ReadonlyArray<readonly [string, string, string]>,
): RankedRotationReading {
  const deHoje = somar(hoje);
  const totalDeHoje = [...deHoje.values()].reduce((soma, linha) => soma + linha.partidas, 0);
  const soHoje = totalDeHoje >= MINIMO_PARA_DECIDIR_SO_COM_HOJE;
  const contagem = soHoje ? deHoje : somar(ontem, somar(hoje));
  const total = [...contagem.values()].reduce((soma, linha) => soma + linha.partidas, 0);
  const limiar = Math.max(MINIMO_DE_PARTIDAS, Math.ceil(total * FRACAO_MINIMA));
  const doProjeto = new Map(listaDoProjeto.map(([nome, id, slug]) => [id, { nome, slug }]));

  // Um mapa com dois modos na contagem (não devia acontecer) fica com o que tem mais partidas.
  const porMapa = new Map<string, PartidasDoMapa>();
  for (const linha of contagem.values()) {
    if (linha.partidas < limiar) continue;
    const atual = porMapa.get(linha.mapId);
    if (!atual || linha.partidas > atual.partidas) porMapa.set(linha.mapId, linha);
  }

  const semNome: string[] = [];
  const maps: DiscoveredRankedMap[] = [];
  for (const linha of porMapa.values()) {
    const conhecido = doProjeto.get(linha.mapId);
    const nome = (nomesDaApi[linha.mapId] ?? conhecido?.nome ?? "").trim();
    if (!nome) { semNome.push(linha.mapId); continue; }
    const modo = MODE_BY_LABEL[linha.mode];
    maps.push({
      name: nome,
      id: linha.mapId,
      mode: modo?.mode,
      modeId: modo?.modeId,
      planetSlug: conhecido?.slug ?? brawlPlanetSlug(nome, modo?.modeId),
    });
  }
  maps.sort((a, b) => {
    const porModo = ORDEM_DOS_MODOS.indexOf(a.modeId ?? "") - ORDEM_DOS_MODOS.indexOf(b.modeId ?? "");
    return porModo || a.name.localeCompare(b.name);
  });

  const janela = soHoje ? "hoje" : "hoje e ontem";
  const notas = [`Rotação tirada de ${total} partidas Ranked da API oficial (${janela}).`];
  if (semNome.length) notas.push(`${semNome.length} mapa(s) sem nome ficaram de fora: ${semNome.join(", ")}.`);
  const complete = maps.length >= MIN_PLAUSIBLE_MAPS;
  if (!complete) notas.push(`Só ${maps.length} mapas com partidas suficientes: leitura incompleta.`);
  return { maps, complete, note: notas.join(" ") };
}
