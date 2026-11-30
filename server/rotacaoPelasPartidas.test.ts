import { describe, expect, it } from "vitest";
import { decodificarEntidades, nomeLimpo } from "@shared/entidadesHtml";
import { parseRankedRotationIndex } from "@shared/rankedRotationSource";
import { MIN_PLAUSIBLE_MAPS } from "@shared/rankedRotationSource";
import { MINIMO_PARA_DECIDIR_SO_COM_HOJE, rotacaoDasPartidas, type PartidasDoMapa } from "@shared/rotacaoObservada";
import { RANKED_MAP_SOURCES } from "@shared/rankedMaps";

/**
 * Os 24 mapas que a recolha viu em produção em 7 dias (novembro de 2026), com
 * o modo como a API o escreve. Beach Ball e Spiraling Out, que a lista do
 * projeto ainda tinha, não aparecem: não tiveram uma única partida.
 */
const ROTACAO_DE_NOVEMBRO: Array<[string, string, string]> = [
  ["15000007", "gemgrab", "Hard Rock Mine"], ["15000010", "gemgrab", "Gem Fort"], ["15000011", "gemgrab", "Undermine"], ["15000115", "gemgrab", "Double Swoosh"],
  ["15000018", "heist", "Kaboom Canyon"], ["15000019", "heist", "Safe Zone"], ["15000053", "heist", "Hot Potato"], ["15000072", "heist", "Bridge Too Far"],
  ["15000005", "bounty", "Shooting Star"], ["15000022", "bounty", "Hideout"], ["15000082", "bounty", "Layer Cake"], ["15000083", "bounty", "Dry Season"],
  ["15000025", "brawlBall", "Triple Dribble"], ["15000050", "brawlBall", "Sneaky Fields"], ["15000118", "brawlBall", "Pinball Dreams"], ["15000132", "brawlBall", "Center Stage"],
  ["15000292", "hotZone", "Open Business"], ["15000293", "hotZone", "Parallel Plays"], ["15000300", "hotZone", "Ring of Fire"], ["15000306", "hotZone", "Dueling Beetles"],
  ["15000368", "knockout", "Belle's Rock"], ["15000440", "knockout", "Flaring Phoenix"], ["15000548", "knockout", "Out in the Open"], ["15000703", "knockout", "New Horizons"],
];

const NOMES_DA_API = Object.fromEntries(ROTACAO_DE_NOVEMBRO.map(([id, , nome]) => [id, nome]));

function dia(partidasPorMapa: number, mapas = ROTACAO_DE_NOVEMBRO): PartidasDoMapa[] {
  return mapas.map(([mapId, mode]) => ({ mapId, mode, partidas: partidasPorMapa }));
}

describe("a rotação Ranked tirada das partidas da API oficial", () => {
  it("um dia normal dá os 24 mapas, com nome, modo, id e endereço do Brawl Planet", () => {
    const lida = rotacaoDasPartidas(dia(450), [], NOMES_DA_API, RANKED_MAP_SOURCES);
    expect(lida.complete).toBe(true);
    expect(lida.maps).toHaveLength(24);
    expect(lida.maps.find((mapa) => mapa.id === "15000368")).toMatchObject({
      name: "Belle's Rock", mode: "Nocaute", modeId: "knockout", planetSlug: "bellesrock_knockout",
    });
    expect(lida.maps.map((mapa) => mapa.name)).not.toContain("Beach Ball");
    expect(lida.maps.map((mapa) => mapa.name)).not.toContain("Spiraling Out");
    expect(lida.note).toContain("hoje");
  });

  it("os mapas vêm agrupados por modo, pela mesma ordem de sempre", () => {
    const lida = rotacaoDasPartidas(dia(450), [], NOMES_DA_API, RANKED_MAP_SOURCES);
    const modos = [...new Set(lida.maps.map((mapa) => mapa.modeId))];
    expect(modos).toEqual(["gem-grab", "brawl-ball", "heist", "bounty", "hot-zone", "knockout"]);
  });

  it("uma troca de temporada aparece no próprio dia: mapa novo entra, mapa velho sai", () => {
    const novaTemporada: Array<[string, string, string]> = [
      ...ROTACAO_DE_NOVEMBRO.filter(([id]) => id !== "15000025"),
      ["15009999", "brawlBall", "Mapa Novo da Temporada"],
    ];
    const ontem = dia(450);
    const hoje = dia(Math.ceil(MINIMO_PARA_DECIDIR_SO_COM_HOJE / 24) + 10, novaTemporada);
    const lida = rotacaoDasPartidas(hoje, ontem, { ...NOMES_DA_API, "15009999": "Mapa Novo da Temporada" }, RANKED_MAP_SOURCES);
    const nomes = lida.maps.map((mapa) => mapa.name);
    expect(nomes).toContain("Mapa Novo da Temporada");
    expect(nomes).not.toContain("Triple Dribble");
    // Um mapa que o projeto não conhece leva um endereço derivado do nome e do modo.
    expect(lida.maps.find((mapa) => mapa.id === "15009999")?.planetSlug).toBe("mapanovodatemporada_brawlball");
  });

  it("de madrugada, com poucas partidas hoje, junta ontem em vez de decidir com meia dúzia", () => {
    const hoje = dia(2, ROTACAO_DE_NOVEMBRO.slice(0, 5));
    const lida = rotacaoDasPartidas(hoje, dia(450), NOMES_DA_API, RANKED_MAP_SOURCES);
    expect(lida.complete).toBe(true);
    expect(lida.maps).toHaveLength(24);
    expect(lida.note).toContain("hoje e ontem");
  });

  it("um mapa com meia dúzia de partidas perdidas não entra na rotação", () => {
    const hoje = [...dia(450), { mapId: "15000143", mode: "brawlBall", partidas: 7 }];
    const lida = rotacaoDasPartidas(hoje, [], { ...NOMES_DA_API, "15000143": "Beach Ball" }, RANKED_MAP_SOURCES);
    expect(lida.maps.map((mapa) => mapa.name)).not.toContain("Beach Ball");
  });

  it("sem nome nenhum (nem da API, nem da lista), o mapa fica de fora e a nota diz qual", () => {
    const hoje = [...dia(450), { mapId: "15008888", mode: "heist", partidas: 450 }];
    const lida = rotacaoDasPartidas(hoje, [], NOMES_DA_API, RANKED_MAP_SOURCES);
    expect(lida.maps.some((mapa) => mapa.id === "15008888")).toBe(false);
    expect(lida.note).toContain("15008888");
  });

  it("recolha parada não apaga a rotação: sem partidas a leitura é incompleta", () => {
    const vazia = rotacaoDasPartidas([], [], NOMES_DA_API, RANKED_MAP_SOURCES);
    expect(vazia.complete).toBe(false);
    const poucos = rotacaoDasPartidas(dia(450, ROTACAO_DE_NOVEMBRO.slice(0, MIN_PLAUSIBLE_MAPS - 1)), [], NOMES_DA_API, RANKED_MAP_SOURCES);
    expect(poucos.complete).toBe(false);
  });
});

describe("as entidades de HTML nos nomes", () => {
  it("decimal, hexadecimal e nomeadas", () => {
    expect(decodificarEntidades("Belle&#x27;s Rock")).toBe("Belle's Rock");
    expect(decodificarEntidades("Belle&#39;s Rock")).toBe("Belle's Rock");
    expect(decodificarEntidades("Larry &amp; Lawrie")).toBe("Larry & Lawrie");
    expect(decodificarEntidades("&quot;Mr. P&quot;")).toBe('"Mr. P"');
  });

  it("o apóstrofo curvo passa a reto, que é como a API escreve", () => {
    expect(nomeLimpo("Belle&rsquo;s Rock")).toBe("Belle's Rock");
    expect(nomeLimpo("Belle’s Rock")).toBe("Belle's Rock");
  });

  it("uma entidade desconhecida fica como está, em vez de desaparecer", () => {
    expect(decodificarEntidades("A &naoexiste; B")).toBe("A &naoexiste; B");
  });

  it("o índice do TopBrawl com &#x27; já não dá «Belle&#x27;s Rock»", () => {
    const mapas = [
      ["Belle&#x27;s Rock", "15000368"], ["Flaring Phoenix", "15000440"], ["New Horizons", "15000703"], ["Out in the Open", "15000548"],
    ];
    const html = `<!doctype html><html><body><main><h1>Ranked</h1>
      <section class="mode-block"><h2 class="mode-title">KNOCKOUT</h2><div class="map-grid">
      ${mapas.map(([nome, id]) => `<a class="map-card" href="https://topbrawl.com/rankeds/${id}"><img src="/img/${id}.png" alt="" /><span class="map-label">Map ${nome}</span></a>`).join("")}
      </div></section></main></body></html>`;
    const nomes = parseRankedRotationIndex(html).maps.map((mapa) => mapa.name);
    expect(nomes).toContain("Belle's Rock");
    expect(nomes.some((nome) => nome.includes("&#x27;"))).toBe(false);
  });
});
