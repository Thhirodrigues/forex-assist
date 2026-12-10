const assert = require("assert");
const { casar, resumirPares, chave, pipDe, classificarSemXm, sobrepostos } = require("./revisao");
const T = Date.UTC(2026, 11, 8, 12, 0, 0);
const app = [
    { id: "a1", tipo: "FOREX", par: "EUR/USD", direcao: "BUY", tMs: T, status: "ENCERRADA", resultado: "WIN", usd: 5, lote: 0.1, precoEntrada: 1.1000 },
    { id: "a2", tipo: "FOREX", par: "EUR/USD", direcao: "SELL", tMs: T + 60000, status: "ENCERRADA", resultado: "LOSS", usd: -3, lote: 0.1, precoEntrada: 1.1000 },
    { id: "a3", tipo: "MATERIAS", par: "OILCash", direcao: "BUY", tMs: T + 120000, status: "ENCERRADA", resultado: "WIN", usd: 1, lote: 0.02, precoEntrada: 60 },
    { id: "a4", tipo: "FOREX", par: "GBP/JPY", direcao: "BUY", tMs: T, status: "ABERTA", resultado: null, usd: 0, lote: 0.1, precoEntrada: 190 }
];
const xm = [
    { pos: "1", simbolo: "EURUSD", direcao: "BUY", abertoUtc: T / 1000 + 90, lote: 0.01, precoEntrada: 1.1002, liquido: 0.4, motivo: "TP", origem: "EXPERT" },            // casa a1 (90 s depois; 2 pips pior)
    { pos: "2", simbolo: "OILCash", direcao: "BUY", abertoUtc: T / 1000 + 200, lote: 0.02, precoEntrada: 60.1, liquido: -0.5, motivo: "SL", origem: "EXPERT" },        // casa a3, mas o resultado discorda
    { pos: "3", simbolo: "USDCHF", direcao: "SELL", abertoUtc: T / 1000 + 300, lote: 0.01, precoEntrada: 0.9, liquido: 0.1, motivo: "TP", origem: "CLIENTE" },          // nenhum sinal: manual
    { pos: "4", simbolo: "EURUSD", direcao: "BUY", abertoUtc: T / 1000 + 3 * 3600, lote: 0.01, precoEntrada: 1.1, liquido: 0.2, motivo: "TP", origem: "EXPERT" }        // fora da janela de 40 min
];
const r = casar(app, xm);
assert.deepStrictEqual(r.pares.map(p => [p.s.id, p.op.pos]), [["a1", "1"], ["a3", "2"]]);
assert.deepStrictEqual(r.appSem.map(s => s.id).sort(), ["a2", "a4"], "sem operacao na XM: a2 (sem execucao) e a4 (aberto)");
assert.deepStrictEqual(r.xmSem.map(x => x.op.pos).sort(), ["3", "4"]);
const s = resumirPares(r.pares);
assert.strictEqual(s.n, 2); assert.strictEqual(s.fechadosNosDois, 2); assert.strictEqual(s.concordamResultado, 1); assert.strictEqual(s.discordam, 1);
assert.strictEqual(s.usdAppSoma, 6); assert.strictEqual(s.usdXmSoma, -0.1);
assert.ok(s.entradaXmPiorQueAppPipsMediana > 0, "compra mais cara na XM = pior (positivo)");
assert.strictEqual(s.razaoLoteXmSobreAppMediana, (0.1 + 1) / 2, "razao de lote XM/app: 0,1 e 1,0");
// um sinal casa com UMA operacao so
const dois = casar([app[0]], [xm[0], { ...xm[0], pos: "9", abertoUtc: xm[0].abertoUtc + 5 }]);
assert.strictEqual(dois.pares.length, 1); assert.strictEqual(dois.xmSem.length, 1);
assert.strictEqual(chave("EUR/JPY"), "EURJPY"); assert.strictEqual(chave("OILCash"), "OILCASH"); assert.strictEqual(pipDe("USDJPY"), 0.01);
// por que nao virou operacao na XM
const xmC = [
    { simbolo: "GOLD", direcao: "BUY", abertoUtc: T / 1000 - 600, fechadoUtc: T / 1000 + 600 },
    ...Array.from({ length: 12 }, (_, i) => ({ simbolo: "EURUSD" + (i % 1 ? "x" : ""), direcao: "BUY", abertoUtc: T / 1000 - 300, fechadoUtc: T / 1000 + 900 }))
];
assert.strictEqual(classificarSemXm({ par: "GOLD", tMs: T }, xmC), "SIMBOLO_OCUPADO");
assert.strictEqual(classificarSemXm({ par: "GBP/JPY", tMs: T }, xmC), "MAX_POSICOES");
assert.strictEqual(classificarSemXm({ par: "GBP/JPY", tMs: T }, xmC, { maxPos: 50 }), "OUTRO");
assert.strictEqual(classificarSemXm({ par: "GBP/JPY", tMs: T + 10 * 3600e3 }, xmC, { maxPos: 50 }), "XM_SEM_ATIVIDADE");
// sobreposicao no app: o segundo sinal do mesmo simbolo comeca com o primeiro ainda aberto
const so = sobrepostos([{ id: "x1", par: "GOLD", tMs: T, fimMs: T + 3600e3 }, { id: "x2", par: "GOLD", tMs: T + 1800e3, fimMs: T + 2400e3 }, { id: "x3", par: "OILCash", tMs: T + 1800e3, fimMs: T + 2400e3 }]);
assert.deepStrictEqual(so, ["x2"]);
console.log("revisao: OK");
