const assert = require("assert");
const n = require("./niveis");
const { icDias } = require("./fase0-m1");
const D0 = 1791158400, PIP = 0.0001;                 // 05/10/2026 00:00 (relogio do servidor); spread 10 pontos = 1 pip
const bar = (ts, o, h, l, c, sp = 10) => ({ ts, o, h, l, c, sp, dig: 5 });

// dia anterior: 288 velas M5, maxima 1,1100 (vela 100) e minima 1,1000 (vela 200): R = 100 pips, MID = 1,1050
function diaAnterior(d) {
    const b = [];
    for (let k = 0; k < 288; k++) b.push(bar(d + k * 300, 1.105, k === 100 ? 1.11 : 1.105, k === 200 ? 1.1 : 1.105, 1.105));
    return b;
}
// dia da varredura (venda): abre em 1,1070 (acima de MID + 10%), sobe ate varrer 1,1100 as 06:00, confirma abaixo da minima da vela de varredura
// e depois o final ("alvo": cai ate o MID; "stop": sobe acima da maxima da varredura; "tempo": fica parado)
function diaVenda(d, final = "alvo", abertura = 1.107) {
    const b = [];
    const push = (k, o, h, l, c) => b.push(bar(d + k * 300, o, h, l, c));
    for (let k = 0; k < 72; k++) push(k, abertura, abertura + 0.0001, abertura - 0.0001, abertura);    // 00:00 a 05:55
    push(72, 1.1098, 1.1102, 1.1097, 1.1099); push(73, 1.1099, 1.1101, 1.1096, 1.1097); push(74, 1.1097, 1.1099, 1.1094, 1.1095);      // M15 das 06:00: varre PDH e fecha abaixo
    push(75, 1.1095, 1.1096, 1.1089, 1.109); push(76, 1.109, 1.1091, 1.1084, 1.1085); push(77, 1.1085, 1.1086, 1.1079, 1.108);          // M15 das 06:15: fecha abaixo da minima da varredura (1,1094)
    let p = 1.108;                                                                                                                        // entrada na vela 78, aberta em 1,1080 (venda no bid)
    for (let k = 78; k < 288; k++) {
        let o = p, c = p;
        if (final === "alvo" && k < 100) c = Math.max(1.1048, p - 0.0004);
        if (final === "stop" && k < 85) c = p + 0.0004;
        const h = Math.max(o, c) + 0.00005, l = Math.min(o, c) - 0.00005;
        push(k, o, h, l, c); p = c;
    }
    return b;
}
const serie = (d2, final, ab) => [...diaAnterior(D0), ...diaVenda(D0 + 86400 * (d2 || 1), final, ab)];

// 1) caminho feliz: VENDA, alvo = MID
let b = serie(1, "alvo"), s = n.gerarSetups(b);
assert.strictEqual(s.length, 1, JSON.stringify(s)); assert.strictEqual(s[0].lado, "V"); assert.strictEqual(s[0].entrada, 288 + 78);
assert.ok(Math.abs(s[0].stop - 1.1102) < 1e-9 && Math.abs(s[0].mid - 1.105) < 1e-9, JSON.stringify(s[0]));
let op = n.operacao(b, s[0]);
assert.ok(op, "deve gerar operacao"); assert.ok(Math.abs(op.dTp - 0.003) < 1e-9 && Math.abs(op.dSl - 0.0022) < 1e-9, JSON.stringify(op));
assert.strictEqual(op.real.estado, "WIN"); assert.ok(Math.abs(op.real.r - 0.003 / 0.0022) < 1e-9);
assert.strictEqual(op.oposta.estado, "LOSS", "o lado oposto da mesma geometria perde");
// alvo descritivo 2 = minima do dia anterior (1,1000): nao e atingido nesta serie -> TEMPO
assert.strictEqual(n.operacao(b, s[0], "EXT").real.estado, "TEMPO");

// 2) stop: sobe acima da maxima da varredura
b = serie(1, "stop"); s = n.gerarSetups(b); op = n.operacao(b, s[0]);
assert.strictEqual(op.real.estado, "LOSS"); assert.strictEqual(op.real.r, -1);

// 3) tempo: fica parado ate o fim do dia = realizado em R (venda fecha no ask: perde o spread)
b = serie(1, "tempo"); s = n.gerarSetups(b); op = n.operacao(b, s[0]);
assert.strictEqual(op.real.estado, "TEMPO"); assert.ok(op.real.r < 0 && op.real.r > -0.1, "r=" + op.real.r);

// 4) vies: abertura em volta do MID (1,1055) = o dia nao opera; sem vies a arm descritiva ainda ve o setup de venda
b = serie(1, "alvo", 1.1055);
assert.strictEqual(n.gerarSetups(b).length, 0, "no meio dos 50% nao opera");
assert.ok(n.gerarSetups(b, { vies: false }).some(x => x.lado === "V"), "arm sem vies enxerga a varredura");
// abertura ABAIXO do MID: o vies e de COMPRA, entao a varredura da maxima nao vira venda
b = serie(1, "alvo", 1.103);
assert.strictEqual(n.gerarSetups(b).filter(x => x.lado === "V").length, 0, "vies de compra nao vende");

// 5) rompimento: a primeira vela que passa da maxima FECHA acima = sem setup de venda
b = serie(1, "alvo"); const i72 = 288 + 72;
b[i72] = bar(b[i72].ts, 1.1098, 1.1103, 1.1097, 1.1102); b[i72 + 1] = bar(b[i72 + 1].ts, 1.1102, 1.1104, 1.1100, 1.1103); b[i72 + 2] = bar(b[i72 + 2].ts, 1.1103, 1.1104, 1.1101, 1.1102);
assert.strictEqual(n.gerarSetups(b).length, 0, "fechou acima da maxima = rompimento");

// 6) sem confirmacao em 4 velas M15 = sem setup
b = serie(1, "alvo"); for (let k = 75; k < 88; k++) { const x = b[288 + k]; b[288 + k] = bar(x.ts, 1.1095, 1.1096, 1.1094, 1.1095); }
assert.strictEqual(n.gerarSetups(b).length, 0, "sem confirmacao");

// 7) dia anterior incompleto (< 200 velas) nao vale como referencia; lacuna de mais de 4 dias tambem nao
b = [...diaAnterior(D0).slice(0, 150), ...diaVenda(D0 + 86400, "alvo")];
assert.strictEqual(n.gerarSetups(b).length, 0, "dia anterior curto");
assert.strictEqual(n.gerarSetups(serie(6, "alvo")).length, 0, "lacuna > 4 dias");

// 8) COMPRA espelhada (o dia anterior termina abaixo do MID): varre a minima 1,1000 e confirma acima da maxima da varredura
function diaCompra(d) {
    const x = []; const push = (k, o, h, l, c) => x.push(bar(d + k * 300, o, h, l, c));
    for (let k = 0; k < 72; k++) push(k, 1.103, 1.1031, 1.1029, 1.103);                        // abre em 1,1030 (abaixo de MID - 10%)
    push(72, 1.1002, 1.1003, 1.0998, 1.1001); push(73, 1.1001, 1.1004, 1.0999, 1.1003); push(74, 1.1003, 1.1006, 1.1002, 1.1005);       // varre a minima 1,1000 e fecha acima
    push(75, 1.1005, 1.1011, 1.1004, 1.101); push(76, 1.101, 1.1016, 1.1009, 1.1015); push(77, 1.1015, 1.1021, 1.1014, 1.102);          // confirma (fecha acima da maxima da varredura 1,1006)
    let p = 1.102; for (let k = 78; k < 288; k++) { const c = k < 100 ? Math.min(1.1052, p + 0.0004) : p; push(k, p, Math.max(p, c) + 0.00005, Math.min(p, c) - 0.00005, c); p = c; }
    return x;
}
b = [...diaAnterior(D0), ...diaCompra(D0 + 86400)]; s = n.gerarSetups(b);
assert.strictEqual(s.length, 1, JSON.stringify(s)); assert.strictEqual(s[0].lado, "C");
op = n.operacao(b, s[0]); assert.ok(op && op.real.estado === "WIN" && op.real.r > 0 && op.oposta.estado === "LOSS", JSON.stringify(op && op.real));

// 9) agregacao M15: so grupos de 3 velas M5 consecutivas e alinhadas
const velas = n.m15Do([bar(0, 1, 2, 0.5, 1.5), bar(300, 1.5, 3, 1, 2), bar(600, 2, 2.5, 1.5, 2.2), bar(900, 3, 3, 3, 3), bar(1500, 3, 3, 3, 3)], 0, 4);
assert.strictEqual(velas.length, 1); assert.deepStrictEqual([velas[0].o, velas[0].h, velas[0].l, velas[0].c], [1, 3, 0.5, 2.2]);

// 10) veredito: amostra pequena = INCONCLUSIVA e nada de estatistica de resultado; aprovacao e reprovacao em dados sinteticos
const mk = (k, r, ro, ts0) => Array.from({ length: k }, (_, i) => ({ dia: "d" + (i % 30), ts: ts0 + i, real: { r }, oposta: { r: ro } }));
let v = n.julgarNiveis(mk(50, 1, -1, 0), icDias);
assert.strictEqual(v.veredito, "INCONCLUSIVA (amostra insuficiente)"); assert.strictEqual(v.liquido, undefined);
v = n.julgarNiveis(mk(120, 0.3, -0.3, 0), icDias);
assert.strictEqual(v.veredito, "APROVADA", JSON.stringify(v));
v = n.julgarNiveis(mk(120, -0.2, 0.2, 0), icDias);
assert.strictEqual(v.veredito, "REPROVADA"); assert.ok(!v.c2 && !v.c3);
// positivo no total mas negativo numa das metades = C4 reprova
const metade = [...mk(60, 0.9, -0.9, 0), ...mk(60, -0.1, 0.1, 1000)];
v = n.julgarNiveis(metade, icDias); assert.ok(!v.c4, JSON.stringify(v));
// 11) OURO: o dia de servidor comeca as 01:00 (sem as 12 primeiras velas M5). Com os horarios dos pares o dia seria descartado; com PARAMS_OURO o mesmo setup aparece
const ouroB = [...diaAnterior(D0).slice(12), ...diaVenda(D0 + 86400, "alvo").slice(12)];
assert.strictEqual(ouroB[0].ts % 86400, 3600, "dia do ouro abre as 01:00");
assert.strictEqual(n.gerarSetups(ouroB).length, 0, "com os horarios dos pares o ouro nao opera (abertura 01:00 > 00:15)");
const so = n.gerarSetups(ouroB, { params: n.PARAMS_OURO });
assert.strictEqual(so.length, 1, JSON.stringify(so)); assert.strictEqual(so[0].lado, "V");
const opo = n.operacao(ouroB, so[0]); assert.ok(opo && opo.real.estado === "WIN", JSON.stringify(opo && opo.real));
// os horarios do ouro nao mudam nada nos demais parametros
assert.deepStrictEqual({ ...n.PARAMS_OURO, ABRE_ATE_S: 0, VARRE_DE_S: 0 }, { ...n.PARAMS, ABRE_ATE_S: 0, VARRE_DE_S: 0 });
assert.strictEqual(n.NIVEL_IC, 0.9875);
console.log("niveis: OK");
