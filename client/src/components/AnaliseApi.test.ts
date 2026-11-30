import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { AnaliseApi } from "./AnaliseApi";
beforeAll(() => vi.stubGlobal("React", React));
afterAll(() => vi.unstubAllGlobals());

/*
 * v196: a análise do modo API fica com a chance da equipa e as melhores lanes.
 * A previsão das escolhas do adversário saiu com o motor antigo; a chance tem
 * os testes dela em `CalibracaoNaInterface.test.ts`.
 */
const lanes = [
  {
    aliadoId: "Gus",
    inimigoId: "Brock",
    posicaoSugerida: "Mid" as const,
    vantagemLogit: 0.2,
    vantagemPercentualEstimada: 55,
  },
];

it("mostra as três rotas com a vantagem em percentagem, sem números internos", () => {
  const html = renderToStaticMarkup(React.createElement(AnaliseApi, { lanes }));
  expect(html).toContain("Melhores Lanes 3v3");
  expect(html).toContain("Gus");
  expect(html).toContain("contra Brock");
  for (const nome of ["Lateral Esquerda", "Meio (Mid)", "Lateral Direita"]) expect(html).toContain(nome);
  expect(html).toContain("+5.0%");
  expect(html).not.toContain("0.200");
});

it("já não mostra a visão do inimigo, e sem chance nem lanes não desenha nada", () => {
  const html = renderToStaticMarkup(React.createElement(AnaliseApi, { lanes }));
  expect(html).not.toContain("Visão do Inimigo");
  expect(html).not.toContain("Possíveis escolhas do adversário");
  expect(renderToStaticMarkup(React.createElement(AnaliseApi, { lanes: [] }))).toBe("");
});
