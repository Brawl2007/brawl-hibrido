# Modo «API oficial» do Draft — v196 em diante

Na v196 o motor da API (força no mapa, dez ajustes, 42 botões de configuração, regras próprias da v170) saiu. O dono do site vai reconstruir os pontos uma regra de cada vez.

## Regra 1: pontos base

- A nota base de cada brawler é **70% vitória + 30% uso** nas partidas oficiais do mapa, cada parte posta de 0 a 100 entre os brawlers do mapa (`linhasDoDraftDaApi`, em `client/src/hooks/useFonteApi.ts`). O peso é o mesmo em todos os picks.
- Os pontos base são `nota ÷ nota do líder do mapa × 100` (`rankApiEntries`, em `shared/draft.ts`). O líder vale 100, e a referência é fixa: banir ou escolher o líder não põe o seguinte a 100.
- Por cima dos pontos base, as regras seguintes somam pontos, sem teto. O cartão mostra a conta de cada uma.

## O que ficou

- A chance da equipa (com os pesos da calibração diária) e as melhores lanes 3v3 (`shared/motorApiPerfeito.ts`).
- Nos duelos do fim do draft, com a API ligada, o sinal do Híbrido lê os confrontos e as duplas das partidas, com as regras do Híbrido (como até à v169).

## Regra 2: counter e counterado (v197)

Por cada inimigo já escolhido (`shared/pontosDaApi.ts`):

- Vitória ajustada: `50 + (vitória − 50) × n ÷ (n + 30)`, com `n` os jogos do par (os mesmos da página «Partidas»).
- Nota da vitória: 50% vale 0 e 65% vale 100. Nota do uso: `ln(n) ÷ ln(200)` com os pares do mapa, ou `ln(700)` com os do modo, até 100.
- Nota do par: 70% vitória + 30% uso.
- Porta de 55% (ligada por omissão): abaixo de 55% de vitória ajustada, o par não conta. Desligada, ver «Porta desligada (v201)».
- Counter: `+ linha × nota ÷ 100` (linha de 25). Counterado, o espelho com a vitória do inimigo: `− linha × nota ÷ 100` (linha de 25).
- Na mesa do Draft, com a API ligada: botões «Porta 55%» e «Pares: Mapa / Modo». As linhas de ajuste (0 a 50) estão em Ajustes → «Regras %».

## Regra 3: sinergia e anti-sinergia (v198)

Por cada aliado já escolhido:

- Esperado da dupla: `sigmoide(logit(vitória dele) + logit(vitória do aliado))`, cada vitória ajustada pelos jogos (K = 30).
- Dupla ajustada: `esperado + (vitória da dupla − esperado) × n ÷ (n + 30)`.
- Sinergia: a dupla ajustada ganha 50% ou mais e rende acima do esperado. Nota da vitória = o excesso em pontos percentuais ÷ 15 (até 100); nota do par 70% vitória + 30% uso. Pontos `+ linha × nota ÷ 100` (linha de 15).
- Anti-sinergia, o espelho: abaixo de 50% e abaixo do esperado. Tira `− linha × nota ÷ 100`, com a mesma linha.

## Regra 4: bans (v199)

- Alívio: por cada brawler banido que counteia o candidato, `+ linha do ban × nota do counterado ÷ 100` (linha de 10), com a mesma conta e a mesma porta do counterado. Não diminui com os picks.
- Ban sugerido, nos turnos de ban: `pontos base + linha do counter × nota do counter contra o brawler pretendido ÷ 100`. O brawler pretendido escolhe-se em «Quero jogar», na mesa, nos turnos de ban; sem ele a ameaça é 0, e ele não aparece na lista de bans.

## Regra 5: equilíbrio da equipa (v200)

Só composição, com o candidato na equipa (papéis e classes de `shared/draft.ts`):

- Com a equipa completa (dois aliados + ele): −15 se fica sem mid ou sem lane. Um flex conta para as duas.
- −5 por cada aliado da mesma classe.
- v202: com um aliado ou mais já escolhido, se a equipa ainda não tem mid, um mid ou um flex ganha +15; se não tem lane, uma lane ou um flex ganha +15. Um flex aliado conta para as duas.
- Uma só linha: 25 = estes valores, 0 desliga, 50 = o dobro.

Anti-tanque, dano ao cofre e paredes ficaram de fora, como decidido.

## Porta desligada (v201)

Sem a porta, os dois lados de um par contam, e o uso (os jogos do par) é o mesmo nos dois sentidos: não diz quem ganha, por isso anula-se.

- Counter e counterado do mesmo inimigo ficam numa linha, com a soma. Mortis contra Rico (59,4% em 192 jogos do modo): counter +15,48, counterado −6,02, linha de **+9,46**. No cartão do Rico, o espelho: **−9,46**.
- Alívio do ban e ameaça ao pick: `linha × (nota do outro − nota do candidato) ÷ 100`, nunca abaixo de 0. Banir quem perde contra o candidato não alivia nada.
- Com a porta ligada nada muda: um par só pode passar os 55% de um dos lados (Mortis +15,48, Rico −15,48).
