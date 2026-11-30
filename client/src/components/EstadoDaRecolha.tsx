import React from "react";
import type { estadoDaCadenciaDasPartidas } from "@shared/agendamentoPartidas";
import { tempoDeCpu } from "@shared/orcamentoDeCpu";

type Cadencia = ReturnType<typeof estadoDaCadenciaDasPartidas>;

const ROTULOS: Record<Cadencia["estado"], string> = {
  em_dia: "Última volta concluída",
  a_recolher: "A recolher partidas",
  atrasada: "Recolha atrasada",
  falhou: "A última recolha falhou",
  sem_chave: "Recolha sem chave da API",
  sem_recolhas: "Ainda sem recolhas",
};

function hora(valor: string) {
  return new Date(valor).toLocaleString("pt-PT", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

/** Onde as partidas estão guardadas (v182): a migração para o formato compacto acontece sozinha, volta a volta. */
export type ArmazenamentoDasPartidas = { armazenamento: "legado" | "a_migrar" | "compacto"; convertidas?: number; diferenca?: number };

function textoDoArmazenamento(a: ArmazenamentoDasPartidas | undefined) {
  if (!a || a.armazenamento === "compacto") return null;
  if (a.armazenamento === "legado") return "Formato compacto das partidas: vai arrancar na próxima volta.";
  const feitas = (a.convertidas ?? 0).toLocaleString("pt-PT");
  return a.diferenca
    ? `Formato compacto: ${feitas} partidas copiadas; as contagens ainda não batem (diferença de ${a.diferenca}). O Draft continua a usar o formato anterior.`
    : `Formato compacto: ${feitas} partidas copiadas. O Draft continua a usar o formato anterior até a cópia acabar.`;
}

/** O ritmo da última volta (v184): quantos jogadores se leem, quantos falharam e quantos esperam na lista. */
export type RitmoDaRecolha = {
  ultimaVolta?: {
    pedidos?: number; lidos?: number; falhas?: Record<string, number>; novas?: number; proximoRitmo?: { jogadores: number };
    /** O CPU da volta e quantos jogadores o orçamento deixou ler (v195). */
    cpu?: { voltaMs?: number; jogadores?: number; teto?: number } | null;
  } | null;
  lista?: { naLista: number; naAltura: number } | null;
  /** O CPU grátis de hoje (v195, `shared/orcamentoDeCpu.ts`). */
  cpu?: { hoje: { recolha: number; resumos: number; cron: number }; voltasHoje?: Partial<Record<string, number>>; orcamentoDiarioMs: number } | null;
};

const NOMES_DAS_ORIGENS: Record<string, string> = { vercel: "pela Vercel", github: "pelo GitHub", outro: "por outros pedidos" };

function textoDoCpu(cpu: RitmoDaRecolha["cpu"]) {
  if (!cpu) return null;
  const { recolha, resumos, cron } = cpu.hoje;
  const partes = [`CPU grátis de hoje: ${tempoDeCpu(recolha + resumos + cron)} de ${tempoDeCpu(cpu.orcamentoDiarioMs)} (recolha ${tempoDeCpu(recolha)} · estatísticas ${tempoDeCpu(resumos)} · cron ${tempoDeCpu(cron)}).`];
  const voltas = Object.entries(cpu.voltasHoje ?? {}).filter((entrada): entrada is [string, number] => typeof entrada[1] === "number" && entrada[1] > 0);
  if (voltas.length) partes.push(`Voltas hoje: ${voltas.map(([origem, n]) => `${n} ${NOMES_DAS_ORIGENS[origem] ?? origem}`).join(", ")}.`);
  return partes.join(" ");
}

function textoDoRitmo(r: RitmoDaRecolha | undefined) {
  const volta = r?.ultimaVolta;
  if (!volta || typeof volta.pedidos !== "number") return null;
  const falhas = Object.entries(volta.falhas ?? {});
  const total = falhas.reduce((s, [, n]) => s + n, 0);
  const cpu = typeof volta.cpu?.voltaMs === "number" ? `, ${tempoDeCpu(volta.cpu.voltaMs)} de CPU` : "";
  const partes = [`Última volta: ${volta.lidos ?? 0} de ${volta.pedidos} jogadores lidos${volta.novas !== undefined ? `, ${volta.novas.toLocaleString("pt-PT")} partidas novas` : ""}${cpu}.`];
  if (volta.cpu?.jogadores !== undefined && volta.cpu.teto !== undefined && volta.cpu.jogadores < volta.cpu.teto) {
    partes.push(`O CPU de hoje só deixou ler ${volta.cpu.jogadores} dos ${volta.cpu.teto} jogadores que a API aguentava.`);
  }
  if (total > 0) partes.push(`Sem resposta: ${falhas.map(([motivo, n]) => `${n} (${motivo === "429" ? "limite de pedidos" : motivo})`).join(", ")}.`);
  if (volta.proximoRitmo) partes.push(`Próxima volta: ${volta.proximoRitmo.jogadores} jogadores.`);
  if (r?.lista) partes.push(`Lista: ${r.lista.naLista.toLocaleString("pt-PT")} jogadores, ${r.lista.naAltura.toLocaleString("pt-PT")} à espera de leitura.`);
  return partes.join(" ");
}

export function EstadoDaRecolha({ cadencia, armazenamento, ritmo }: { cadencia: Cadencia | undefined; armazenamento?: ArmazenamentoDasPartidas; ritmo?: RitmoDaRecolha }) {
  if (!cadencia) return null;
  const migracao = textoDoArmazenamento(armazenamento);
  const leituras = textoDoRitmo(ritmo);
  const cpu = textoDoCpu(ritmo?.cpu);
  const aviso = cadencia.estado === "atrasada" || cadencia.estado === "falhou" || cadencia.estado === "sem_chave";
  return (
    <aside className={`my-3 rounded-xl border border-border bg-card px-4 py-3 text-sm ${aviso ? "text-destructive" : "text-muted-foreground"}`} aria-label="Estado da recolha automática">
      <strong>{ROTULOS[cadencia.estado]}</strong> · ciclo de {cadencia.intervaloMinutos === 60 ? "1 hora" : `${cadencia.intervaloMinutos} minutos`}
      <span className="mt-1 block">
        {cadencia.ultimaTentativa ? <>Último início: <time dateTime={cadencia.ultimaTentativa}>{hora(cadencia.ultimaTentativa)}</time>. </> : null}
        {cadencia.ultimaConclusao ? <>Guardada: <time dateTime={cadencia.ultimaConclusao}>{hora(cadencia.ultimaConclusao)}</time>. </> : null}
        {cadencia.estado === "atrasada" ? "Não há uma nova recolha concluída no horário previsto. O agendador ou o servidor podem ter falhado. " : null}
        {cadencia.estado !== "sem_chave" ? <>Próxima prevista: <time dateTime={cadencia.proximaPrevista}>{hora(cadencia.proximaPrevista)}</time>.</> : null}
        {cadencia.erro ? <> {cadencia.erro}</> : null}
        {leituras ? <span className="mt-1 block">{leituras}</span> : null}
        {cpu ? <span className="mt-1 block">{cpu}</span> : null}
        {migracao ? <span className="mt-1 block">{migracao}</span> : null}
      </span>
    </aside>
  );
}

