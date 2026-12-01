import React from "react";
import { Barra } from "./PainelDoMotor";
import { JOGOS_PARA_O_USO_MAXIMO, LINHA_MAXIMA, LINHA_MINIMA, PORTA_DO_COUNTER, type RegrasDosPontosDaApi } from "@shared/pontosDaApi";

type Props = { regras: RegrasDosPontosDaApi; onChange: (parcial: Partial<RegrasDosPontosDaApi>) => void };

/**
 * Os dois interruptores que mais se mexem, à vista na mesa do Draft com a
 * API ligada, ao lado do período e do rank: a porta de 55% do counter e de
 * onde vêm os jogos dos pares (o mapa ou o modo).
 */
export function InterruptoresDosPares({ regras, onChange }: Props) {
  return (
    <div className="partidas-grupo mesa-fonte-api-pares" role="group" aria-label="Regras dos pares da API">
      <span>Counter</span>
      <button
        type="button"
        aria-pressed={regras.portaDoCounter}
        className={regras.portaDoCounter ? "is-active" : ""}
        title={regras.portaDoCounter ? `Ligada: um confronto só conta com ${PORTA_DO_COUNTER}% ou mais de vitória ajustada. Toca para desligar.` : "Desligada: cada par conta pela diferença das vitórias (o uso anula-se). Toca para ligar."}
        onClick={() => onChange({ portaDoCounter: !regras.portaDoCounter })}
      >
        Porta {PORTA_DO_COUNTER}%
      </button>
      <span>Pares</span>
      <button type="button" aria-pressed={regras.fonte === "mapa"} className={regras.fonte === "mapa" ? "is-active" : ""} onClick={() => onChange({ fonte: "mapa" })}>Mapa</button>
      <button type="button" aria-pressed={regras.fonte === "modo"} className={regras.fonte === "modo" ? "is-active" : ""} onClick={() => onChange({ fonte: "modo" })}>Modo</button>
    </div>
  );
}

/**
 * Nos turnos de ban do modo API: o brawler que queres jogar. Quem o counteia
 * sobe na lista de bans (a linha do counter dá os pontos da ameaça).
 */
export function SeletorDoPretendido({ nomes, valor, onChange }: { nomes: readonly string[]; valor: string; onChange: (nome: string) => void }) {
  const opcoes = valor && !nomes.includes(valor) ? [valor, ...nomes] : nomes;
  return (
    <label className="partidas-grupo mesa-fonte-api-pretendido" title="Quem counteia o brawler que queres jogar sobe na lista de bans.">
      <span>Quero jogar</span>
      <select value={valor} onChange={(evento) => onChange(evento.target.value)}>
        <option value="">Ninguém em especial</option>
        {opcoes.map((nome) => <option key={nome} value={nome}>{nome}</option>)}
      </select>
    </label>
  );
}

/**
 * As linhas de ajuste do modo API, no painel «Regras %». Cada linha dá os
 * pontos de um par perfeito (nota 100); 0 desliga a regra.
 */
export function PainelDosPontosDaApi({ regras, onChange, onRepor }: Props & { onRepor: () => void }) {
  const barra = (chave: "counter" | "counterado" | "sinergia" | "ban" | "equilibrio", nome: string, ajuda: string) => (
    <Barra id={`pontos-api-${chave}`} nome={nome} ajuda={ajuda} valor={regras[chave]} min={LINHA_MINIMA} max={LINHA_MAXIMA} passo={1} sufixo=" pts" onChange={(valor) => onChange({ [chave]: valor })} />
  );
  return (
    <section className="draft-rules-section pontos-da-api" aria-label="Linhas de ajuste do modo API">
      <h3>Linhas de ajuste</h3>
      <p>
        Cada regra soma pontos por cima dos pontos base. A nota de um par é 70% vitória (ajustada pelos jogos) + 30% uso,
        e a linha diz quantos pontos vale um par perfeito. 0 desliga a regra.
      </p>
      <div className="motor-grelha">
        {barra("counter", "Counter", "Pontos de um counter perfeito, por cada inimigo já escolhido.")}
        {barra("counterado", "Counterado", "Pontos que tira um inimigo já escolhido que counteia este brawler na perfeição.")}
        {barra("sinergia", "Sinergia", "Pontos de uma dupla perfeita com um aliado já escolhido; a mesma linha tira na anti-sinergia.")}
        {barra("ban", "Alívio do ban", "Pontos por cada counter perfeito deste brawler que foi banido.")}
        {barra("equilibrio", "Equilíbrio da equipa", "25 = +15 a quem dá o mid ou a lane que falta à equipa (um flex dá os dois), −15 se a equipa completa fica sem mid ou sem lane e −5 por aliado da mesma classe; 0 desliga; 50 = o dobro.")}
      </div>
      <div className="partidas-grupo" role="group" aria-label={`Porta de ${PORTA_DO_COUNTER}%`}>
        <span>Porta de {PORTA_DO_COUNTER}%</span>
        <button type="button" aria-pressed={regras.portaDoCounter} className={regras.portaDoCounter ? "is-active" : ""} onClick={() => onChange({ portaDoCounter: true })}>Ligada</button>
        <button type="button" aria-pressed={!regras.portaDoCounter} className={regras.portaDoCounter ? "" : "is-active"} onClick={() => onChange({ portaDoCounter: false })}>Desligada</button>
      </div>
      <p className="mesa-painel-nota">
        Ligada, um confronto só conta com {PORTA_DO_COUNTER}% ou mais de vitória ajustada (no counter, no counterado e nos
        bans), com a nota inteira. Desligada, cada par conta dos dois lados e fica numa linha só, com a soma: o uso é o
        mesmo para os dois e anula-se, e sobra a diferença das vitórias.
      </p>
      <div className="partidas-grupo" role="group" aria-label="De onde vêm os jogos dos pares">
        <span>Jogos</span>
        <button type="button" aria-pressed={regras.fonte === "mapa"} className={regras.fonte === "mapa" ? "is-active" : ""} onClick={() => onChange({ fonte: "mapa" })}>Pares do mapa</button>
        <button type="button" aria-pressed={regras.fonte === "modo"} className={regras.fonte === "modo" ? "is-active" : ""} onClick={() => onChange({ fonte: "modo" })}>Pares do modo</button>
      </div>
      <p className="mesa-painel-nota">
        No mapa, um par típico tem poucos jogos e o uso chega a 100 com {JOGOS_PARA_O_USO_MAXIMO.mapa} jogos. No modo há
        mais jogos (100 com {JOGOS_PARA_O_USO_MAXIMO.modo}), de todos os mapas desse modo.
      </p>
      <div className="draft-rules-actions">
        <button type="button" onClick={onRepor}>Repor os valores de fábrica</button>
      </div>
    </section>
  );
}
