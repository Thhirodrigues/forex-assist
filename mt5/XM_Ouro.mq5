//+------------------------------------------------------------------+
//| XM_Ouro.mq5 - Forex Assist                                       |
//| Sinal do OURO calculado DENTRO do MT5 (pre-registro 6.81).        |
//| A regra e a MESMA de lab/materias.js (6.78/6.78-B): no fechamento |
//| das velas M1 de :29 e :59 (UTC), ER >= 0,30 em 60 velas, |net| >= |
//| 4 spreads, spread <= 1,5 x mediana das 1.440 velas anteriores,    |
//| fora de 17h-18h de Brasilia; T = max(0,5 x R15; 8 x spread med.), |
//| S = T; lote pelo risco de US$ 1 com piso no minimo, sem sinal se o|
//| minimo passar de US$ 7,50. Entra a mercado no 1o tick da vela     |
//| seguinte, TP = T e SL = S a partir do preco executado.            |
//| SO DEMO. Comeca em ENSAIO (SoLog=true). Nao usa internet nem      |
//| token: so opera e grava MQL5\Files\XM_Ouro_decisoes.csv.          |
//| Uma posicao por vez (so as DESTE EA, numero magico proprio).      |
//| Nunca fecha, altera nem apaga ordens (TP/SL fecham).              |
//+------------------------------------------------------------------+
#property copyright "Forex Assist"
#property version   "1.00"
#property description "Sinal do ouro calculado no proprio MT5 (pre-registro 6.81). So DEMO; comeca em ensaio."

#include <Trade\Trade.mqh>

input string Simbolo        = "GOLD";          // simbolo do ouro na corretora
input bool   SoLog          = true;            // true = ENSAIO: so grava a decisao, NAO envia ordens
input double LoteMax        = 0.02;            // teto de seguranca do lote (0,01 a 0,05)
input long   NumeroMagico   = 20261201;        // identifica as ordens deste EA (o XM_Executor v1.31 ignora este numero)
input int    DesvioPontos   = 50;              // desvio maximo de preco aceito na ordem
input int    MaxAtrasoSeg   = 30;              // nao entra se a vela nova ja tem mais que isto (EA ligado no meio da vela)

// constantes da regra (iguais a lab/materias.js PARAMS e ADAPT; nao sao parametros: mudar = novo pre-registro)
#define JANELA        60
#define ER_MIN        0.30
#define NET_MIN_SP    4.0
#define SPREAD_MAX_X  1.5
#define HIST          1440
#define FRAC_R15      0.5
#define MULT_SPREAD   8.0
#define RISCO_USD     1.0
#define RISCO_MAX_USD 7.5
#define JANELA_R15_S  900
#define MIN_VELAS_JAN 10
#define MIN_JANELAS   20
#define ARQUIVO       "XM_Ouro_decisoes.csv"

CTrade   trade;
datetime g_ultBarra = 0;      // abertura (hora do servidor) da ultima vela nova ja tratada

//--- util ---------------------------------------------------------
double Mediana(double &a[])
  {
   int n = ArraySize(a);
   if(n == 0) return 0.0;
   double s[];
   ArrayCopy(s, a);
   ArraySort(s);
   int m = n / 2;
   return (n % 2 == 1) ? s[m] : (s[m - 1] + s[m]) / 2.0;
  }

long OffsetServidor()
  {
   return (long)MathRound(((double)TimeTradeServer() - (double)TimeGMT()) / 1800.0) * 1800;   // igual ao exportador
  }

string IsoUtc(const long utcSeg)
  {
   MqlDateTime d;
   TimeToStruct((datetime)utcSeg, d);
   return StringFormat("%04d-%02d-%02dT%02d:%02d:%02dZ", d.year, d.mon, d.day, d.hour, d.min, d.sec);
  }

void Gravar(const string linha)
  {
   int h = FileOpen(ARQUIVO, FILE_READ | FILE_WRITE | FILE_TXT | FILE_ANSI | FILE_SHARE_READ);
   if(h == INVALID_HANDLE) { Print("XM_Ouro: nao consegui abrir ", ARQUIVO, " (erro ", GetLastError(), ")"); return; }
   if(FileSize(h) == 0)
      FileWriteString(h, "vela_decisao_utc,resultado,direcao,T,S,lote,risco_usd,er,r15,spread_med,spread_vela,preco_ref,abertura_seguinte,preco_exec,atraso_s,detalhe\r\n");
   FileSeek(h, 0, SEEK_END);
   FileWriteString(h, linha + "\r\n");
   FileClose(h);
  }

bool TemPosicaoDesteEA(const string sym)
  {
   for(int i = PositionsTotal() - 1; i >= 0; i--)
     {
      ulong tk = PositionGetTicket(i);
      if(tk == 0) continue;
      if(PositionGetString(POSITION_SYMBOL) == sym && PositionGetInteger(POSITION_MAGIC) == NumeroMagico) return true;
     }
   return false;
  }

//--- a regra (espelho de lab/materias.js) --------------------------
// r[] em ordem cronologica (r[0] mais antiga), i = ultima vela FECHADA; ms em UTC = (time - offset)
// devolve +1 compra, -1 venda, 0 nada; preenche er
int SinalEm(MqlRates &r[], const int i, const double pt, double &er)
  {
   er = 0.0;
   if(i < JANELA || (long)(r[i].time - r[i - JANELA].time) != (long)JANELA * 60) return 0;
   double net = r[i].close - r[i - JANELA].close, caminho = 0.0;
   for(int q = i - JANELA + 1; q <= i; q++) caminho += MathAbs(r[q].close - r[q - 1].close);
   if(!(caminho > 0.0)) return 0;
   er = MathAbs(net) / caminho;
   if(er < ER_MIN || MathAbs(net) < NET_MIN_SP * r[i].spread * pt) return 0;
   return net > 0 ? 1 : -1;
  }

// T (= S) pela volatilidade das 1.440 velas ate i; false se faltar dado
bool Dimensionar(MqlRates &r[], const int i, const double pt, const int dig, const long off, double &T, double &r15, double &spMed)
  {
   if(i < HIST - 1) return false;
   double sps[], amp[];
   ArrayResize(sps, 0); ArrayResize(amp, 0);
   long chave = -1; double hh = 0, ll = 0; int n = 0;
   for(int q = i - HIST + 1; q <= i; q++)
     {
      int k = ArraySize(sps); ArrayResize(sps, k + 1); sps[k] = r[q].spread * pt;
      long kk = (long)MathFloor((double)((long)r[q].time - off) / JANELA_R15_S);
      if(kk != chave)
        {
         if(chave >= 0 && n >= MIN_VELAS_JAN) { int a = ArraySize(amp); ArrayResize(amp, a + 1); amp[a] = hh - ll; }
         chave = kk; hh = r[q].high; ll = r[q].low; n = 0;
        }
      if(r[q].high > hh) hh = r[q].high;
      if(r[q].low < ll) ll = r[q].low;
      n++;
     }
   if(chave >= 0 && n >= MIN_VELAS_JAN) { int a = ArraySize(amp); ArrayResize(amp, a + 1); amp[a] = hh - ll; }
   if(ArraySize(amp) < MIN_JANELAS) return false;
   r15 = Mediana(amp);
   spMed = Mediana(sps);
   T = NormalizeDouble(MathMax(FRAC_R15 * r15, MULT_SPREAD * spMed), dig);
   return T > 0.0;
  }

// lote pelo risco de US$ 1 (multiplos de 0,01 no minimo, nunca para cima); false se o minimo ja passa de US$ 7,50
bool LotePorRisco(const string sym, const double S, double &lote, double &risco)
  {
   double contrato = SymbolInfoDouble(sym, SYMBOL_TRADE_CONTRACT_SIZE);
   double vmin = SymbolInfoDouble(sym, SYMBOL_VOLUME_MIN);
   double passo = MathMax(SymbolInfoDouble(sym, SYMBOL_VOLUME_STEP), 0.01);
   if(contrato <= 0 || vmin <= 0 || S <= 0) return false;
   double bruto = MathFloor(RISCO_USD / (S * contrato) / passo + 1e-9) * passo;
   lote = MathRound(bruto * 100.0) / 100.0;
   if(lote < vmin) lote = vmin;
   risco = lote * contrato * S;
   if(risco > RISCO_MAX_USD + 1e-9) return false;
   risco = MathRound(risco * 100.0) / 100.0;
   return true;
  }

//--- decisao no 1o tick de cada vela nova ---------------------------
void Decidir(const datetime abertura0)
  {
   string sym = Simbolo;
   int    dig = (int)SymbolInfoInteger(sym, SYMBOL_DIGITS);
   double pt  = MathPow(10.0, -dig);                 // = spreadPreco de lab/materias.js (sp / 10^dig)
   long   off = OffsetServidor();
   MqlRates r[];
   ArraySetAsSeries(r, false);
   int n = CopyRates(sym, PERIOD_M1, 1, HIST + 1, r); // velas FECHADAS; r[n-1] = a que acabou de fechar
   if(n < HIST + 1) { Print("XM_Ouro: poucas velas M1 (", n, ")"); return; }
   int i = n - 1;
   long msUtc = (long)r[i].time - off;
   // so as velas que FECHAM em :00/:30 (abrem em :29/:59 UTC) sao avaliadas
   if(((msUtc / 60) % 30) != 29) return;
   string vela = IsoUtc(msUtc + 60);                 // instante da decisao = abertura da vela seguinte
   if((long)(abertura0 - r[i].time) != 60) { Gravar(vela + ",LACUNA,,,,,,,,,,,,,,vela seguinte nao contigua"); return; }
   int hBrt = (int)(((msUtc / 3600) % 24 + 21) % 24);
   if(hBrt == 17 || hBrt == 18) { Gravar(vela + ",ROLLOVER,,,,,,,,,,,,,,"); return; }
   double er = 0;
   int lado = SinalEm(r, i, pt, er);
   if(lado == 0) { Gravar(vela + ",SEM_SINAL,,,,,," + DoubleToString(er, 3) + ",,,,,,,,"); return; }
   double hist[]; ArrayResize(hist, HIST);
   for(int q = i - HIST; q < i; q++) hist[q - (i - HIST)] = r[q].spread * pt;
   double spVela = r[i].spread * pt;
   if(spVela > SPREAD_MAX_X * Mediana(hist)) { Gravar(vela + ",SPREAD_ALTO,,,,,," + DoubleToString(er, 3) + ",,," + DoubleToString(spVela, dig) + ",,,,,"); return; }
   bool compra = lado > 0;
   string dir = compra ? "BUY" : "SELL";
   double T = 0, r15 = 0, spMed = 0;
   if(!Dimensionar(r, i, pt, dig, off, T, r15, spMed)) { Gravar(vela + ",SEM_DIMENSAO," + dir + ",,,,," + DoubleToString(er, 3) + ",,,,,,,,"); return; }
   double S = T, lote = 0, risco = 0;
   string base = dir + "," + DoubleToString(T, dig) + "," + DoubleToString(S, dig);
   string ind  = DoubleToString(er, 3) + "," + DoubleToString(r15, dig) + "," + DoubleToString(spMed, dig) + "," + DoubleToString(spVela, dig);
   if(!LotePorRisco(sym, S, lote, risco)) { Gravar(vela + ",RISCO_ACIMA," + base + ",,," + ind + ",,,,,"); return; }
   double precoRef = compra ? r[i].close + spVela : r[i].close;   // = precoEntrada do scanner (motor.js)
   double ab0 = iOpen(sym, PERIOD_M1, 0);
   string linha = vela + ",%RES%," + base + "," + DoubleToString(lote, 2) + "," + DoubleToString(risco, 2) + "," + ind + "," +
                  DoubleToString(precoRef, dig) + "," + DoubleToString(ab0, dig);
   long atraso = (long)TimeTradeServer() - (long)abertura0;
   if(atraso > MaxAtrasoSeg) { StringReplace(linha, "%RES%", "ATRASADO"); Gravar(linha + ",," + IntegerToString(atraso) + ","); return; }
   if(TemPosicaoDesteEA(sym)) { StringReplace(linha, "%RES%", "OCUPADO"); Gravar(linha + ",," + IntegerToString(atraso) + ","); return; }
   if(lote > LoteMax) lote = LoteMax;

   MqlTick tick;
   if(!SymbolInfoTick(sym, tick)) { StringReplace(linha, "%RES%", "SEM_PRECO"); Gravar(linha + ",," + IntegerToString(atraso) + ","); return; }
   double preco = compra ? tick.ask : tick.bid;
   double tp = NormalizeDouble(compra ? preco + T : preco - T, dig);
   double sl = NormalizeDouble(compra ? preco - S : preco + S, dig);
   double minimo = (double)SymbolInfoInteger(sym, SYMBOL_TRADE_STOPS_LEVEL) * SymbolInfoDouble(sym, SYMBOL_POINT);
   if(MathAbs(preco - tp) < minimo || MathAbs(preco - sl) < minimo) { StringReplace(linha, "%RES%", "STOP_PERTO"); Gravar(linha + ",," + IntegerToString(atraso) + ","); return; }

   if(SoLog)
     {
      StringReplace(linha, "%RES%", "ENSAIO");
      Gravar(linha + "," + DoubleToString(preco, dig) + "," + IntegerToString(atraso) + ",nao enviou ordem");
      Print("XM_Ouro [ENSAIO]: FARIA ", dir, " ", sym, " lote ", DoubleToString(lote, 2), " preco ", DoubleToString(preco, dig), " TP ", DoubleToString(tp, dig), " SL ", DoubleToString(sl, dig));
      return;
     }
   trade.SetExpertMagicNumber(NumeroMagico);
   trade.SetDeviationInPoints(DesvioPontos);
   trade.SetTypeFillingBySymbol(sym);
   bool ok = trade.PositionOpen(sym, compra ? ORDER_TYPE_BUY : ORDER_TYPE_SELL, lote, preco, sl, tp, "XMOURO " + vela);
   uint rc = trade.ResultRetcode();
   long atrasoFim = (long)TimeTradeServer() - (long)abertura0;
   if(ok && (rc == TRADE_RETCODE_DONE || rc == TRADE_RETCODE_PLACED))
     {
      double exec = trade.ResultPrice() > 0 ? trade.ResultPrice() : preco;
      StringReplace(linha, "%RES%", "ENTROU");
      Gravar(linha + "," + DoubleToString(exec, dig) + "," + IntegerToString(atrasoFim) + ",");
      Print("XM_Ouro: ENTROU ", dir, " ", sym, " lote ", DoubleToString(lote, 2), " preco ", DoubleToString(exec, dig), " TP ", DoubleToString(tp, dig), " SL ", DoubleToString(sl, dig), " | atraso ", atrasoFim, " s");
     }
   else
     {
      StringReplace(linha, "%RES%", "FALHOU");
      Gravar(linha + ",," + IntegerToString(atrasoFim) + ",retcode " + IntegerToString((int)rc));
      Print("XM_Ouro: FALHOU retcode ", rc, " ", trade.ResultRetcodeDescription());
     }
  }

//--- ciclo de vida -------------------------------------------------
int OnInit()
  {
   if(AccountInfoInteger(ACCOUNT_TRADE_MODE) != ACCOUNT_TRADE_MODE_DEMO)
     {
      Print("XM_Ouro: so funciona em conta DEMO; encerrando.");
      return INIT_FAILED;
     }
   if(LoteMax < 0.01 || LoteMax > 0.05)
     {
      Print("XM_Ouro: LoteMax fora do limite de seguranca (0,01 a 0,05); encerrando.");
      return INIT_PARAMETERS_INCORRECT;
     }
   if(NumeroMagico == 20261104)
     {
      Print("XM_Ouro: NumeroMagico nao pode ser o do XM_Executor; encerrando.");
      return INIT_PARAMETERS_INCORRECT;
     }
   if(!SymbolSelect(Simbolo, true))
     {
      Print("XM_Ouro: simbolo nao encontrado: ", Simbolo);
      return INIT_PARAMETERS_INCORRECT;
     }
   EventSetTimer(1);
   g_ultBarra = iTime(Simbolo, PERIOD_M1, 0);   // nao decide sobre a vela em curso: so a partir da PROXIMA virada
   Print("XM_Ouro v1.00 iniciado em modo ", (SoLog ? "ENSAIO (nao envia ordens)" : "REAL NA DEMO (envia ordens)"), ", simbolo ", Simbolo,
         ", lote maximo ", DoubleToString(LoteMax, 2), ". Decisoes em MQL5\\Files\\", ARQUIVO, ".");
   return INIT_SUCCEEDED;
  }

void OnDeinit(const int reason)
  {
   EventKillTimer();
  }

// confere a virada da vela a cada tick do grafico e a cada 1 s (funciona mesmo anexado a outro grafico)
void OnTimer() { Verificar(); }
void OnTick()  { Verificar(); }

void Verificar()
  {
   datetime t0 = iTime(Simbolo, PERIOD_M1, 0);
   if(t0 == 0 || t0 == g_ultBarra) return;
   g_ultBarra = t0;
   if(!TerminalInfoInteger(TERMINAL_TRADE_ALLOWED) && !SoLog) { Print("XM_Ouro: negociacao algoritmica desligada no terminal (botao Algotrading)"); return; }
   Decidir(t0);
  }
//+------------------------------------------------------------------+
