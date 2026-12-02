// Garantias do XM_Ouro.mq5 (pré-registro 6.81). Não dá para compilar MQL5 aqui: (1) garantias estáticas de segurança; (2) as constantes da regra
// batem com lab/materias.js; (3) o ALGORITMO do EA, transcrito linha a linha em JS (mesma ordem, mesmos índices, janela de 1.441 velas), decide
// igual ao avaliador offline sobre as velas M1 reais do GOLD arquivadas (paridade de código, não de resultado: nenhum lucro é olhado aqui).
const assert = require("assert");
const fs = require("fs");
const mat = require("../lab/materias");
const src = fs.readFileSync(__dirname + "/XM_Ouro.mq5", "utf8");
const codigo = src.replace(/(^|\s)\/\/.*$/gm, "$1");
const semTextos = codigo.replace(/"(?:[^"\\]|\\.)*"/g, '""');

// ---- segurança ----
assert.ok(/ACCOUNT_TRADE_MODE\)\s*!=\s*ACCOUNT_TRADE_MODE_DEMO/.test(codigo) && codigo.includes("INIT_FAILED"), "só demo");
assert.ok(/input bool\s+SoLog\s*=\s*true;/.test(codigo), "começa em ensaio");
assert.ok(/input double LoteMax\s*=\s*0\.02;/.test(codigo) && /LoteMax\s*<\s*0\.01\s*\|\|\s*LoteMax\s*>\s*0\.05/.test(codigo), "teto de lote");
assert.ok(/input long\s+NumeroMagico\s*=\s*20261201;/.test(codigo) && /NumeroMagico == 20261104/.test(codigo), "mágico próprio, diferente do executor");
assert.ok(!/WebRequest|https?:\/\//.test(codigo) && !/Token/i.test(codigo), "sem internet e sem token");
for (const id of ["ACCOUNT_LOGIN", "ACCOUNT_NAME", "ACCOUNT_SERVER", "ACCOUNT_COMPANY"]) assert.ok(!codigo.includes(id), `não usar ${id}`);
const usos = semTextos.match(/trade\.\w+\(/g) || [];
for (const u of usos) assert.ok(["trade.SetExpertMagicNumber(", "trade.SetDeviationInPoints(", "trade.SetTypeFillingBySymbol(", "trade.PositionOpen(", "trade.ResultRetcode(", "trade.ResultRetcodeDescription(", "trade.ResultPrice("].includes(u), `CTrade não permitido: ${u}`);
for (const p of ["PositionClose", "PositionModify", "OrderDelete", "OrderSend", "trade.Buy", "trade.Sell", "OrderModify"]) assert.ok(!semTextos.includes(p), `não pode usar ${p}`);
assert.strictEqual((semTextos.match(/trade\.PositionOpen\(/g) || []).length, 1, "um único envio de ordem");
const iEnsaio = codigo.indexOf("if(SoLog)"), iOrdem = codigo.indexOf("trade.PositionOpen");
assert.ok(iEnsaio > 0 && iOrdem > iEnsaio && codigo.slice(iEnsaio, iOrdem).includes("return;"), "ensaio retorna antes da ordem");
for (const g of ["TemPosicaoDesteEA(sym)", "atraso > MaxAtrasoSeg", "if(lote > LoteMax) lote = LoteMax;"]) { const k = codigo.indexOf(g); assert.ok(k > 0 && k < iEnsaio, `guarda antes do ensaio: ${g}`); }
assert.ok(/POSITION_MAGIC\) == NumeroMagico/.test(codigo), "uma posição por vez, só as deste EA");
for (const [a, b] of [["{", "}"], ["(", ")"], ["[", "]"]]) { const l = semTextos.replace(/'(?:[^'\\]|\\.)*'/g, "''"); assert.strictEqual(l.split(a).length, l.split(b).length, `${a}${b} desbalanceado`); }

// ---- constantes iguais às de lab/materias.js ----
const def = (n) => Number((new RegExp(`#define ${n}\\s+([\\d.]+)`).exec(codigo) || [])[1]);
const P = mat.PARAMS, A = mat.ADAPT;
assert.deepStrictEqual([def("JANELA"), def("ER_MIN"), def("NET_MIN_SP"), def("SPREAD_MAX_X"), def("HIST")], [P.JANELA, P.ER_MIN, P.NET_MIN_SPREADS, P.SPREAD_MAX_X_MEDIANA, P.HIST_SPREAD]);
assert.deepStrictEqual([def("FRAC_R15"), def("MULT_SPREAD"), def("RISCO_USD"), def("RISCO_MAX_USD"), def("JANELA_R15_S") * 1000, def("MIN_VELAS_JAN"), def("MIN_JANELAS")], [A.FRAC_R15, A.MULT_SPREAD, A.RISCO_USD, A.RISCO_MAX_USD, A.JANELA_R15_MS, A.MIN_VELAS_JANELA, 20]);
assert.ok(/\(\(msUtc \/ 60\) % 30\) != 29/.test(codigo) && /hBrt == 17 \|\| hBrt == 18/.test(codigo) && P.ROLLOVER_BRT.join() === "17,18", "horário de decisão e rollover iguais");
assert.ok(codigo.includes("CopyRates(sym, PERIOD_M1, 1, HIST + 1, r)"), "janela de 1.441 velas fechadas");

// ---- transcrição JS do algoritmo do EA (Decidir/SinalEm/Dimensionar), sobre a janela r = 1.441 velas terminando na vela fechada ----
const medianaEA = (a) => { const s = [...a].sort((x, y) => x - y), n = s.length, m = Math.floor(n / 2); return n % 2 === 1 ? s[m] : (s[m - 1] + s[m]) / 2; };
function decidirEA(r, offSeg, dig) {
    const pt = Math.pow(10, -dig), i = r.length - 1, ts = (b) => b.ms / 1000 + offSeg;   // r[].time = hora do servidor
    const msUtc = ts(r[i]) - offSeg;
    if (Math.floor(msUtc / 60) % 30 !== 29) return null;
    const hBrt = (Math.floor(msUtc / 3600) % 24 + 21) % 24; if (hBrt === 17 || hBrt === 18) return { res: "ROLLOVER" };
    if (i < 60 || ts(r[i]) - ts(r[i - 60]) !== 3600) return { res: "SEM_SINAL" };
    const net = r[i].c - r[i - 60].c; let cam = 0; for (let q = i - 59; q <= i; q++) cam += Math.abs(r[q].c - r[q - 1].c);
    if (!(cam > 0)) return { res: "SEM_SINAL" };
    const er = Math.abs(net) / cam; if (er < 0.30 || Math.abs(net) < 4 * r[i].sp * pt) return { res: "SEM_SINAL" };
    const hist = []; for (let q = i - 1440; q < i; q++) hist.push(r[q].sp * pt);
    if (r[i].sp * pt > 1.5 * medianaEA(hist)) return { res: "SPREAD_ALTO" };
    const dir = net > 0 ? "BUY" : "SELL";
    const sps = [], amp = []; let chave = -1, hh = 0, ll = 0, n = 0;
    for (let q = i - 1439; q <= i; q++) {
        sps.push(r[q].sp * pt);
        const kk = Math.floor((ts(r[q]) - offSeg) / 900);
        if (kk !== chave) { if (chave >= 0 && n >= 10) amp.push(hh - ll); chave = kk; hh = r[q].h; ll = r[q].l; n = 0; }
        if (r[q].h > hh) hh = r[q].h; if (r[q].l < ll) ll = r[q].l; n++;
    }
    if (chave >= 0 && n >= 10) amp.push(hh - ll);
    if (amp.length < 20) return { res: "SEM_DIMENSAO", dir };
    const T = Number(Math.max(0.5 * medianaEA(amp), 8 * medianaEA(sps)).toFixed(dig));
    return { res: "SINAL", dir, T };
}

// ---- paridade sobre as velas reais arquivadas do GOLD ----
const arq = __dirname + "/../DOCUMENTACAO/arquivo-xm/xm_barras_M1_GOLD.csv";
if (fs.existsSync(arq)) {
    const { lerCsv, paraUtc } = require("../scripts/xm/rejulgar");
    const bruto = lerCsv(fs.readFileSync(arq, "utf8")).barras.GOLD;
    const b = paraUtc({ barras: { GOLD: bruto } }, "regra").GOLD;
    let comparadas = 0, sinais = 0;
    for (let i = mat.PARAMS.HIST_SPREAD; i < b.length; i++) {
        const offSeg = bruto[i].ts - b[i].ms / 1000;                                   // offset vigente nessa vela (o EA usa o do momento)
        const ea = decidirEA(b.slice(i - 1440, i + 1), offSeg, b[i].dig);
        const c = mat.candidatoEm(b, i);
        if (!ea) { assert.strictEqual(c, null); continue; }
        comparadas++;
        if (!c) { assert.notStrictEqual(ea.res, "SINAL", `EA sinaliza e o offline não em ${new Date(b[i].ms).toISOString()}`); if (ea.res === "SEM_DIMENSAO") assert.fail("EA com candidato que o offline não tem"); continue; }
        assert.ok(ea.res === "SINAL" || ea.res === "SEM_DIMENSAO", `offline tem candidato e o EA não (${ea.res}) em ${new Date(b[i].ms).toISOString()}`);
        assert.strictEqual(ea.dir, c.compra ? "BUY" : "SELL");
        const d = mat.dimensionar(b, i);
        if (ea.res === "SEM_DIMENSAO") { assert.strictEqual(d, null); continue; }
        assert.ok(d && Math.abs(d.T - ea.T) <= Math.pow(10, -b[i].dig) + 1e-9, `T diferente em ${new Date(b[i].ms).toISOString()}: EA ${ea.T} x offline ${d && d.T}`);
        sinais++;
    }
    assert.ok(comparadas > 1000 && sinais > 20, `amostra pequena (${comparadas} decisões, ${sinais} sinais)`);
    console.log(`XM_Ouro: algoritmo transcrito igual ao offline em ${comparadas} decisões de :29/:59 (${sinais} sinais) das velas arquivadas`);
} else console.log("XM_Ouro: sem arquivo de velas do GOLD; paridade pulada");

// ---- conferência E1-E3 (scripts/xm/ouro-paridade.js) com decisões sintéticas tiradas do próprio offline ----
{
    const { conferir, lerDecisoes } = require("../scripts/xm/ouro-paridade");
    const cab = "vela_decisao_utc,resultado,direcao,T,S,lote,risco_usd,er,r15,spread_med,spread_vela,preco_ref,abertura_seguinte,preco_exec,atraso_s,detalhe";
    const bars = []; const t0 = Date.UTC(2026, 11, 1, 0, 0);
    for (let k = 0; k < 3000; k++) { const p = 3600 + 0.05 * k + 2 * Math.sin(k / 7); bars.push({ ms: t0 + k * 60000, o: p, h: p + 0.6, l: p - 0.6, c: p + 0.02, sp: 30 + (k % 5), dig: 2 }); }
    const linhas = [cab]; let primeiro = null;
    for (let i = 1440; i < bars.length - 1; i++) {
        if (Math.floor(bars[i].ms / 60000) % 30 !== 29) continue;
        const ms = bars[i].ms + 60000, iso = new Date(ms).toISOString().replace(".000Z", "Z"), c = mat.candidatoEm(bars, i);
        if (!c) { linhas.push(`${iso},SEM_SINAL,,,,,,,,,,,,,,`); continue; }
        const d = mat.dimensionar(bars, i); if (primeiro === null) primeiro = iso;
        linhas.push(`${iso},ENTROU,${c.compra ? "BUY" : "SELL"},${d.T},${d.T},0.01,${d.T},0.5,1,0.3,0.3,${bars[i].c},${bars[i + 1].o},${bars[i + 1].o + 0.1},2,`);
    }
    let r = conferir(lerDecisoes(linhas.join("\n")), bars);
    assert.ok(r.E1.total > 5 && r.E1.pct === 100 && r.E1.passou && r.E2.passou && r.E2.atrasoMedianoS === 2 && r.E3.passou, JSON.stringify(r));
    const errado = linhas.map(l => l.startsWith(primeiro) ? l.replace(/,(BUY|SELL),/, (m, x) => `,${x === "BUY" ? "SELL" : "BUY"},`) : l);
    r = conferir(lerDecisoes(errado.join("\n")), bars);
    assert.strictEqual(r.E1.diferencas.length, 1, "uma direção trocada é detectada");
    console.log("XM_Ouro: conferência E1-E3 OK");
}
console.log("TODOS OS TESTES DO XM_OURO PASSARAM");
