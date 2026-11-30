import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  CPU_DO_PLANO_POR_MES_MS,
  GASTO_VAZIO,
  IDADE_MAXIMA_SEM_RECOLHA_MS,
  INTERVALO_MINIMO_DOS_RESUMOS_MS,
  MINIMO_DE_JOGADORES_POR_VOLTA,
  ORCAMENTO_DIARIO_MS,
  chaveDoCorteDosGastos,
  chaveDoGasto,
  cpuPorJogadorDepoisDaVolta,
  msDeCpu,
  orcamentoEsgotado,
  planoDaVolta,
  precisaDeRecalcular,
  tempoDeCpu,
} from "@shared/orcamentoDeCpu";
import { AGENDAMENTO_DAS_PARTIDAS, origemDoPedido } from "@shared/agendamentoPartidas";

/**
 * O orçamento de CPU (v195): o site mede o que gasta e a recolha fica com o que
 * sobra, para o plano grátis da Vercel não voltar a pausar o site.
 */
const as = (iso: string) => new Date(iso);

describe("o orçamento de CPU do dia", () => {
  it("60% das 4 horas do plano, repartidos por 30 dias: 4 min 48 s por dia", () => {
    expect(CPU_DO_PLANO_POR_MES_MS).toBe(4 * 3_600_000);
    expect(ORCAMENTO_DIARIO_MS).toBe(288_000);
    expect(ORCAMENTO_DIARIO_MS * 30).toBeLessThan(CPU_DO_PLANO_POR_MES_MS);
  });

  it("sem medida ainda, a primeira volta lê o que o ritmo deixa e serve de medida", () => {
    const plano = planoDaVolta({ agora: as("2026-11-29T12:05:00Z"), hoje: GASTO_VAZIO, cpuPorJogadorMs: null, teto: 720 });
    expect(plano.jogadores).toBe(720);
  });

  it("o que sobra do dia divide-se pelas horas que faltam", () => {
    // 12:05 UTC: faltam 12 horas (esta incluída). 288 s ÷ 12 = 24 s; a 20 ms por jogador, 1200 jogadores.
    const plano = planoDaVolta({ agora: as("2026-11-29T12:05:00Z"), hoje: GASTO_VAZIO, cpuPorJogadorMs: 20, teto: 5000 });
    expect(plano.daVoltaMs).toBe(24_000);
    expect(plano.jogadores).toBe(1200);
    // O ritmo da API continua a ser o teto.
    expect(planoDaVolta({ agora: as("2026-11-29T12:05:00Z"), hoje: GASTO_VAZIO, cpuPorJogadorMs: 20, teto: 720 }).jogadores).toBe(720);
  });

  it("as estatísticas e o cron de ontem ficam reservados, mesmo que hoje ainda não tenham gastado", () => {
    const ontem = { recolha: 0, resumos: 200_000, cron: 40_000 };
    const plano = planoDaVolta({ agora: as("2026-11-29T00:10:00Z"), hoje: GASTO_VAZIO, ontem, cpuPorJogadorMs: 2, teto: 720 });
    expect(plano.reservadoMs).toBe(240_000);
    expect(plano.sobraHojeMs).toBe(48_000);
    expect(plano.daVoltaMs).toBe(2_000);
    // 2 s a 2 ms por jogador dariam 1000; o ritmo da API só deixa 720.
    expect(plano.jogadores).toBe(720);
  });

  it("com o dia gasto, a volta não corre e diz porquê", () => {
    const hoje = { recolha: 200_000, resumos: 80_000, cron: 10_000 };
    const plano = planoDaVolta({ agora: as("2026-11-29T15:00:00Z"), hoje, cpuPorJogadorMs: 15, teto: 720 });
    expect(plano.jogadores).toBe(0);
    expect(plano.motivo).toContain("já foi gasto");
    expect(plano.motivo).toContain("meia-noite");
    expect(orcamentoEsgotado(hoje)).toBe(true);
    expect(orcamentoEsgotado({ recolha: 100_000, resumos: 0, cron: 0 })).toBe(false);
  });

  it("uma parte pequena demais adia a volta em vez de ler meia dúzia de jogadores", () => {
    const hoje = { recolha: 280_000, resumos: 0, cron: 0 };
    const plano = planoDaVolta({ agora: as("2026-11-29T01:00:00Z"), hoje, cpuPorJogadorMs: 20, teto: 720 });
    expect(plano.jogadores).toBe(0);
    expect(plano.motivo).toContain("mais tarde");
    // Na última hora do dia, tudo o que sobra é desta volta.
    const ultima = planoDaVolta({ agora: as("2026-11-29T23:30:00Z"), hoje, cpuPorJogadorMs: 20, teto: 720 });
    expect(ultima.jogadores).toBe(400);
    expect(ultima.jogadores).toBeGreaterThanOrEqual(MINIMO_DE_JOGADORES_POR_VOLTA);
  });

  it("um dia inteiro de voltas nunca passa o orçamento", () => {
    // Cada volta gasta exatamente o previsto: 25 ms por jogador e 800 ms fixos.
    let hoje = { ...GASTO_VAZIO };
    let porJogador: number | null = null;
    for (let hora = 0; hora < 24; hora += 1) {
      const plano = planoDaVolta({ agora: new Date(Date.UTC(2026, 10, 29, hora, 5)), hoje, cpuPorJogadorMs: porJogador, teto: 4000 });
      if (!plano.jogadores) continue;
      const gasto = 800 + plano.jogadores * 25;
      porJogador = cpuPorJogadorDepoisDaVolta(porJogador, gasto, plano.jogadores);
      hoje = { ...hoje, recolha: hoje.recolha + gasto };
    }
    // A primeira volta (sem medida) lê o teto; daí em diante o dia acerta-se pelo que sobra.
    expect(hoje.recolha).toBeLessThanOrEqual(ORCAMENTO_DIARIO_MS * 1.02);
    expect(hoje.recolha).toBeGreaterThan(ORCAMENTO_DIARIO_MS * 0.8);
  });

  it("o CPU por jogador sobe logo e desce devagar", () => {
    expect(cpuPorJogadorDepoisDaVolta(null, 14_400, 720)).toBe(20);
    expect(cpuPorJogadorDepoisDaVolta(20, 21_600, 720)).toBe(30);
    expect(cpuPorJogadorDepoisDaVolta(30, 7_200, 720)).toBe(24);
    // Voltas pequenas demais não mudam a medida.
    expect(cpuPorJogadorDepoisDaVolta(20, 5_000, 10)).toBe(20);
    expect(cpuPorJogadorDepoisDaVolta(20, 0, 500)).toBe(20);
  });

  it("microssegundos de process.cpuUsage em milissegundos, e o tempo em palavras", () => {
    expect(msDeCpu({ user: 1_500_000, system: 250_000 })).toBe(1750);
    expect(tempoDeCpu(52_000)).toBe("52 s");
    expect(tempoDeCpu(288_000)).toBe("4 min 48 s");
    expect(tempoDeCpu(3_780_000)).toBe("1 h 3 min");
  });

  it("as chaves por dia ordenam-se pela data, e o corte apaga só as antigas", () => {
    const corte = chaveDoCorteDosGastos(Date.parse("2026-11-29T10:00:00Z"));
    expect(corte).toBe("cpu:2026-10-20");
    expect(chaveDoGasto("2026-10-19", "recolha") < corte).toBe(true);
    expect(chaveDoGasto("2026-10-20", "recolha") < corte).toBe(false);
    expect(chaveDoGasto("2026-11-29", "resumos").length).toBeLessThanOrEqual(64);
  });
});

describe("quando refazer as estatísticas", () => {
  const agora = Date.parse("2026-11-29T12:00:00Z");
  const ha = (ms: number) => agora - ms;

  it("só depois de uma recolha posterior à última conta", () => {
    expect(precisaDeRecalcular({ geradoEm: ha(30 * 60_000), agora, ultimaRecolha: ha(10 * 60_000), esgotado: false })).toBe(true);
    expect(precisaDeRecalcular({ geradoEm: ha(30 * 60_000), agora, ultimaRecolha: ha(45 * 60_000), esgotado: false })).toBe(false);
    expect(precisaDeRecalcular({ geradoEm: ha(30 * 60_000), agora, ultimaRecolha: null, esgotado: false })).toBe(false);
  });

  it("nunca antes de 10 minutos, e de 6 em 6 horas mesmo sem recolha", () => {
    expect(precisaDeRecalcular({ geradoEm: ha(INTERVALO_MINIMO_DOS_RESUMOS_MS - 1), agora, ultimaRecolha: agora, esgotado: false })).toBe(false);
    expect(precisaDeRecalcular({ geradoEm: ha(IDADE_MAXIMA_SEM_RECOLHA_MS), agora, ultimaRecolha: null, esgotado: false })).toBe(true);
  });

  it("com o CPU do dia gasto, fica a última conta", () => {
    expect(precisaDeRecalcular({ geradoEm: ha(IDADE_MAXIMA_SEM_RECOLHA_MS * 2), agora, ultimaRecolha: agora, esgotado: true })).toBe(false);
  });
});

describe("quem pede a volta de cada hora", () => {
  it("a Vercel manda o CRON_SECRET; o GitHub diz quem é no User-Agent", () => {
    expect(origemDoPedido({ authorization: "Bearer segredo", userAgent: "vercel-schedule" }, "segredo")).toBe("vercel");
    expect(origemDoPedido({ authorization: null, userAgent: "vercel-cron/1.0" }, "segredo")).toBe("vercel");
    expect(origemDoPedido({ authorization: "Bearer outro", userAgent: "brawl-hibrido-github-actions" }, "segredo")).toBe("github");
    expect(origemDoPedido({ userAgent: "Mozilla/5.0" }, "segredo")).toBe("outro");
    // Sem segredo configurado, um cabeçalho vazio não passa por Vercel.
    expect(origemDoPedido({ authorization: "Bearer ", userAgent: "curl/8" }, "")).toBe("outro");
  });

  it("a Vercel pede de hora a hora, por GET, e o GitHub fica de reserva", () => {
    const vercel = JSON.parse(readFileSync(resolve(process.cwd(), "vercel.json"), "utf8"));
    expect(vercel.schedules?.["recolher-partidas"]).toEqual({
      schedule: AGENDAMENTO_DAS_PARTIDAS.cronDaVercel,
      path: "/api/partidas/recolher",
      // Sem isto a Vercel manda POST, e a rota só responde a GET.
      requestMethod: "GET",
    });
    expect(AGENDAMENTO_DAS_PARTIDAS.cronDaVercel).toBe("0 * * * *");
    const workflow = readFileSync(resolve(process.cwd(), ".github/workflows/recolher-partidas.yml"), "utf8");
    expect(workflow).toContain('--user-agent "brawl-hibrido-github-actions"');
    expect(AGENDAMENTO_DAS_PARTIDAS.fonte).toContain("vercel.json");
  });
});
