const assert = require("assert");
const { abertasDe, decidir, calcular, LONGE } = require("./marcar");

const T0 = Date.parse("2026-12-10T12:00:00Z");
const sinal = (id, par, direcao, dMin, extra = {}) => ({ id, tipo: "FOREX", par, direcao, tMs: T0 + dMin * 60000, status: "ENCERRADA", existente: null, ...extra });
const op = (simbolo, direcao, dMin, dur = 20, extra = {}) => ({ pos: String(Math.random()), simbolo, direcao, lote: 0.02, abertoUtc: (T0 + dMin * 60000) / 1000 + 50,
    fechadoUtc: (T0 + (dMin + dur) * 60000) / 1000, precoEntrada: 1.1, precoSaida: 1.2, liquido: 4.71, motivo: "TP", ...extra });
const agora = T0 + 3 * 3600e3, rep = agora;       // 3 h depois; a XM reportou "agora"

// 1) casou -> EXECUTADA com valor real da XM
{
    const r = calcular([sinal("a", "EUR/USD", "BUY", 0)], [op("EURUSD", "BUY", 0)], { agoraMs: agora, xmReportouMs: rep });
    assert.strictEqual(r.mudancas.length, 1);
    const e = r.mudancas[0].execucaoXm;
    assert.strictEqual(e.estado, "EXECUTADA"); assert.strictEqual(e.aberta, false); assert.strictEqual(e.usdXm, 4.71); assert.strictEqual(e.motivoXm, "TP");
}
// 2) nao casou, passou a janela e a XM reportou depois -> NAO_EXECUTADA com motivo provavel
{
    const r = calcular([sinal("b", "EUR/USD", "BUY", 0)], [], { agoraMs: agora, xmReportouMs: rep });
    assert.strictEqual(r.mudancas[0].execucaoXm.estado, "NAO_EXECUTADA");
    assert.ok(["OUTRO", "XM_SEM_ATIVIDADE"].includes(r.mudancas[0].execucaoXm.motivo));
}
// 3) mesmo simbolo ja ocupado -> SIMBOLO_OCUPADO (so UM dos dois sinais do app vira operacao)
{
    const app = [sinal("c1", "GBP/USD", "SELL", 0), sinal("c2", "GBP/USD", "SELL", 10)];
    const r = calcular(app, [op("GBPUSD", "SELL", 0, 60)], { agoraMs: agora, xmReportouMs: rep });
    const por = Object.fromEntries(r.mudancas.map(m => [m.id, m.execucaoXm]));
    assert.strictEqual(por.c1.estado, "EXECUTADA");
    assert.strictEqual(por.c2.estado, "NAO_EXECUTADA"); assert.strictEqual(por.c2.motivo, "SIMBOLO_OCUPADO");
}
// 4) dentro da janela de espera (10 min) -> nao afirma nada
{
    const r = calcular([sinal("d", "EUR/USD", "BUY", 0)], [], { agoraMs: T0 + 10 * 60000, xmReportouMs: T0 + 10 * 60000 });
    assert.strictEqual(r.mudancas.length, 0);
}
// 5) a XM ainda NAO reportou depois da janela (exportador atrasado) -> nao afirma "nao executada"
{
    const r = calcular([sinal("e", "EUR/USD", "BUY", 0)], [], { agoraMs: agora, xmReportouMs: T0 + 5 * 60000 });
    assert.strictEqual(r.mudancas.length, 0);
}
// 6) idempotente: o campo ja gravado igual nao gera nova escrita; muda quando a operacao fecha
{
    const aberta = op("USDJPY", "BUY", 0, 0, { fechadoUtc: LONGE, aberta: true, liquido: null, motivo: null, precoSaida: undefined });
    const r1 = calcular([sinal("f", "USD/JPY", "BUY", 0, { status: "ABERTA" })], [aberta], { agoraMs: agora, xmReportouMs: rep });
    assert.strictEqual(r1.mudancas[0].execucaoXm.aberta, true);
    const gravado = r1.mudancas[0].execucaoXm;
    const r2 = calcular([sinal("f", "USD/JPY", "BUY", 0, { existente: { ...gravado, atualizadoEm: "antes" } })], [aberta], { agoraMs: agora + 1000, xmReportouMs: rep });
    assert.strictEqual(r2.mudancas.length, 0);
    const r3 = calcular([sinal("f", "USD/JPY", "BUY", 0, { existente: gravado })], [op("USDJPY", "BUY", 0)], { agoraMs: agora, xmReportouMs: rep });
    assert.strictEqual(r3.mudancas[0].execucaoXm.aberta, false);
}
// 7) abertasDe: so entradas cuja posicao ainda nao tem saida
{
    const deals = [{ id: "1", tipo: 0, ent: 0, pos: "9", sym: "EURUSD", vol: 0.02, px: 1.1, t: 1000 }, { id: "2", tipo: 1, ent: 0, pos: "8", sym: "GBPUSD", vol: 0.02, px: 1.3, t: 1100 }];
    const a = abertasDe(deals, 0, ["9"]);
    assert.strictEqual(a.length, 1); assert.strictEqual(a[0].direcao, "BUY"); assert.strictEqual(a[0].aberta, true);
}
console.log("marcar: OK");
