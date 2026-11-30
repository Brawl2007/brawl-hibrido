# Modo «API oficial» do Draft — v196

Na v196 o motor da API (força no mapa, dez ajustes, 42 botões de configuração, regras próprias da v170) saiu. O dono do site vai reconstruir os pontos uma regra de cada vez.

## Regra 1: pontos base

- A nota base de cada brawler é **70% vitória + 30% uso** nas partidas oficiais do mapa, cada parte posta de 0 a 100 entre os brawlers do mapa (`linhasDoDraftDaApi`, em `client/src/hooks/useFonteApi.ts`). O peso é o mesmo em todos os picks.
- Os pontos base são `nota ÷ nota do líder do mapa × 100` (`rankApiEntries`, em `shared/draft.ts`). O líder vale 100, e a referência é fixa: banir ou escolher o líder não põe o seguinte a 100.
- Ainda não há bónus nem desbónus: os pontos finais são os pontos base. O cartão mostra a conta.

## O que ficou

- A chance da equipa (com os pesos da calibração diária) e as melhores lanes 3v3 (`shared/motorApiPerfeito.ts`).
- Nos duelos do fim do draft, com a API ligada, o sinal do Híbrido lê os confrontos e as duplas das partidas, com as regras do Híbrido (como até à v169).

## Próximas regras

Counter e counterado (v197), sinergia (v198), bans (v199) e equilíbrio da equipa (v200), cada uma a somar pontos por cima dos pontos base.
