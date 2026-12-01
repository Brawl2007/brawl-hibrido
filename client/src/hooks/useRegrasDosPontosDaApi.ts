import { useCallback, useSyncExternalStore } from "react";
import { REGRAS_DOS_PONTOS_DA_API, normalizarRegrasDosPontosDaApi, type RegrasDosPontosDaApi } from "@shared/pontosDaApi";

/**
 * As linhas de ajuste e os interruptores do modo «API oficial» (v197 em
 * diante), guardados neste navegador.
 *
 * É um só estado para a página: os botões à vista na mesa (porta de 55%,
 * pares do mapa ou do modo) e o painel «Regras %» mexem no mesmo, e outro
 * separador aberto segue a mudança.
 */
const CHAVE = "brawl-hibrido:pontos-da-api:v1";

function ler(): RegrasDosPontosDaApi {
  try {
    return normalizarRegrasDosPontosDaApi(JSON.parse(localStorage.getItem(CHAVE) ?? "null"));
  } catch {
    return { ...REGRAS_DOS_PONTOS_DA_API };
  }
}

let estado = ler();
const ouvintes = new Set<() => void>();

function gravar(novo: RegrasDosPontosDaApi) {
  estado = novo;
  try {
    localStorage.setItem(CHAVE, JSON.stringify(novo));
  } catch {
    // Sem armazenamento: vale só nesta visita.
  }
  for (const ouvinte of ouvintes) ouvinte();
}

function subscrever(ouvinte: () => void) {
  ouvintes.add(ouvinte);
  const deOutroSeparador = (evento: StorageEvent) => {
    if (evento.key !== CHAVE) return;
    estado = ler();
    ouvinte();
  };
  window.addEventListener("storage", deOutroSeparador);
  return () => {
    ouvintes.delete(ouvinte);
    window.removeEventListener("storage", deOutroSeparador);
  };
}

const atual = () => estado;

export function useRegrasDosPontosDaApi() {
  const regras = useSyncExternalStore(subscrever, atual, atual);
  const mudar = useCallback((parcial: Partial<RegrasDosPontosDaApi>) => gravar(normalizarRegrasDosPontosDaApi({ ...estado, ...parcial })), []);
  const repor = useCallback(() => gravar({ ...REGRAS_DOS_PONTOS_DA_API }), []);
  const personalizadas = (Object.keys(REGRAS_DOS_PONTOS_DA_API) as Array<keyof RegrasDosPontosDaApi>).some((chave) => regras[chave] !== REGRAS_DOS_PONTOS_DA_API[chave]);
  return { regras, mudar, repor, personalizadas };
}
