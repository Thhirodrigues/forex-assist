// ===================================================
// FOREX ASSIST - LABORATORIO - FAMILIA DE SINAL "NIVEIS" (pre-registro 6.84). SOMENTE LEITURA, so Lab; nunca sinal oficial.
//
// Origem: video recebido em 09/12/2026 (estrategia "1D + 15M": maxima, minima e 50% do candle do DIA ANTERIOR como gatilho).
// Leitura do video (so legendas e imagens, sem audio; as lacunas foram fechadas com as regras FIXAS abaixo, escritas antes de qualquer resultado):
//  - 3 niveis do dia anterior: maxima (PDH), minima (PDL) e 50% (MID).
//  - preco ACIMA dos 50%: procurar VENDA depois de uma varredura de liquidez da maxima; alvo 1 = 50%, alvo 2 = minima; stop acima da mecha.
//  - preco ABAIXO dos 50%: o contrario (COMPRA apos varrer a minima; alvo 1 = 50%, alvo 2 = maxima).
//  - preco EM VOLTA dos 50%: nao opera.
// Regras (tudo CAUSAL, em horario do SERVIDOR da XM; velas M5 da XM agregadas em M15 de 3 velas completas):
//  1. dia anterior = dia de servidor anterior com >= 200 velas M5 e a no maximo 4 dias de distancia; R = PDH - PDL; MID = (PDH + PDL) / 2.
//  2. vies do dia pela ABERTURA da primeira vela M5 do dia (so vale se ela abre ate 00:15): abertura > MID + 10% de R -> so VENDA;
//     abertura < MID - 10% de R -> so COMPRA; no meio -> o dia nao opera. (A arm descritiva "sem vies" ignora esta regra.)
//  3. varredura (venda): a PRIMEIRA vela M15 do dia cuja maxima passa de PDH. Se ela fecha ACIMA de PDH e rompimento (nao ha setup de venda no dia);
//     se fecha abaixo e abriu entre 01:00 e 19:59 de servidor, e a vela de varredura. (compra: espelho com PDL e a minima.)
//  4. confirmacao: a primeira das 4 velas M15 seguintes que FECHA abaixo da minima da vela de varredura (compra: acima da maxima).
//  5. entrada na abertura da vela M5 seguinte ao fechamento da vela de confirmacao (compra no ask = bid + spread; venda no bid), ate 21:29 de servidor.
//  6. stop = a maior maxima (venda) / menor minima (compra) das velas M15 de varredura ate a confirmacao. Alvo (primario) = MID.
//     Alvo descritivo 2 = o extremo oposto do dia anterior. Descarta o sinal se a distancia ate o alvo ou ate o stop < 3 x spread da vela de entrada.
//  7. um sinal por par, por dia e por lado. Saida: alvo ou stop (compra: sai no bid; venda: sai no ask); vela que toca os dois = STOP.
//     Se nao tocar nenhum, fecha no ultimo preco do dia de servidor (venda no ask) = "TEMPO" (nunca atravessa o rollover; sem swap).
//  8. resultado em R: +distancia_alvo/distancia_stop (WIN), -1 (LOSS), ou o realizado (TEMPO).
//  9. ALEATORIO: a esperanca exata da direcao oposta com as MESMAS distancias de alvo e stop, a partir do preco pago na mesma vela de entrada.
// ===================================================
const { pipDe } = require("../scripts/xm/rejulgar");
const { spreadPreco } = require("./fibo");

const DIA = 86400, M15S = 900;
const PARAMS = { MIN_BARRAS_DIA: 200, MAX_GAP_DIAS: 4, VIES_FRACAO: 0.10, ABRE_ATE_S: 15 * 60, VARRE_DE_S: 1 * 3600, VARRE_ATE_S: 20 * 3600, CONFIRMA_VELAS: 4, ENTRA_ATE_S: 21 * 3600 + 29 * 60, RISCO_MIN_SPREADS: 3 };
// OURO (emenda 1 de 6.84, 09/12/2026, escrita antes de qualquer dado de M5 do ouro): a regra e IDENTICA; so mudam os dois horarios que dependem de quando o dia
// de servidor comeca. Medido nas velas M1 do GOLD (05/10 a 24/11, so estrutura, sem resultado): o dia comeca as 01:00 (pausa de 1 h; 00:00 na semana de 26 a 30/10)
// e a ultima vela e 23:58. Com ABRE_ATE_S de 00:15 o ouro seria descartado quase todo dia, por isso: abre ate 01:15 e varredura a partir de 02:00 (1 h depois da abertura).
const PARAMS_OURO = { ...PARAMS, ABRE_ATE_S: 75 * 60, VARRE_DE_S: 2 * 3600 };
// nivel dos ICs: 98,75% = 97,5% corrigido por Bonferroni para 2 bracos (pares e ouro, julgados SEPARADOS, nunca juntos; emenda 1 de 6.84)
const NIVEL_IC = 0.9875;

const diaDe = (ts) => Math.floor(ts / DIA);
const rotulo = (ts) => new Date(ts * 1000).toISOString().slice(0, 10);

// velas M15 do dia (so grupos de 3 velas M5 completas, consecutivas): { t0, o, h, l, c, ini, fim }
function m15Do(bars, ini, fim) {
    const out = [];
    for (let k = ini; k + 2 <= fim; k++) {
        const a = bars[k];
        if (a.ts % M15S !== 0) continue;
        if (bars[k + 1].ts !== a.ts + 300 || bars[k + 2].ts !== a.ts + 600) continue;
        const g = [a, bars[k + 1], bars[k + 2]];
        out.push({ t0: a.ts, o: a.o, h: Math.max(...g.map(x => x.h)), l: Math.min(...g.map(x => x.l)), c: g[2].c, ini: k, fim: k + 2 });
    }
    return out;
}

// agrupa por dia de servidor: [{ d, ini, fim, n }] em ordem
function dias(bars) {
    const out = [];
    for (let i = 0; i < bars.length; i++) {
        const d = diaDe(bars[i].ts), u = out[out.length - 1];
        if (u && u.d === d) { u.fim = i; u.n++; } else out.push({ d, ini: i, fim: i, n: 1 });
    }
    return out;
}

// setups CAUSAIS. opcoes.vies = false liga a arm descritiva "sem vies" (os dois lados em qualquer dia)
function gerarSetups(bars, { vies = true, params = PARAMS } = {}) {
    const P = params;
    const ds = dias(bars), setups = [];
    for (let di = 1; di < ds.length; di++) {
        const hoje = ds[di], ant = ds[di - 1];
        if (ant.n < P.MIN_BARRAS_DIA || hoje.d - ant.d > P.MAX_GAP_DIAS) continue;
        let pdh = -Infinity, pdl = Infinity;
        for (let i = ant.ini; i <= ant.fim; i++) { pdh = Math.max(pdh, bars[i].h); pdl = Math.min(pdl, bars[i].l); }
        const R = pdh - pdl, mid = (pdh + pdl) / 2;
        if (!(R > 0)) continue;
        const abre = bars[hoje.ini];
        let lados;
        if (vies) {
            if (abre.ts % DIA > P.ABRE_ATE_S) continue;
            if (abre.o > mid + P.VIES_FRACAO * R) lados = ["V"];
            else if (abre.o < mid - P.VIES_FRACAO * R) lados = ["C"];
            else continue;
        } else lados = ["V", "C"];
        const velas = m15Do(bars, hoje.ini, hoje.fim);
        for (const lado of lados) {
            const venda = lado === "V", nivel = venda ? pdh : pdl;
            const i = velas.findIndex(v => venda ? v.h > nivel : v.l < nivel);              // primeiro toque do dia
            if (i < 0) continue;
            const vi = velas[i], tod = vi.t0 % DIA;
            if (venda ? vi.c >= nivel : vi.c <= nivel) continue;                            // fechou alem do nivel = rompimento
            if (tod < P.VARRE_DE_S || tod >= P.VARRE_ATE_S) continue;
            let j = -1;
            for (let k = i + 1; k <= Math.min(i + P.CONFIRMA_VELAS, velas.length - 1); k++) {
                if (venda ? velas[k].c < vi.l : velas[k].c > vi.h) { j = k; break; }
            }
            if (j < 0) continue;
            let stop = venda ? -Infinity : Infinity;
            for (let k = i; k <= j; k++) stop = venda ? Math.max(stop, velas[k].h) : Math.min(stop, velas[k].l);
            const entrada = velas[j].fim + 1;                                               // primeira M5 depois do fechamento da confirmacao
            if (entrada > hoje.fim || bars[entrada].ts % DIA > P.ENTRA_ATE_S) continue;
            setups.push({ dia: rotulo(hoje.ts0 || bars[hoje.ini].ts), diaIdx: hoje.d, lado, entrada, fimDia: hoje.fim, stop, mid, extremo: venda ? pdl : pdh });
        }
    }
    return setups;
}

// julga a partir da abertura da vela j, com as DISTANCIAS (preco) de alvo e stop a partir do preco PAGO; resultado em R
function julgarR(bars, j, fimDia, compra, dTp, dSl) {
    const sp0 = spreadPreco(bars[j]);
    const entrada = compra ? bars[j].o + sp0 : bars[j].o;
    const tp = compra ? entrada + dTp : entrada - dTp, sl = compra ? entrada - dSl : entrada + dSl;
    for (let q = j; q <= fimDia; q++) {
        const x = bars[q], sp = spreadPreco(x);
        const bateTp = compra ? x.h >= tp : x.l + sp <= tp, bateSl = compra ? x.l <= sl : x.h + sp >= sl;
        if (bateSl) return { estado: "LOSS", r: -1 };
        if (bateTp) return { estado: "WIN", r: dTp / dSl };
    }
    const u = bars[fimDia], saida = compra ? u.c : u.c + spreadPreco(u);
    return { estado: "TEMPO", r: (compra ? saida - entrada : entrada - saida) / dSl };
}

// setup -> operacao { real, oposta } ou null. alvo: "MID" (primario) ou "EXT" (descritivo)
function operacao(bars, s, alvo = "MID") {
    const j = s.entrada, compra = s.lado === "C", sp0 = spreadPreco(bars[j]);
    const pago = compra ? bars[j].o + sp0 : bars[j].o, nivelAlvo = alvo === "MID" ? s.mid : s.extremo;
    const dTp = compra ? nivelAlvo - pago : pago - nivelAlvo, dSl = compra ? pago - s.stop : s.stop - pago;
    const minimo = PARAMS.RISCO_MIN_SPREADS * sp0;
    if (!(dTp >= minimo) || !(dSl >= minimo)) return null;
    return { j, ts: bars[j].ts, dia: s.dia, lado: s.lado, dTp, dSl, pip: pipDe(bars[j].dig), real: julgarR(bars, j, s.fimDia, compra, dTp, dSl), oposta: julgarR(bars, j, s.fimDia, !compra, dTp, dSl) };
}

// ---------------- VEREDITO (criterios do pre-registro 6.84, fixos antes de rodar) ----------------
// base: todas as operacoes do periodo (10 pares M5 da XM), arm primaria = com vies + alvo MID, resultado REAL em R (liquido de spread, bid/ask).
// C1 amostra : >= 100 operacoes em >= 20 dias distintos. Se falhar = INCONCLUSIVA (NAO encerra; ver 6.84).
// C2 liquido : IC 98,75% (bootstrap em dias, 10.000, semente fixa) da media de R com limite inferior > 0
// C3 contra o acaso: IC 98,75% de (R real - R ALEATORIO) com limite inferior > 0
// C4 estabilidade: media de R positiva nas DUAS metades cronologicas (data mediana das operacoes)
// APROVADA so com C1..C4; C1 ok e qualquer outro falhando = REPROVADA e a familia e encerrada (sem variantes).
function julgarNiveis(ops, icDias, nivel = NIVEL_IC) {
    const n = ops.length, diasN = new Set(ops.map(o => o.dia)).size;
    const c1 = n >= 100 && diasN >= 20;
    if (!c1) return { n, dias: diasN, c1, veredito: "INCONCLUSIVA (amostra insuficiente)" };
    const liquido = icDias(ops, o => o.real.r, { nivel });
    const difAle = icDias(ops, o => o.real.r - (o.real.r + o.oposta.r) / 2, { nivel });
    const ts = ops.map(o => o.ts).sort((a, b) => a - b), meio = ts[Math.floor(ts.length / 2)];
    const media = (a) => a.length ? a.reduce((x, y) => x + y.real.r, 0) / a.length : null;
    const m1 = media(ops.filter(o => o.ts < meio)), m2 = media(ops.filter(o => o.ts >= meio));
    const c2 = liquido.ic[0] !== null && liquido.ic[0] > 0, c3 = difAle.ic[0] !== null && difAle.ic[0] > 0, c4 = m1 !== null && m2 !== null && m1 > 0 && m2 > 0;
    const r2 = (x) => x === null ? null : Math.round(x * 100) / 100;
    return { n, dias: diasN, liquido, difAle, metade1: r2(m1), metade2: r2(m2), c1, c2, c3, c4, veredito: c2 && c3 && c4 ? "APROVADA" : "REPROVADA" };
}

module.exports = { PARAMS, PARAMS_OURO, NIVEL_IC, m15Do, dias, gerarSetups, julgarR, operacao, julgarNiveis };

if (require.main === module) {
    const fs = require("fs");
    const { lerCsv } = require("../scripts/xm/rejulgar");
    const { icDias } = require("./fase0-m1");
    const ouro = process.argv.includes("--ouro"), params = ouro ? PARAMS_OURO : PARAMS, braco = ouro ? "OURO" : "PARES";
    const arqs = process.argv.slice(2).filter(x => !x.startsWith("--") && fs.existsSync(x));
    if (!arqs.length) { console.log("nenhum arquivo M5"); process.exit(0); }
    const zlib = require("zlib"), ler = (x) => x.endsWith(".gz") ? zlib.gunzipSync(fs.readFileSync(x)).toString("utf8") : fs.readFileSync(x, "utf8");
    const sc = (o) => JSON.stringify(o).replace(/{/g, "(").replace(/}/g, ")");     // o GitHub mascara chaves nos logs
    const PARES10 = ["EURUSD", "GBPUSD", "USDJPY", "AUDUSD", "USDCAD", "USDCHF", "NZDUSD", "EURGBP", "EURJPY", "GBPJPY"];
    const bruto = lerCsv(arqs.map(ler).join("\n")).barras, barras = {};
    for (const [sym, arr] of Object.entries(bruto)) {                                   // cada braco so enxerga os seus simbolos; velas repetidas (arquivos que se sobrepoem) entram uma vez
        if (ouro ? sym !== "GOLD" : !PARES10.includes(sym)) continue;
        barras[sym] = arr.filter((x, i) => i === 0 || x.ts !== arr[i - 1].ts);
    }
    const montar = (opts, alvo) => {
        const todas = [];
        for (const [sym, arr] of Object.entries(barras)) for (const s of gerarSetups(arr, { ...opts, params })) { const o = operacao(arr, s, alvo); if (o) todas.push({ ...o, par: sym }); }
        return todas;
    };
    const prim = montar({ vies: true }, "MID");
    const v = julgarNiveis(prim, icDias);
    // CEGUEIRA: enquanto a amostra for insuficiente nao se imprime NENHUMA estatistica de resultado (so contagem), para nao espiar antes do veredito
    console.log(`NIVEIS braco = ${braco}`);
    console.log(`NIVEIS contagem = ${sc({ pares: Object.keys(barras).length, setups: prim.length, dias: v.dias })}`);
    console.log(`NIVEIS veredito = ${sc(v)}`);
    if (!v.c1) process.exit(0);
    const r2 = (x) => Math.round(x * 100) / 100, med = (a) => a.length ? r2(a.reduce((s, x) => s + x, 0) / a.length) : null;
    const resumo = (ops) => ({ n: ops.length, acertoPct: r2(100 * ops.filter(o => o.real.estado === "WIN").length / (ops.length || 1)), tempo: ops.filter(o => o.real.estado === "TEMPO").length, mediaR: med(ops.map(o => o.real.r)), aleatorioR: med(ops.map(o => (o.real.r + o.oposta.r) / 2)), alvoMedioPips: med(ops.map(o => o.dTp / o.pip)), stopMedioPips: med(ops.map(o => o.dSl / o.pip)) });
    console.log(`NIVEIS primaria = ${sc(resumo(prim))}`);
    console.log(`NIVEIS descritivo_alvo_extremo = ${sc(resumo(montar({ vies: true }, "EXT")))}`);
    console.log(`NIVEIS descritivo_sem_vies = ${sc(resumo(montar({ vies: false }, "MID")))}`);
    const porPar = {}; for (const o of prim) { const g = porPar[o.par] = porPar[o.par] || []; g.push(o.real.r); }
    console.log(`NIVEIS por_par = ${sc(Object.fromEntries(Object.entries(porPar).map(([k, a]) => [k, { n: a.length, mediaR: med(a) }])))}`);
}
