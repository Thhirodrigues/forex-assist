# Passo a passo: exportar o histórico longo de M5 (10 pares + ouro) para o teste NÍVEIS (6.84)

**Por quê:** o teste NÍVEIS (`LABORATORIO-E-ANALISES.md` 6.84) deu 23 setups em 18 dias (INCONCLUSIVA). Precisa de ≥ 100 operações por braço. Com ~14 meses de M5 dos 10 pares espera-se ~170 setups; o ouro (braço separado, emenda 1) idem. **Somente leitura:** o script `XM_ExportarBarras` não envia ordens e não usa a internet. Pode rodar com o mercado aberto, mas o melhor momento é o fim de semana.

**Regra de ouro:** não rodar `lab/niveis.js` sobre esses arquivos antes da hora (a sessão que recebe os arquivos só entrega e confere; quem roda é a sessão da nuvem, uma vez).

## Parte A: no MT5 (quem faz: o usuário, no PC da XM)
1. Abra o MT5 (conta **demo**). Confira que a bolinha de conexão (canto inferior direito) mostra sinal.
2. **Não feche** os gráficos do `XM_Exporter` (EURUSD H1) nem do `XM_Executor` (GBPUSD H1). O script abre e fecha gráficos extras sozinho.
3. Aperte **Ctrl+N** (Navegador) > **Scripts** > `XM_ExportarBarras`. Se não aparecer, clique com o botão direito em "Scripts" > **Atualizar**.
4. **Arraste** o script para o gráfico **EURUSD H1** (ou outro). Na janela, aba **Entradas**:
   - `Desde` = `2025.10.01 00:00`
   - `Periodo` = `PERIOD_M5`
   - `Pares` = deixe a lista dos 10 pares como está
   - `Sufixo` = vazio
   - `EsperaSeg` = `180`
5. Clique **OK**. Acompanhe na aba **Especialistas** (Ctrl+T). Leva de 5 a 20 minutos. **Não mexa** nos gráficos enquanto roda. Termina com a linha `XM_ExportarBarras: pronto, ... barras (M5) ...`.
6. **Confira o log** (tire foto ou copie as linhas, sem segredo nenhum nelas):
   - cada par deve mostrar `de 2025.10.0x ... a 2026.12.xx` e algo entre 80 mil e 95 mil barras;
   - se algum par começar **depois** de outubro de 2025 e o número de barras for ~100.000, o limite do MT5 cortou o histórico: vá em **Ctrl+O > Gráficos > Máx. de barras no gráfico**, ponha `1000000`, OK, **reinicie o MT5** (o perfil `Forex Assist` reabre os robôs; confirme na aba Especialistas as linhas `XM_Exporter iniciado` e `XM_Executor iniciado`) e repita o passo 4;
   - linhas com `<<< ATENCAO ... lacuna(s)`: me mande (lacunas de fim de semana e feriado são normais; o aviso é só para 1 a 40 h).
7. **Ouro:** repita o passo 4 mudando só `Pares` para `GOLD` (apague os outros). Mesmo `Desde`, mesmo `Periodo`, `EsperaSeg` 180. Deve gerar `xm_barras_M5_GOLD.csv` com ~75 a 90 mil barras e dia de servidor começando às 01:00.
8. Os arquivos ficam em: no MT5, **Arquivo > Abrir pasta de dados > MQL5 > Files**. Procure os 10 `xm_barras_M5_<PAR>.csv` e o `xm_barras_M5_GOLD.csv`. **Ignore `xm_swaps.csv`** (o script o regrava só com o ouro na segunda rodada; não leve para o repositório).

## Parte B: levar os arquivos ao repositório (duas opções)
**Opção 1 (recomendada): a sessão local no PC da XM.** Cole nela o bloco abaixo.
**Opção 2:** compacte os 11 arquivos num .zip ou .rar e envie nesta conversa; a sessão da nuvem confere e publica.

### Bloco para colar na sessão local
> Tarefa de ENTREGA de dados, somente isso. O usuário rodou o script `XM_ExportarBarras` (M5, desde 2025.10.01) para os 10 pares e para o GOLD; os arquivos `xm_barras_M5_*.csv` estão em `MQL5\Files` (Arquivo > Abrir pasta de dados). Faça:
> 1. `git fetch origin main` e integre na sua branch.
> 2. Confira cada arquivo: primeira e última data (colunas `hora_servidor`, em segundos), número de linhas, e se tem duplicatas de data. Reporte uma tabela. Não corrija nem apague dados.
> 3. Comprima cada arquivo com gzip (mesmo conteúdo, sem alterar) e salve assim: os 10 pares em `DOCUMENTACAO/arquivo-xm/historico/pares/xm_barras_M5_<PAR>.csv.gz` e o ouro em `DOCUMENTACAO/arquivo-xm/historico/ouro/xm_barras_M5_GOLD.csv.gz`. **Não** copie `xm_swaps.csv`.
> 4. **NÃO rode `lab/niveis.js`** nem altere qualquer arquivo em `lab/`: o teste é pré-registrado (6.84) e roda uma única vez, pela sessão da nuvem.
> 5. Commit só desses arquivos, push na sua branch (`claude/sessao-local-xm`) e me diga o nome do commit. Nada de force-push.

## Parte C: depois que os arquivos estiverem no repositório (sessão da nuvem)
1. Conferir datas e contagens (acima de 100 operações por braço é o que o teste precisa; abaixo = INCONCLUSIVA de novo, sem estatística de resultado).
2. Rodar **uma vez**: `node lab/niveis.js DOCUMENTACAO/arquivo-xm/historico/pares/xm_barras_M5_*.csv.gz` e `node lab/niveis.js --ouro DOCUMENTACAO/arquivo-xm/historico/ouro/xm_barras_M5_GOLD.csv.gz` (ou o workflow `lab-niveis.yml`, manual).
3. Registrar o resultado no caderno (6.84, rodada 2), qualquer que seja.
