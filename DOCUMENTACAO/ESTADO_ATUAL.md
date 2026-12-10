# Forex Assist / RMI — Estado Atual

> **Como usar este documento**: é a referência de "onde o projeto está agora
> e o que fazer a seguir" — se o trabalho parar aqui, quem assumir (pessoa
> ou IA) deve conseguir se orientar só com isto, sem precisar reconstruir o
> contexto lendo tudo de novo. Atualizado por cima (o topo de cada seção é
> o estado mais recente), não por baixo como o `ENGINEERING.md` (esse
> continua sendo o log cronológico de decisões técnicas — auditável,
> mas não é pra navegação rápida).
>
> Última atualização: **seção 0 em 28/09/2026**; seções 1-4 abaixo
> continuam em 09/09/2026 — **aviso
> honesto**: entre 10 e 11/09/2026 houve uma sessão extensa com muita
> coisa nova (scanner ativado em produção, várias correções de
> pipeline - PENTE-FINO-001 a 004, push notifications, gráfico de
> movimento do preço, comparação de sinais, modo tabela/compacto do
> Histórico, atualização automática) que **ainda não foi incorporada
> às seções 1-4** - todas essas mudanças estão documentadas em ordem
> cronológica no final do `ENGINEERING.md` (procure por FEATURE-010 em
> diante), mas ninguém ainda consolidou isso de volta pra este resumo.
> Se você está retomando o projeto agora, leia o final do
> `ENGINEERING.md` antes de confiar nas seções 3/4 abaixo como estado
> atual - elas ainda descrevem 09/09, não 11/09. A seção 5 (próximo
> passo) foi atualizada com o que ficou pendente da sessão de 11/09.
>
> **Aviso honesto nº 2 (19/09/2026)**: a defasagem acima não foi
> corrigida - piorou. Entre 11/09 e 19/09 houve BUG-027 (pip de pares
> cruzados), FEATURE-024 (gate de perda diária/disjuntor de losses,
> resolvendo o achado mais crítico do `RECOMENDACOES_ANALISTA_FOREX.md`),
> CACHE-001/002 (resolvendo estruturalmente o BUG-015 de orçamento de
> API), toda a rodada MARCO ZERO (MUD-01 a MUD-05) e AJUSTE-001 a 003 -
> nenhuma dessas mudanças está refletida nas seções 1-4 abaixo, que
> continuam descrevendo 09/09. Também mudou a configuração de produção
> em si (perfil, pares monitorados, janela) - ver achado 4 de
> `PENDENCIAS-ESTRATEGICAS-RMI.md`. Este documento precisa de uma
> consolidação de verdade, não só mais um aviso em cima do anterior -
> registrado aqui como dívida, não resolvido nesta sessão. Pra estado
> real, ler o final do `ENGINEERING.md` e `PENDENCIAS-ESTRATEGICAS-RMI.md`.

---

## 0. REGRA VIGENTE — CONGELAMENTO DO PIPELINE DE SINAIS (decidido em 28/09/2026)

**Leia isto antes de propor qualquer mudança em score, aprovação, TP/SL
ou lote.** Decisão do usuário, tomada depois de um dia inteiro corrigindo
*instrumentos de medida quebrados* (ver "O que aconteceu em 28/09"
abaixo): a cada correção a base de comparação recomeça do zero, e sem
parar de mexer nunca se saberá qual mudança ajudou ou atrapalhou.

### O que fica congelado

Nenhuma mudança na **lógica** de:

- `scripts/marketAnalyzer.js`, `scoreEngine.js`, `historyAnalyzer.js`
  (pesos, limiares, bônus/penalidades, escala de pip);
- `scripts/decisionEngine.js` (gates, perfis, cascata, veto de RSI);
- `scripts/moneyManager.js` (cálculo de lote/TP/SL/expectativa/risco) e
  a cascata em `scripts/pairAnalyzer.js`;
- filtros de aprendizado em `scripts/statisticsEngine.js`.

**Até**: fecharem **100 operações** (WIN/LOSS) com
`financeiro.regimeTPSL === "CONFIG"` — só essas contam; operações sem
esse campo são do regime anterior (TP/SL $3 forçado em par não-JPY, lote
reduzido) e **não são comparáveis** (alvo em pips diferente).

- 100 é um **piso, não uma garantia**: com ~45% de acerto, o intervalo de
  95% do acerto medido em 100 operações é de ~±10 pontos percentuais.
  Enxerga efeito grande (como o do ADX: 56% x 25%), não efeito pequeno.
- Ritmo ainda **não medido** no regime novo (até 19:25 UTC de 28/09
  havia 2 operações no regime novo). Referência de antes das mudanças:
  162 operações fechadas em 11 dias corridos (17→28/09); o replay
  projeta ~30% menos aprovações agora. Medir antes de prometer prazo.
- **Amostra efetiva menor que 100** (achado de 29/09): as 5 operações do
  regime novo até agora são TODAS compradas em dólar (USD/CHF BUY,
  EUR/USD SELL, AUD/USD SELL, NZD/USD SELL, USD/JPY BUY) - na prática
  uma aposta só repetida. Operações correlacionadas não são amostras
  independentes; o "±10 p.p." acima assume independência, então o
  intervalo real é mais largo. Ao analisar, agrupar por moeda/direção.
- **Fechamento mais lento**: com alvo de $5 (10-20 pips) as operações
  ficam horas abertas (EUR/USD e USD/CHF, ~6,5 h sem tocar TP/SL) e só
  contam quando FECHAM - o ritmo de fechamentos será menor que o de
  aprovações. Posição em 29/09 01:57 UTC: regime novo com 1 fechada
  (LOSS) e 4 abertas.
- **Lote mudou na amostra (decisão do usuário, noite de 01/10/2026 BRT)**: 0,04 -> 0,02 na
  Config. Com TP/SL fixos em US$, a distância em pips DOBROU (ex.: AUD/USD 12,5 -> 25 pips).
  Ao contar/medir as 100 operações, separar antes e depois dessa troca (são dois
  experimentos). Detalhe em `LABORATORIO-E-ANALISES.md` 4b.1.
- **Modelo de fechamento mudou em 03/10/2026 (AJUSTE-066)**: antes, o
  resultado de uma operação fechada era gravado no EXTREMO do candle (em
  candle de notícia, um TP de $5 saía +$11,52) e candles de depois do
  fechamento de sexta podiam fechar operações (AUD/USD 02/10, LOSS
  -$5,18). Desde o AJUSTE-066 o resultado é gravado NO PREÇO DO ALVO
  (+/-$ do TP/SL) e candles fora do horário do mercado são ignorados;
  operações fechadas por este modelo trazem `modeloFechamento:
  "ALVO_EXATO_V1"`. Ao contar as 100 operações e ao medir acerto/
  expectativa, **separar** as sem esse campo (modelo antigo, valores
  inflados em candle de notícia; não são comparáveis em magnitude). O
  acerto (WIN/LOSS) quase não muda; o que muda é o tamanho de cada
  resultado.
- **Lista de pares mudou na amostra (decisão do usuário, noite de 06/10/2026)**: de 8 para os **10 pares do Laboratório**
  (entraram GBP/JPY e EUR/GBP; 4ª chave da TwelveData no rodízio, orçamento 3.200/dia, modelo estima 2.544 = 80%). O primeiro ciclo
  do scanner com "Pares: 10" foi o de 23:35 UTC (a mudança foi salva entre 22:50 e 23:35 UTC). Ao contar/medir as 100 operações,
  GBP/JPY e EUR/GBP só existem a partir daí (os grupos `X4_par_*` do Laboratório separam por par; filtrar por data se precisar
  comparar "antes x depois"). Configuração de pares é permitida no congelamento; a mudança só altera COMPOSIÇÃO da amostra, não a lógica do sinal.
  Posições abertas hoje (06/10 22:50 UTC): 6, quase todas ligadas ao dólar - o teto de exposição continua na fila pós-100.
- **Todos os pares estão no regime "sem histórico" desde o zerar de 04/10 (conferido nos logs de 06/10)**: com 0 operações o par cai em
  "Histórico RUIM" (`historyAnalyzer.js`: taxa 0% < 50%), com `pesoHistorico` -8, `Assertividade 0%`, `Expectativa -5,00` (= -SL) e o
  score final ainda sai x0,8 (confiabilidade < 50%). Exemplos de 06/10: GBP/USD 05:10 (score 47, aprovado em BALANCEADO com perfil
  configurado CONSERVADOR) e EUR/USD 05:50 (score 40, aprovado em AGRESSIVO). Isto NÃO é bug novo: é a penalidade já medida e mantida no
  AJUSTE-037 (replay: sem histórico acertou 35,4%, n=48, contra 48,4% com 40+ operações; "errada na intenção, certa na direção").
  Consequência para a análise das 100: o score muda de significado à medida que cada par acumula histórico (a partir de ~25 operações por
  par a confiabilidade passa de 50%); separar as operações por tamanho de histórico do par no momento do sinal. O replay do Laboratório usa
  `ESTATISTICAS_VAZIAS`, ou seja, reproduz o regime "sem histórico" (o mesmo de hoje).
- **Exceção do GBP/USD extinta (decisão do usuário, 07/10/2026, AJUSTE-090)**: o TP 1,5x do SL (`RR_PAR`, AJUSTE-004; evidência de só 28
  operações) saiu do `moneyManager.js`. Todos os pares usam o TP/SL da Config. Operações antigas do GBP/USD têm `decisao: "RR_PAR"` e TP US$ 7,50
  (ex.: o sinal de 06/10 05:10) - ao medir as 100, separar as de antes e depois desta mudança (mesmo critério da troca de lote, 01/10). Validar no
  primeiro sinal de GBP/USD depois do deploy: o log do scanner deve mostrar `TP USD 5 / SL USD 5 / R/R 1` e o card `Risco/retorno 1 : 1`.
- **Aviso de lucro parcial criado (07/10/2026, AJUSTE-091)**: push informativo quando o lucro aberto chega a 60% do TP (config 10-95%, ligado por padrão). NÃO fecha
  nada e não altera sinal, TP/SL nem resultado; o usuário declarou que NÃO vai encerrar nenhuma operação à mão até as 100 fecharem, então a amostra segue pura (TP/SL).
  O aviso fica gravado em `avisoParcial` no sinal (hora, %, pips, preço, US$): depois das 100, comparar "teria encerrado no aviso" x desfecho real é medida honesta da ideia
  (o Laboratório, 6.28, mostrou que embolsar cedo sobe o acerto sem subir os pips por operação). Sinais já abertos e acima do limite no deploy recebem o aviso uma vez.
- **Contagem OFICIAL (lida do Firestore em 08/10/2026, ver caderno 6.29)**: desde o zerar de 04/10: 37 fechadas (19 WIN / 18 LOSS na medida do app, sem spread) + 7 abertas; o critério literal `regimeTPSL=CONFIG` já soma 144 fechadas (81 com lote 0,04 e 63 com 0,02,
  dois experimentos). Ritmo ~10 fechamentos/dia: as 100 desde o zerar chegam por volta de 15-16/10. Resultados em blocos de dia correlacionados: a regra 6.25 deve reportar também o nº de dias. Primeiro sinal CONSERVADOR: USD/CHF BUY 07/10 13:05 BRT (score 55, aberto).
- **Segurança do banco (AJUSTE-092, 08/10/2026)**: etapa 1 pronta (login por e-mail/senha na Config, `EXIGIR_LOGIN=false`). PENDENTE DO USUÁRIO: etapa 2 (ativar e-mail/senha no Console do Firebase, criar o usuário, entrar uma vez e copiar o UID).
  Depois: workflow `regras-oficial` modo `proteger` + `EXIGIR_LOGIN=true` no mesmo commit. Até lá o banco oficial segue legível publicamente.
- Ferramenta pra contar as operações do regime novo: **ainda não
  existe** (o replay `diagnostico-replay-score-ajuste037.js` imprime o
  total geral, sem filtrar por regime). Criar quando for preciso.

### O que PODE continuar durante o congelamento

- Conserto de **bug que corrompe o que é salvo** ou engana o usuário
  (como os do AJUSTE-038 a 041) — com teste isolado do motor real,
  regressões, registro no `ENGINEERING.md` e validação no primeiro
  ciclo real, como sempre. Na dúvida se é "bug" ou "mudança de
  estratégia": é mudança de estratégia, vai pra fila e pergunta-se ao
  usuário.
- Frontend, Manual, textos de aviso, documentação.
- Ferramentas administrativas **só de leitura** (`ferramentas/*.js` +
  `workflow_dispatch`), inclusive medir o resultado **líquido de spread**
  offline — sem alterar nenhum sinal.
- O usuário mexer na Config (saldo, pares, horários).

### Fila (registrada, NÃO implementar antes do descongelamento)

Detalhe em `PENDENCIAS-ESTRATEGICAS-RMI.md` e `BACKLOG-E-VISAO.md`;
itens achados em 28/09 (`ENGINEERING.md`, AJUSTE-037 a 041):

1. Spread modelado (por par) no score/expectativa — junto com 2 e 3.
2. Taxa <50% contada 3x com amostra cheia (pesoHistorico -10, RUIM -10,
   bonusDirecao -5); nota: a penalidade de histórico "errada no
   conceito" apontou pro lado certo no replay (AJUSTE-037) — medir antes.
3. Limiar "RUIM" em 50% de acerto ignora a relação TP/SL (trocar por
   expectativa, só confiável depois do spread).
4. Folga mínima entre EMAs pra classificar tendência (EUR/USD 28/09:
   tendência decidida por ~0,3 pip entre EMA50 e EMA100).
5. Recalibrar limiares de ATR/slope/distância (hoje em pips, mas os
   valores nunca foram calibrados; ATR sem relação com acerto no dado).
6. Reconferir a zona ideal do ADX (20-30) **fora da amostra** — foi
   identificada nos mesmos dados que a validam.
7. Código morto/incorreto sem efeito prático: `memoriaOperacional`
   (lê `ultimos5` que não existe no objeto BUY/SELL), `analisarAlinhamento`
   (`a > b || a < b`), `riskEngine.js`/`positionSizing.js`.
8. Teto de exposição entre pares correlacionados (evidência real em
   29/09: 4 posições abertas, todas compradas em dólar, $20 de risco
   simultâneo = ~3,1% do saldo); breakeven; stop por ATR (com $ fixo a
   distância do alvo varia muito por par: NZD/USD 12,5 pips ~ 7x o ATR
   de 5 min, USD/JPY 19,7 pips); blackout de notícias; carry trade.
9. ~~Resultado gravado no EXTREMO da vela, não no nível do SL/TP~~
   **DECIDIDO pelo usuário em 29/09/2026: NÃO mexer, nem agora nem
   depois** - a diferença (perda gravada ~15% acima do SL em média,
   ganho ~5% acima do TP; ex.: -$5,27 com SL de $5) é tolerável. Não é
   pendência: não reabrir por conta própria. (Detalhe da conferência em
   `ENGINEERING.md`, "OBSERVAÇÃO 29/09/2026".)

### Quando descongelar

Com >= 100 operações do regime novo fechadas: rodar, no regime novo,
`ferramentas/diagnostico-replay-score-ajuste037.js` (reconfere ADX fora
da amostra), `diagnostico-atr-pips.js`, `diagnostico-discriminacao-score.js`
e `diagnostico-taxa-acerto-real.js`, mais o resultado líquido de spread.
Só então decidir a fila **um item por vez**, com replay antes de cada
mudança (padrão do AJUSTE-037: o que parecia certo no conceito piorou
no dado e foi revertido).

### O que aconteceu em 28/09/2026 (resumo verificado; detalhe no `ENGINEERING.md`)

- AJUSTE-037: ADX passou a ter "zona ideal" (>=30 não soma); mudança de
  histórico proporcional **testada e revertida** (piorava o ranking).
- AJUSTE-038: EMAs/ATR entram no score na escala de pip (JPY x0,01) —
  antes o ATR era "BAIXA" em 100% dos não-JPY e "ALTA" em 100% dos JPY.
- AJUSTE-039: lote/TP/SL **sempre os da Config** (antes 124 de 124
  operações não-JPY saíam com TP/SL $3 forçado, ignorando a Config);
  exceção só GBP/USD com TP 1,5x (EXTINTA em 07/10/2026, ver abaixo). Operações novas marcadas
  `regimeTPSL: "CONFIG"`.
- AJUSTE-040: aviso de risco quando o saldo do cálculo é <= 0;
  mensagem de expectativa honesta no AGRESSIVO com histórico curto.
- AJUSTE-041: confirmação dos botões de saldo mostra "atual -> novo".
- **Pendente do usuário**: em 28/09 21:25 UTC o saldo simulado estava em
  $643,07 (usuário queria 500; o botão SUBSTITUI, não soma). Confirmar
  com `ferramentas/checar-saldo-simulado.js` (só leitura).
- **Ainda sem evidência de edge**: ~45% de acerto sem spread modelado
  não é lucro. As seções 3 e 4 abaixo continuam descrevendo 09/09 e
  **não** refletem nada disto.

---

### Revisão app x XM e marcação `execucaoXm` (10/12/2026)

- **Pinger parado de 06/12 17:50Z a 10/12 ~18:35Z.** Os dois cronjobs do cron-job.org (`forex-scanner-dispatch`, `forex-checker-dispatch`) estavam desativados com **401 Unauthorized** (token do GitHub expirado). Usuário gerou token novo (fine-grained, só `forex-assist`, Actions read/write, sem vencimento) e reativou; confirmado nos runs reais do GitHub: `workflow_dispatch` às 18:40:13Z e 18:45:12Z. Se parar de novo: olhar o painel do cron-job.org (status 401 = token).
- **Revisão (`scripts/xm/revisao.js`, workflow `xm-revisao.yml`, somente leitura), desde 25/11:** 184 sinais do app vs 123 operações fechadas na XM; 123 pareadas; **61 sinais do app (33%) sem operação na XM**, todos marcados ENCERRADA/WIN/LOSS no app (+US$ 66,28 virtuais); 0 operações da XM sem sinal. Nos pareados o app soma −66,68 e a XM −9,02: o app fecha forex em ±US$ 5 nominal, a XM paga TP ≈ +4,7…+5,3 e SL −3,0…−9,4; 15 de 123 resultados invertem. Causas dos 61: 15 símbolo ocupado (executor abre 1 por símbolo; o app conta todos), 3 XM sem atividade, 43 não identificadas (candidatas: derrapagem > 25% do SL, gestão de risco/parada do dia se alguém pôs modo 2 no F7, PC desligado 29-30/11, bug OILCASH até 25/11) — **precisam do log "Experts" do MT5 para confirmar**.
- **Marcação (`scripts/xm/marcar.js`, workflow `xm-marcar.yml`, manual com simulação por padrão):** grava em cada sinal só o campo novo `execucaoXm` (`EXECUTADA` com entrada/lote/resultado real da XM, ou `NAO_EXECUTADA` com motivo provável). Não altera nenhum campo existente nem o pipeline (checker e materias usam `update` por campo). O app mostra a caixa no cartão do forex (Risco do sinal) e das matérias-primas. Preenchido 15 dias em 10/12/2026 (113 executadas, 54 não). **Ainda não roda sozinho**: falta decidir ligar o gatilho automático depois de validar a tela com o usuário.
- Totais do app (saldo, % de acerto) **não foram alterados**: continuam contando o virtual. Decisão pendente: se a RMI/contagens devem considerar só o executado.

## 1. Origem e evolução (por que o projeto existe, e por que mudou)

Fonte: `WORKLOG_DEFINITIVO.md` (Partes 1 e 4), com reconciliação parcial
contra o código real. **Isto é um resumo, não a história completa** — o
worklog tem ~3.500 linhas e só as fases de fundação e modularização foram
lidas até agora. As fases intermediárias (nomeação da RMI, evolução dos
Sprints) ainda precisam ser cruzadas com o backup das conversas da IA
anterior que o usuário vai trazer — até lá, não tratar como definitivo.

**Fase 0 — Concepção.** O projeto nasceu para ser um assistente de
decisão em Forex com dinheiro real — nunca um "gerador de sinais".
Princípios definidos desde o início e nunca abandonados: qualidade acima
de quantidade, poucas operações de alta confiança, decisão baseada em
dado (não em opinião/achismo), evolução contínua a partir do próprio
histórico. Regra de bolso adotada desde cedo pra qualquer funcionalidade
nova: "isso realmente ajuda alguém operando dinheiro real?" — se não,
não era prioridade.

**Fase 1 — De local pra plataforma persistente.** O projeto deixou de
rodar só em tempo real e passou a precisar de execução contínua,
histórico persistente e automação sem depender de intervenção manual.
Foi quando o Firebase/Firestore virou o banco de dados oficial, e surgiu
o conceito do Result Checker (fechar operações automaticamente,
comparando preço atual com o de entrada, sem conferência manual).

**Fase 3 — Arquitetura modular.** Com o projeto crescendo, a lógica
concentrada em poucos arquivos ficou arriscada de manter. Decisão:
migrar pra módulos separados por responsabilidade, em etapas pequenas,
sob um princípio explícito: **"Primeiro preservar a lógica. Depois
reorganizar. Somente depois evoluir."** — cada etapa devia extrair uma
responsabilidade, validar, só então seguir pra próxima.

**Tensão real encontrada nesta sessão (09/09/2026)**: o usuário reportou
que o `pairAnalyzer.js` está "completamente corrompido na fase de
divisão de arquivos" — ou seja, o princípio acima (preservar lógica
antes de reorganizar) pode não ter sido seguido à risca nessa
migração específica, pelo menos nesse arquivo. Ainda não investigado a
fundo (ver seção 5). Vale ter isso em mente ao ler o restante do
worklog: o documento registra a INTENÇÃO declarada, não necessariamente
o que de fato aconteceu no código — mesma ressalva que a `CLAUDE.md` já
faz sobre toda a `DOCUMENTACAO/`.

**O que a RMI é hoje** (definido diretamente pelo usuário nesta sessão,
08-09/09/2026): RMI ("Real Money Intelligence") não é um 4º perfil
operacional ao lado de Agressivo/Balanceado/Conservador — é **toda a
inteligência gerada pelo app**, o diferencial do produto como um todo.
Um perfil "Expert RMI" chegou a ser implementado e foi revertido a
pedido do usuário por esse motivo. O nome de marca voltado ao usuário
(telas, títulos) é **"Real Money Intelligence" por extenso** — a
abreviação "FARMI", cogitada e implementada, também foi revertida a
pedido do usuário no mesmo dia. "RMI" continua sendo a sigla de uso
técnico interno (código, documentação).

---

## 2. Arquitetura técnica — pipeline real (confirmado por leitura direta do código)

```
scripts/scanner.js (cron, roda a cada 5min via pinger externo)
  │
  ├─ carregarConfiguracao()  ──> Firestore: configuracoes/geral
  │
  └─ para cada par monitorado (dentro da janela — ver "janela por par" abaixo):
       │
       scripts/pairAnalyzer.js (analisarPar)
         │
         ├─ scripts/marketData.js (getCandles)         → API TwelveData
         ├─ scripts/statisticsEngine.js (obterEstatisticasPar) → Firestore: historico
         ├─ scripts/marketAnalyzer.js (calcularQualidade)
         │     └─ scripts/historyAnalyzer.js (analisarHistorico)
         ├─ scripts/moneyManager.js (analisarFinanceiro)
         ├─ scripts/decisionEngine.js (avaliarOperacao)   ← gate de aprovação
         └─ scripts/riskManager.js (existeCooldown / salvarOperacao) → Firestore: historico

js/checker.js (Result Checker, cron separado, também 5min)
  └─ fecha operações "ABERTA" comparando candle atual com entrada,
     grava resultado (WIN/LOSS) de volta em historico
```

**Frontend** (`index.html` + `js/*.js`, sem build step, scripts simples):
`app.js` (router de abas, full re-render por troca) → `expert.js`
(Dashboard), `scanner.js` (aba Scanner, também com Start/Stop do
`scanner/status`), `historico.js`, `config.js`, `pairInsights.js`
(Sugestão de Agora), `push.js`. Todos leem/escrevem Firestore via SDK
client (`firebase-config.js`), independente do backend.

**Duplicação deliberada e documentada** (backend Node vs. frontend
browser não compartilham módulos): a lógica de janela operacional por
par (`dentroJanelaPadrao`/`parNaJanelaOperacional`/
`parElegivelJanelaAsia`) existe em 3 cópias — `scripts/scanner.js`,
`js/pairInsights.js`, `js/config.js`. Mudar a regra num lugar exige
mudar nos outros dois. Ver BUG-011/FEATURE-004/FEATURE-005 no
`ENGINEERING.md`.

---

## 3. Confirmado funcionando hoje (09/09/2026, testado nesta sessão)

Tudo abaixo foi corrigido e validado com testes isolados (Playwright
para frontend, scripts Node para backend) nesta sessão — não depende
de acesso ao Firestore real, que este ambiente não tem. Validação
final em produção ainda pendente (ver seção 5).

- **Perfil Operacional** (Agressivo/Balanceado/Conservador) — afeta
  score mínimo, exigência de multi-timeframe, histórico mínimo.
- **Config → Scanner**: lote/TP/SL, delay, cooldown, candles (com piso
  de segurança de 200), API ativa (rotação), janela de segurança,
  pares monitorados, tipo de conta/saldo — todos com efeito real
  confirmado.
- **Presets de horário** (Londres/Nova York/Ásia±madrugada/
  Personalizado), com suporte a janela atravessando meia-noite.
- **Janela adicional automática por moeda** (BUG-011): pares com
  lastro em JPY/AUD/NZD (exceto GBP/JPY, por precaução) ganham uma
  janela extra na sessão asiática, independente do preset escolhido.
- **Botão "Scanner Ativo" removido do Config** (era redundante/morto —
  o controle real é Start/Stop na aba Scanner).
- **Dashboard**: "Modo Atual" lê o perfil real (antes mostrava
  "Expert" fixo); "Sugestão de Agora" combina estrutura de mercado
  (fontes públicas, citadas) + desempenho real do histórico do
  usuário, com botão pra aplicar os pares sugeridos na Config
  (rascunho local, exige Salvar explícito — nunca grava direto).
  "Voltar para a Última Configuração Salva" descarta edição não salva.
- **Medidor de consumo de API** na Config: estima consultas/dia contra
  o orçamento de 2.400 (TwelveData), avisa se excedido.
- **Histórico**: agrupamento por data com só "hoje" expandido,
  "Minimizar Tudo" funcional; bug de HTML mal-fechado que corrompia
  grupos com mais de 1 sinal no mesmo dia, corrigido.
- **Cota do Firestore**: pollings de 2s reduzidos e pausados em segundo
  plano; `checker.js` não quebra mais sem tratamento quando a cota
  estoura; consulta de estatísticas por par limitada a 50 operações
  mais recentes (antes buscava tudo, sem limite, pra sempre) e
  corrigido bug de ordenação por campo (`dataHora`) que nunca era
  gravado — "últimas operações" agora são as mais recentes de
  verdade, não uma ordem arbitrária.

---

## 4. Conhecido quebrado ou incompleto — não mexer sem entender antes

- **Cota diária do Firestore estourada em 08/09/2026** (~55 mil
  leituras contra teto gratuito de 50 mil). As correções acima devem
  evitar repetição, mas não desfazem o consumo já feito — só reseta
  automaticamente. Enquanto isso, qualquer teste de configuração no
  app é inconclusivo (o Scanner cai no fallback `CONFIG_PADRAO`, não
  lê o que foi salvo).
- **`scripts/pairAnalyzer.js` — reportado pelo usuário como
  "completamente corrompido na fase de divisão de arquivos".** Contexto
  importante (09/09/2026): este foi especificamente o arquivo onde a IA
  anterior **empacou o projeto inteiro** — dizia repetidamente que ia
  corrigir e não corrigia, até o usuário desistir de insistir com ela.
  Ou seja, não é só um arquivo com um bug qualquer: é o ponto onde a
  tentativa anterior de seguir o princípio "preservar lógica, depois
  reorganizar" (seção 1) parece ter falhado de verdade, sem nunca ter
  sido resolvido. Só uma checagem superficial foi feita até agora nesta
  sessão (achado: variável `direcao` usada sem `const`/`let`, gerando
  global implícita — inofensivo hoje porque os pares rodam em
  sequência, mas seria condição de corrida se isso rodasse em paralelo
  no futuro). **Investigação a fundo pendente**, aguardando o backup
  das conversas da IA anterior que o usuário vai cruzar — especialmente
  útil aqui pra entender O QUE ela tentou e por que travou. Não
  presumir que está tudo certo nesse arquivo, e não repetir o padrão de
  "prometer conserto sem entregar".
- **`scripts/riskEngine.js`** — módulo de risco separado e
  parcialmente redundante com `decisionEngine.js`/`moneyManager.js`;
  usa thresholds diferentes; tem um bug conhecido (lê
  `resultado.operacao.atr`, que não existe — ATR real está em
  `operacao.indicadores.atr` — ATR fica sempre 0 nesse módulo). Não
  decidido ainda: corrigir, integrar ou remover.
- **`justificativas`** — calculado em todo o pipeline de decisão
  (`decisionEngine.js` e outros), nunca exibido no frontend. Zero
  ocorrências de "justificativa" em `js/`.
- **Campo `confianca`** (ALTA/MÉDIA/BAIXA) em `statisticsEngine.js` —
  confirmado não-lido em nenhum lugar do pipeline de decisão; campo
  morto/informativo.
- **Nenhum sinal real aprovado e fechado de ponta a ponta** desde as
  correções do BUG-007/008 (P&L de SELL invertido / checker resiliente
  a gaps de cron) — ainda não validado com uma operação real completa,
  em parte por causa da cota do Firestore hoje.
- **Documentação**: 5 arquivos históricos (`WORKLOG_DEFINITIVO.md`,
  `CHANGELOG.md`, `FASE05-RMI-EXPERT`, `DOCUMENTO_MESTRE 1.md` e `2.md`,
  ~27 mil linhas no total, formato narrativo/prosa, duplicação real
  entre eles) ainda não consolidados — aguardando o backup das
  conversas da IA anterior pra decidir o que vira referência única e o
  que vira arquivo morto/arquivado.

---

## 5. Próximo passo, em ordem

> **Contagem 05/11/2026 ~13Z (`marco-625`):** 358 fechadas CONFIG (eram 351 em 04/11 ~18Z), 9 abertas no app, 32 dias corridos desde o zerar; faltam 42 para as 400. Ritmo real nas últimas 19 h: ~7 fechadas (não as ~15/dia que a projeção anterior supunha); com as 9 abertas fechando, a projeção revisada do marco é 11 a 13/11, não 09 a 10/11.

> **Executor na demo XM (04/11/2026, AJUSTE-101, `XM-EXECUTOR.md`):** construído em modo ENSAIO (não envia ordens). Depende do usuário: republicar regras do LAB (feito por mim), compilar e ligar o EA em ensaio, comparar ~1 dia com os sinais, e só então `SoLog=false`. Motivo: as 2 primeiras entradas manuais tiveram atraso de 45 e 154 min (6.38d).

> **BANCO OFICIAL TRANCADO (04/11/2026 02:10:45Z, AJUSTE-092 etapa 3 concluída):** regras `dono()` (só o UID do dono, logado por e-mail/senha, lê e grava), publicadas pelo workflow `regras-oficial` (modo `proteger`); o próprio workflow conferiu leitura anônima = HTTP 403, e eu confirmei 403 em `scanner/mercado`, `historico` e `configuracoes`. As regras anteriores eram `allow read, write: if true`: **leitura e ESCRITA estavam abertas** desde o início do projeto até este momento (não há como saber se alguém acessou; o risco era a corrupção silenciosa do `historico`). O app passou a exigir login (`EXIGIR_LOGIN = true`, cache v22); o usuário confirmou que entra e vê os dados. Robôs (administrador) não são afetados; verificação pós-bloqueio no log do scanner/verificador abaixo. Reverter: `regras-oficial` modo `reverter` + `EXIGIR_LOGIN = false`. ATENÇÃO: a leitura pública que eu usava (REST com a chave web) NÃO funciona mais; os marcos usam `scripts/marco/regra625.js` (workflow `marco-625`). Sinal por IA: as regras `dono()` já cobrem `historico_ia` para o dono; nenhuma regra extra necessária para o botão (a gravação é por administrador).

> **Marcos 6.25 por credencial de administrador (04/11/2026, `scripts/marco/regra625.js`, workflow `marco-625`):** reproduz EXATAMENTE os números da leitura pública (100 primeiras: -8,27 pips/op líquido, IC95 [-13,96; -2,80]; 200 primeiras: -3,15 [-8,89; +2,27]). Contagem em 04/11 01:46Z: **334 fechadas** (CONFIG, desde o zerar de 04/10 00:42Z), 27 dias de operação, 31 corridos; 3 abertas. **Faltam 66 para as 400**; ritmo recente ~7 fechadas/dia, então o marco deve cair por volta de 12-14/11, depois do lembrete de 08/11 (que só confere a contagem e reagenda). Este é o caminho que continua valendo depois de trancar o banco (AJUSTE-092 etapa 3). O workflow NÃO decide R1/R2/R3 (falta a comparação com o ALEATORIO e a leitura da regra).

> **Segurança — verificado em 04/11/2026:** o repositório `forex-assist` é PÚBLICO e o banco oficial é legível sem login (leitura anônima com a chave web pública devolveu HTTP 200 para `scanner/mercado` e `historico`; escrita NÃO testada de propósito). A chave web do Firebase não é segredo por desenho; o que protege é a regra do Firestore, e hoje ela está aberta. "Só eu uso o app" não protege: a config está no repositório público. Correção pronta e pendente do usuário (AJUSTE-092, etapas 2/3: login por e-mail/senha, UID, workflow `regras-oficial` modo `proteger` + `EXIGIR_LOGIN=true`). Segredos de verdade (service accounts, Anthropic, TwelveData, `XM_INGEST_TOKEN`) estão em GitHub Secrets, fora do código. **NÃO tornar o repositório privado sem antes recalcular os minutos do GitHub Actions:** os crons atuais (scanner 15 min, result-checker 5 min) gastam na ordem de 10 mil minutos/mês, bem acima da cota de repositório privado (2.000 no plano grátis, 3.000 no Pro); em repositório público é grátis. Revisão dos repositórios (o que fica público/privado) combinada com o usuário para depois.

> **Spread no app e perda do dia liberada (23/11/2026, AJUSTE-117, 6.65):** o app passa a julgar TP/SL com o spread médio real da XM (2,0 a 3,8 pips por par): TP só depois de TP + spread, SL antes de SL - spread, valor gravado igual (±US$ 5). ÉPOCA NOVA: sinais fechados desde 23/11 levam `spreadAplicadoPips` e as medidas não descontam o spread de novo; o acerto do app deve cair 4-6 pontos. Conferir os primeiros fechamentos. No executor v1.20 perda (-US$ 15) e meta (+US$ 10) do dia têm chaves separadas e as DUAS só registram por padrão (o usuário liberou o bloqueio por perda e voltou atrás no mesmo dia); nada bloqueia até ele ligar pelo F7.

> **Executor v1.20 (23/11/2026, AJUSTE-116): gestão com 3 modos, padrão SÓ REGISTRA.** Primeiro dia real (6.63): 3 operações da mesma aposta (contra o dólar), -US$ 15,15; saldo da demo US$ 970,23 (bate com o cruzamento). Usuário decidiu rodar full time e só bloquear/parar (perda -15, meta +10) depois de saber o que o app faz. v1.20 registra no log `[GESTAO-LOG]` o que bloquearia (exposição por moeda, 17h-19h, perda/meta do dia) sem mudar as entradas; ligar o bloqueio é F7 -> modo 2. Aguarda o usuário compilar.

> **Operação na conta DEMO INICIADA (22/11/2026 à noite, Brasília):** executor em `SoLog=false` (modo real na demo), confirmado pelo usuário; primeiras ordens ainda não lidas. Conferência das primeiras operações fechadas: workflow `xm-cruzar`. Incidente do mesmo dia (EAs reiniciados sem token por dois cliques no Navegador) e regra de operação (F7 edita, dois cliques substitui) em XM-EXECUTOR.md. Marcos de avaliação: 400 fechadas E >= 30 dias (6.37/6.38).

> **Decisão de 23/11/2026: meta do dia (+US$ 10) como aviso (AJUSTE-115) e início da operação na conta DEMO.** O executor (v1.10) passa de ENSAIO (`SoLog=true`) para `SoLog=false` na demo, por ação do usuário no MT5; trava de conta demo, lote <= 0,05, 3 posições, derrapagem 25% do SL. O EA não implementa perda do dia, meta, lado do dólar nem 17h-19h (só aviso no app). Avaliação = marcos 6.37/6.38 (400 fechadas E >= 30 dias). Passos em XM-EXECUTOR.md.

> **Caminho do dia e botão de decisão (22/11/2026, 6.61-6.62, AJUSTE-114):** "lucro antes da perda" acontece em ~49% dos dias, simétrico com o oposto (passeio aleatório, sem memória). Regra A "trava o ganho" (+US$ 10 no dia): mesmo resultado com 1/3 menos operações e 31,7% de dias negativos (candidata). Regra B "não vai atrás da perda": as operações puladas renderam +US$ 135 (sem evidência de ajuda). Botão "Entrei / Não entrei" no Painel grava a decisão do usuário antes do desfecho para avaliar, depois de >= 100 decisões e >= 4 semanas, se o "você decide" agrega valor (critério pré-registrado). Pendente: o usuário decidir se a meta do dia (+US$ 10) entra como 5ª regra de aviso.

> **Limites de risco no ar como AVISO (21/11/2026, AJUSTE-113, 6.60):** perda do dia US$ 15, 3 abertas, 2 por lado do dólar, sem 17h-19h; calculados sobre os sinais do app (o app não vê as ordens reais). No histórico bloqueariam 63,5% dos sinais (o de 3 abertas sozinho, 151 de 539) e reduziriam o pior dia de US$ 35 para US$ 25; esperança por operação inalterada (diferença tomados x bloqueados dentro do ruído). O número de abertas é decisão de tolerância a risco do usuário, não de desempenho. Pendente: usuário confirmar se o 3 fica ou sobe.

> **Caminho 1 escolhido (20/11/2026): app como apoio à decisão.** Primeira peça no ar: bloco "Histórico real · você decide" no cartão do sinal ativo do Painel (AJUSTE-112): acerto passado do par, do horário e geral, com margem, empate com custo e veredito. Próxima peça: gerente de risco (perda máxima do dia, operações por dia, exposição no mesmo lado do dólar) para as operações que o usuário marca como reais.

> **Momentum diário (6.58) REPROVADO (20/11/2026, 6.59):** 10 pares, 2005-2026, velas D1 da XM: mensal bruto +0,017%/mês, com spread e swap -0,169%/mês (IC 97,5% -0,40 a +0,07), as duas metades negativas; semanal -0,060%/semana (IC inteiro negativo). Bruto ~ direção sorteada; o swap da XM vira o zero em perda. 12 avaliações pré-registradas sem vantagem. Decisão pendente do usuário sobre o rumo (ver conversa de 20/11).

> **Fase 0 em M1 REPROVADA (19/11/2026, 6.56):** 567 sinais do MESMO scanner em velas de 1 min (04/10 a 13/11), julgados no bid/ask da XM: 43,3% de acerto, -4,59 pips/op (IC 97,5% -8,35 a -1,04), pior que a direção sorteada (t = -0,90); sem spread -1,26; SL x3 -0,34 sem swap / -2,58 com swap. Idêntico ao M5 (-4,60). Família de sinal sem vantagem detectável em 10 avaliações pré-registradas; Fase 1 cancelada. Decisão pendente do usuário: próximos passos (transparência no app, política de custo, novo desenho de sinal no Lab).

> **Pré-registro 6.53 REPROVADO nos 6 testes (19/11/2026, 6.54):** par em alta na semana, ADX, RSI, ATR/SL e score do sistema não separam operações boas de ruins com custo real (todos os IC 99,17% contêm 0; score alto até pior no ponto estimado); T5: variação entre semanas compatível com o acaso (p = 0,11), autocorrelação dia a dia -0,04. Próximo: Fase 0 M1 (6.45).

> **Pré-registro 6.51 (filtro de regime pelo dólar) REPROVADO (19/11/2026, 6.52):** T1 (eficiência do dólar nas 24 h antes do sinal) diferença -0,39 pips/op; T2 (a favor da deriva das 24 h) +4,39 com IC 97,5% -4,41 a +13,04 e +0,76 sem a semana de 09/11. A tendência do dólar explica o resultado depois do fato, mas não é previsível antes do sinal. Encerrado sem variantes. Depois da 400a (106 com velas até 18/11): XM +5,15 pips/op (IC95 -2,61 a +11,79). Próximo: Fase 0 M1 (6.45).

> **Semana de +US$120 explicada (17/11/2026, 6.49-6.50):** 85 operações depois da 400a: +US$124,99 no app, 64,7%; XM com bid/ask +4,6 pips/op (IC contém 0). Ganho concentrado em apostas de dólar COMPRADO (44 ops, 81,8%) na única semana de tendência limpa do dólar do período (09/11: deriva +1,07%, eficiência 0,26, o triplo das outras); sem esse grupo, 46,3% e -US$15. Outras semanas ficaram entre -US$72,5 e +US$25. Acumulado desde 04/10 (485): +US$47,5 no app sem spread, líquido com spread ~ -1,9 pip/op. Hipótese post hoc: sistema seguidor de tendência, vai bem em tendência do dólar e mal em vai e volta. Pipeline NÃO mudou. Próximo: Fase 0 M1 (6.45).

> **Velas M5 e M1 da XM completas (13/11/2026, 6.48):** 20 arquivos conferidos (M1 reproduz M5 em 99,99%); rejulgamento com 396/400: XM -4,60 pips/op (IC95 -7,31 a -2,11) x app -3,43; R1 se mantém. REVISÃO do 6.47 com dados completos: média dos 5 melhores do treino no teste +1,97 (era -2,97 com 377), persistência de ranking ~0 e efeito de regime (segunda metade melhor para quase todas as regras); candidata para amostra nova: SLx3 +semRollover +max3/dia +max2/ladoUSD. Próximo: Fase 0 em M1 (6.45).

> **Busca de gestão (13/11/2026, 6.47):** 72 regras, treino x teste: a melhor do treino (+15,6 pips/op, 90% de acerto) vira -2,9 no teste; correlação de postos treino x teste -0,22. Nenhuma configuração se sustentou. SL x3 aprovado como braço secundário; teste de gestão (<= 3 regras) vem depois da Fase 0.

> **Pré-registro H_M1 (base de 1 minuto) APROVADO em 13/11/2026 (6.45)**; exportador v1.10 pronto (M5 para fechar as 23 sinais sem dados, M1 para a Fase 0). Descritivo de SL x3 e da regra "4 WIN ou 3 LOSS" nas 377 (6.46): SL x3 sobe o acerto para 73,9% mas fica em -1,28 pips/op (IC95 -8,2 a +5,1); a regra de dia não muda a esperança (sinal do efeito inverte entre SL x1 e x3).

> **Rejulgamento das 400 com velas da XM (13/11/2026, 6.44):** 377 de 400 com dados; 90,2% dos WIN/LOSS iguais; 31 WIN->LOSS x 6 LOSS->WIN (custo); acerto XM 41,1% x app 47,7%; líquido XM -4,92 pips/op (IC95 -7,81 a -2,30) x app -3,56. Feed pouco importa (entrada mediana a 0,9 pip); R1 se mantém e fica mais forte. Spread real ~ tabela (exceto rollover: p90 7-16 pips às 17-19h). Faltam velas de 7 pares de 06 a 13/11 (23 sinais).

> **MARCO DAS 400 ATINGIDO (09/11/2026; 400ª fechou em 08:20Z) => R1 pela regra 6.25 (`LABORATORIO-E-ANALISES.md` 6.39):** 400 primeiras: acerto 48,0%, bruto -1,12 pips/op (IC95 -4,28 a +1,85), líquido -3,47 (IC95 -6,63 a -0,50). Sem vantagem demonstrada; dinheiro real fora; nenhum ajuste em cima destas 400. Próximo passo: decisão de produto com o usuário (e, se houver premissa nova, teste em período separado). O ALEATORIO só cobre ~295 (arquivado); R1 vale pelo IC.

> **Marco das 400, checkpoint de 08/11/2026 15:01Z:** 392/400 fechadas CONFIG (faltam 8; 9 abertas; 35 dias). Líquido -3,17 pips/op, IC95 -6,39 a -0,09 (limite superior caminhando para zero; classificação no fio da navalha). Previsão da 400ª: 09/11; checagem agendada para 09/11 09:00 (Brasília). Uso do ALEATORIO nas 400 pré-registrado em `LABORATORIO-E-ANALISES.md` 6.38e (só a janela comum do placar arquivado).

> **Relatório no Telegram (05/11/2026, AJUSTE-110):** diário seg-sex 18:30 de Brasília e semanal sexta 18:40, números do leitor da 6.25, sem IA. Ver `TELEGRAM.md`. Leitura real de 05/11 19:08Z (364 fechadas): líquido -4,04 pips/op, IC95 -7,64 a -0,70, acerto 47,0% (informativo; a decisão é só no marco das 400, pela regra 6.25 + ALEATORIO).

> **Executor XM v1.10 (05/11/2026, AJUSTE-109):** o ensaio de 04-05/11 (15 FARIA) bateu 15/15 com o `historico` (direção, TP/SL, nenhum sinal perdido). Prova o transporte, não a execução na XM. v1.10 acrescenta guarda de derrapagem (25% do SL), `MaxPosicoes` 3 e spread no log. Falta o usuário recompilar e, se quiser, ligar `SoLog=false` (demo; parar de operar à mão). Ver `XM-EXECUTOR.md`.

> **Decisões de 04/11/2026:** (1) botão "Gerar sinal por IA" segue pela opção A (o botão grava um pedido no banco; um workflow a cada ~5 min lê o pedido e gera o sinal; latência de minutos, nunca no app com chave) — ainda a implementar, depois do teste de gravação (`dry_run=0`). (2) Exportador XM segue só leitura. (3) Entrada automática na conta demo (EA separado, `XM_Executor`) foi levantada pelo usuário e está EM ABERTO: ver recomendação na conversa de 04/11 (EA separado do exportador, só demo, lote fixo, uma por par, trava de segurança, só depois de validar o casamento sinal x operação).

> **Exportador XM (03/11/2026, AJUSTE-098, `XM-EXPORTADOR.md`):** opção A escolhida (só leitura, demo). **VALIDADO em dados reais (03/11/2026 23:37Z):** EA ligado na demo XM, dados chegando a cada minuto, saldo calculado = real. A conta de US$ 1.000 é a MESMA conta antiga com saldo redefinido (10.000 em 01/10 -> 100 em 02/10 -> 1.000 em 31/10 00:29:49Z): marco de partida do teste = 2026-10-31T00:29:49Z, sem nenhuma operação depois dele até 03/11; as 85 fechadas anteriores não contam. Explica o −21,09 (6.38b). O MT5 precisa ficar ligado.

> **Decisões de 31/10/2026 (6.37/6.38):** conta XM nova de US$1.000, lote 0,02, TP/SL 5/5; checagens mecânicas (400 fechadas e >= 30 dias, ~700, teto 1.000); Laboratório ao vivo ARQUIVADO (rotulador desligado, dados preservados em `DOCUMENTACAO/arquivo-lab/` e no Firestore LAB; replay e candles mantidos); SINAL POR IA pré-registrado (forward, coleção `historico_ia` separada, avaliação só por disparo programado, mesma métrica e barreiras do app). Pendente do usuário para ligar a IA: secret da API e teto de gasto.

> **Marco dos 200 (30/10/2026, 6.36):** a 200a oficial fechou em 22/10 11:00Z (17 dias): -3,15 pips/op líquido, IC95 [-8,89; +2,27]; ALEATORIO -5,37 contra ATUAL -3,71: R2 de novo. Todas as 299 fechadas (24 dias): -3,42 [-7,39; +0,17]. A melhora de 15-16/10 se desfez (201a-299a: 49,5%, -3,96). Proposta pendente de decisão: desfecho final em 400 fechadas e >= 30 dias. Conta demo XM: balance 11,88 (de 176,88 em 16/10), 0 posições, depois de esticar o stop para ~US$10 e abrir lotes correlacionados; 6.36.

> **Marco dos 100 (16/10/2026, 6.35):** a 100a operação oficial fechou em 14/10 12:40Z. Métrica da 6.25 nas 100 primeiras: -8,27 pips/op líquido, IC95 -13,96 a -2,80, 10 dias (mecânico = R1; pela ressalva dos 15 dias a classificação vigente é R2: estender a 200 operações e >= 15 dias, ~21/10, sem mudar nada). As 43 seguintes: +7,03 pips/op (65% de acerto), vindas de dias de dólar fraco e cruzados (descritivo). Nada do pipeline foi alterado.

> **Atualização 16/10/2026 (Laboratório, só offline; nada mudou no pipeline oficial):** (1) "TP sem SL" e stop largo foram TESTADOS E REPROVADOS no replay de 360 dias (6.31/6.33): o acerto sobe de 45% para 66-83% sem melhorar a expectativa (-1 a -9 pips/op líquido), com cauda de -500 a -910 pips por operação; conta de US$100 com todas as entradas esgota em semanas (-US$6/dia, igual ao app ao vivo). (2) H_GBP ("pares com GBP são melhores") REPROVADA (6.32/6.34): nos 12 meses GBP foi o pior grupo. (3) Conta demo XM (6.30): equity 87,82 / balance 130,30 em 15/10 com 14 posições abertas sem SL; o "100% de win" vem de operar sem SL (17/17 fechadas), não do par. (4) 4 chaves TwelveData: demanda real ~4.000/dia contra 3.200; rotulador do Lab não fica mais vermelho por 429 (AJUSTE-093); estimador da Config ainda subestima (não inclui o verificador). Regra dos 100 sinais (6.25) segue valendo.

**Pendente da sessão de 11/09/2026, pedido explícito do usuário pra
retomar primeiro amanhã** (ele estava satisfeito com o dia mas
cansado demais pra decidir isso à noite):

0a. **Decidir sobre o plano Blaze do Firebase** (pay-as-you-go, mesma
    cota grátis de 50 mil leituras/dia do Spark continua valendo -
    só cobra o excedente, provavelmente poucos centavos de dólar/mês
    no volume atual, mas confirmar o valor exato na página de preços
    do Firebase antes de decidir, e lembrar que exige cartão de
    crédito cadastrado na conta Google Cloud). Contexto: cota do
    Firestore bateu 51 mil leituras/dia em 11/09 (confirmado no
    console real do usuário) - mesmo padrão de estouro já registrado
    antes nesta sessão (ver ENGINEERING.md, correção do polling de
    status do Scanner de 2s pra 15s).
0b. **Levantar tudo que é necessário pra rodar 24h sem delay de
    tempo** (aproximar o ciclo do backend do "tempo real"), **mantendo
    a janela de abertura de sinais novos em 07:30-00:00** (isso não
    muda - só o monitoramento/fechamento de operações já abertas, que
    `js/checker.js` já roda sem gate de horário, precisa ficar mais
    ágil). Pontos já identificados nesta sessão que qualquer
    levantamento precisa considerar: (a) cota de leitura do Firestore
    (item 0a acima - é o gargalo mais imediato); (b) limite de
    requisições da API de preço TwelveData (usuário vai buscar uma 4ª
    chave, de 2400 pra 3200 requisições/dia - mas isso não resolve a
    cota do Firestore, são orçamentos independentes); (c) granularidade
    mínima prática de cron do GitHub Actions (hoje 5 em 5 minutos via
    pinger externo cron-job.org apontando pro workflow_dispatch -
    confirmar se dá pra encurtar de forma confiável); (d) qualquer
    coisa nova que aparecer ao investigar os três itens acima.
    **Ainda não é uma pesquisa feita - é a tarefa em si, a começar
    amanhã.**

---

Itens mais antigos (09/09/2026), ainda não revisitados:

1. Aguardar a cota do Firestore resetar; confirmar no console do
   Firebase que as leituras voltaram a um patamar saudável (bem abaixo
   de 50 mil/dia) com as correções desta sessão no ar.
2. Receber o backup das conversas da IA anterior (usuário vai trazer).
   Ler do mais recente pro mais antigo — o início mudou muito ao longo
   do projeto, o que foi decidido por último é o que vale.
3. Cruzar esse backup com `pairAnalyzer.js` especificamente — é o
   arquivo que o usuário já sinalizou como suspeito.
4. Consolidar a documentação histórica (5 arquivos → estrutura única,
   sem duplicação), usando o backup pra decidir o que preservar.
5. Auditoria arquivo por arquivo, **na ordem real do pipeline**
   (seção 2 acima), não alfabética — cada arquivo produz uma decisão
   (funciona / não funciona / funciona mas está morto / corrigir agora
   / registrar como melhoria futura), não um ensaio. Prioridade: bugs
   que contaminam o que é salvo em `historico` (afeta aprendizado
   futuro) vêm antes de bugs cosméticos ou código morto sem
   consumidor.

> **23/11/2026 — Fibonacci (6.66/6.67): REPROVADA** (246 ops, 37 dias, média −1,59 pips/op, IC97,5% [−4,07; +0,95]; 1ª metade +1,43 / 2ª −4,61). Família encerrada, sem variantes. **Regra do usuário desde 23/11: só dados reais e só conta demo** (nada de simulação com entrada hipotética como base de decisão).

> **24/11/2026 — Pausa depois de perda (6.73/6.74): SEM EVIDÊNCIA** (N=2 e N=3 sobre 572 fechadas: diferença +0,47 e −0,18 pips, ICs de ±5–6 pips; depois de WIN 50,8% x depois de LOSS 51,5%; dias: sem agrupamento, z −0,93). Não vira aviso novo. Também registrados: ganho intermediário (6.69: encerrar no limiar não melhora a média), pré-registro de matérias-primas Fase A (6.70, só dados após 25/11) e copytrade da XM (6.71/6.72).

> **24/11/2026 — App x XM, sinal a sinal (6.75):** app +US$ 20 (12 fechados) x XM +US$ 10,13 (4 fechados). Os 18 sinais chegaram ao executor; ele tomou 7 (10 pulados por limite de 3 posições, 1 por posição existente: +US$ 15 no app). Nas operações em comum o resultado coincide, **exceto EUR/GBP: LOSS no app, aberta há 16 h na XM** (ocupa uma vaga). O silêncio da tarde é do app (1 sinal aberto por par + janelas), não da fila. Próximos: decidir MaxPosicoes (F7), exportar M5 dos 10 pares desde 19/11 para rejulgar com preço da XM.

> **24/11/2026 — Decisão do usuário: `MaxPosicoes` do executor de 3 para 12** (F7, sem recompilar), para a XM tomar quase todos os sinais do app (paridade app x XM, 6.75). Vale a partir da linha `maximo 12 posicoes` no log do MT5 (horário a registrar); as operações do executor ANTES dela foram selecionadas pelo limite de 3 e não são comparáveis com as de depois. A regra de 1 posição por símbolo e a gestão em modo só-registro não mudaram.

> **Marco do executor com MaxPosicoes = 12:** linha `iniciado em modo REAL NA DEMO ... maximo 12 posicoes` às **20:59:21 de 24/11/2026 (Brasília) = 23:59:21Z**, confirmada em print do MT5 (modo REAL, v1.20, gestão em modo 1). Sinais do executor a partir dessa hora são comparáveis entre si; os anteriores foram selecionados pelo limite de 3.

> **25/11/2026 — App x preço da XM (6.76):** rejulgando 78 sinais (19/11 a 24/11) com M5 reais da XM, o app concorda em 97% (68/70; 100% depois do spread no app, 17/17). Divergências restantes = ruído de fronteira (EUR/GBP de 24/11: quase-acerto de 0,3 pip; USD/CHF de 23/11: spread, já corrigido). Recomendação: repetir a conferência com ~100 sinais com spread antes de mexer no app (opção C = julgar com barras da XM).

> **25/11/2026 — Matérias-primas ao vivo (6.78):** ouro, petróleo e Nasdaq com alvo/stop/lote adaptativos, sinais em `historico_materias` (aba "Mat." do app, push igual ao forex, marcado TESTE) e ordens reais na conta demo pelo executor v1.30. Código e regras do LAB publicados; **falta o usuário compilar o exportador v1.10 e o executor v1.30 no MT5**. O veredito segue pré-registrado (>= 300 operações em >= 20 dias, só dados após 25/11), com expectativa baixa.
