import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EstadoDaRecolha } from "./EstadoDaRecolha";
import { estadoDaCadenciaDasPartidas } from "@shared/agendamentoPartidas";

describe("confirmação visível da recolha", () => {
  it("mostra atraso sem anunciar dados guardados", () => {
    const cadencia = estadoDaCadenciaDasPartidas({ lastStatus: "running", lastStartedAt: "2026-09-30T12:00:00Z" }, true, new Date("2026-09-30T13:00:00Z"));
    const html = renderToStaticMarkup(createElement(EstadoDaRecolha, { cadencia }));
    expect(html).toContain("Recolha atrasada");
    expect(html).toContain("ciclo de 1 hora");
    expect(html).not.toContain("Guardada:");
  });

  it("distingue último início da confirmação guardada", () => {
    const cadencia = estadoDaCadenciaDasPartidas({ lastStatus: "success", lastStartedAt: "2026-09-30T12:00:00Z", lastCompletedAt: "2026-09-30T12:00:40Z" }, true, new Date("2026-09-30T12:05:00Z"));
    const html = renderToStaticMarkup(createElement(EstadoDaRecolha, { cadencia }));
    expect(html).toContain("Último início:");
    expect(html).toContain("Guardada:");
    expect(html).toContain("Próxima prevista:");
  });

  it("avisa que a cópia para o formato compacto está a decorrer, e cala-se depois", () => {
    const cadencia = estadoDaCadenciaDasPartidas({ lastStatus: "success", lastStartedAt: "2026-09-30T12:00:00Z", lastCompletedAt: "2026-09-30T12:00:40Z" }, true, new Date("2026-09-30T12:05:00Z"));
    const a = renderToStaticMarkup(createElement(EstadoDaRecolha, { cadencia, armazenamento: { armazenamento: "a_migrar", convertidas: 120000 } }));
    expect(a).toContain("Formato compacto");
    expect(a).toContain("continua a usar o formato anterior");
    const b = renderToStaticMarkup(createElement(EstadoDaRecolha, { cadencia, armazenamento: { armazenamento: "compacto" } }));
    expect(b).not.toContain("Formato compacto");
  });

  it("mostra o ritmo da última volta, as falhas por motivo e a fila de jogadores", () => {
    const cadencia = estadoDaCadenciaDasPartidas({ lastStatus: "success", lastStartedAt: "2026-09-30T12:00:00Z", lastCompletedAt: "2026-09-30T12:00:40Z" }, true, new Date("2026-09-30T12:05:00Z"));
    const html = renderToStaticMarkup(createElement(EstadoDaRecolha, { cadencia, ritmo: {
      ultimaVolta: { pedidos: 300, lidos: 296, falhas: { "429": 3, rede: 1 }, novas: 2400, proximoRitmo: { jogadores: 150 } },
      lista: { naLista: 49995, naAltura: 31000 },
    } }));
    expect(html).toContain("296 de 300 jogadores lidos");
    expect(html).toContain("3 (limite de pedidos)");
    expect(html).toContain("Próxima volta: 150 jogadores");
    expect(html).toContain("à espera de leitura");
  });
  it("mostra o CPU grátis do dia, em quê, e quem pediu as voltas (v195)", () => {
    const cadencia = estadoDaCadenciaDasPartidas({ lastStatus: "success", lastStartedAt: "2026-11-29T12:00:00Z", lastCompletedAt: "2026-11-29T12:00:40Z" }, true, new Date("2026-11-29T12:05:00Z"));
    const html = renderToStaticMarkup(createElement(EstadoDaRecolha, { cadencia, ritmo: {
      ultimaVolta: { pedidos: 720, lidos: 716, novas: 5984, cpu: { voltaMs: 12_400, jogadores: 480, teto: 720 } },
      cpu: { hoje: { recolha: 52_000, resumos: 20_000, cron: 0 }, voltasHoje: { vercel: 5, github: 1, outro: 0 }, orcamentoDiarioMs: 288_000 },
    } }));
    expect(html).toContain("12 s de CPU");
    expect(html).toContain("só deixou ler 480 dos 720");
    expect(html).toContain("CPU grátis de hoje: 1 min 12 s de 4 min 48 s");
    expect(html).toContain("5 pela Vercel, 1 pelo GitHub");
    expect(html).not.toContain("por outros pedidos");
  });
});
