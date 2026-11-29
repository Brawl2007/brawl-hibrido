import React from "react";
import type { PareamentoLane3v3 } from "@shared/motorApiPerfeito";
import type { ResultadoDaCalibracao } from "@shared/calibracaoDoMotorApi";

const ROTAS = [
  { id: "Side A", nome: "Lateral Esquerda" },
  { id: "Mid", nome: "Meio (Mid)" },
  { id: "Side B", nome: "Lateral Direita" },
] as const;

/**
 * A análise do modo «API oficial»: a chance da equipa (com a calibração diária
 * aprovada) e as melhores lanes. A previsão das escolhas do adversário saiu na
 * v196 com o motor que a calculava.
 */
export function AnaliseApi({
  lanes,
  chanceDaEquipa,
  calibracao,
}: {
  lanes: PareamentoLane3v3[];
  /** A chance estimada da equipa com os picks já feitos; só existe com a calibração aprovada. */
  chanceDaEquipa?: { chance: number } | null;
  calibracao?: ResultadoDaCalibracao | null;
}) {
  const mostraChance = Boolean(chanceDaEquipa && calibracao?.aprovada);
  if (!mostraChance && !lanes.length) return null;
  return (
    <section className="api-analise" aria-label="Análise das partidas oficiais">
      {mostraChance && chanceDaEquipa && calibracao && (
        <div className="api-chance-equipa" aria-live="polite">
          <h3>Chance da equipa</h3>
          <b>{chanceDaEquipa.chance.toFixed(1)}%</b>
          <small>
            Calibrada em {calibracao.amostras.validacao.toLocaleString("pt-PT")} partidas recentes: acerta{" "}
            {(calibracao.qualidade.acerto * 100).toFixed(1)}% (ao acaso seria 50%). Estimativa do modelo; não garante o
            resultado.
          </small>
        </div>
      )}
      {lanes.length > 0 && (
        <div>
          <h3>Melhores Lanes 3v3</h3>
          <div className="api-lanes">
            {ROTAS.map(rota => {
              const lane = lanes.find(l => l.posicaoSugerida === rota.id);
              const vantagem = lane ? lane.vantagemPercentualEstimada - 50 : 0;
              return (
                <section
                  className="api-lane"
                  key={rota.id}
                  aria-label={rota.nome}
                >
                  <h4>{rota.nome}</h4>
                  {lane ? (
                    <>
                      <strong>{lane.aliadoId}</strong>
                      <span>contra {lane.inimigoId}</span>
                      <b className={vantagem < 0 ? "api-veto" : "api-alvo"}>
                        {vantagem > 0 ? "+" : vantagem < 0 ? "−" : ""}
                        {Math.abs(vantagem).toFixed(1)}%
                      </b>
                      <small>vantagem estimada</small>
                    </>
                  ) : (
                    <span>A aguardar os picks desta rota</span>
                  )}
                </section>
              );
            })}
          </div>
          <small>
            Sugestões a partir de resultados de equipas e dados de apoio. A API
            não observa duelos individuais de lane.
          </small>
        </div>
      )}
    </section>
  );
}
