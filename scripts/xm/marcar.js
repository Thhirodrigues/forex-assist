// ===================================================
// FOREX ASSIST - MARCA, em cada sinal do app, se ele virou OPERACAO na conta demo XM (pedido do usuario, 10/12/2026:
// "o app marca operacoes feitas que nao aparecem na XM").
// Grava UM campo novo `execucaoXm` em cada sinal de `historico` (forex) e `historico_materias`. NAO altera nenhum campo existente,
// nao toca no scanner, no sinal, no resultado nem no que a RMI aprende: o pipeline continua lendo exatamente o que lia.
// Todos os escritores atuais desses documentos usam `update` por campo (checker, materias) e nenhum reescreve o documento inteiro,
// entao o campo novo nao e apagado. Leitura da XM: `xm_conta` do LAB (somente leitura). Reaproveita o casamento de scripts/xm/revisao.js.
//
// execucaoXm = { estado: "EXECUTADA" | "NAO_EXECUTADA", ... }
//   EXECUTADA     : casou com uma operacao da XM (aberta ou fechada): entrada real, lote, resultado real em US$ (se ja fechou)
//   NAO_EXECUTADA : passou tempo suficiente, a XM ja reportou depois da janela e nenhuma operacao casou. `motivo` e PROVAVEL (so com dados
//                   da propria XM); o motivo exato esta no log "Experts" do MT5.
//   (campo ausente): sinal anterior ao executor, ou ainda dentro da janela de espera (nao se afirma nada).
// ===================================================
const { casar, classificarSemXm, chave } = require("./revisao");

const JANELA_MIN = 40;                                   // mesma janela do casamento: so se diz "nao executada" depois dela
const INICIO_EXECUCAO = { FOREX: "2026-10-31T00:29:49Z", MATERIAS: "2026-11-25T00:00:00Z" };   // forex: marco do teste; materias: executor v1.30 (tipo M)
const LONGE = 4e9;                                       // "fechadoUtc" de operacao ainda aberta (segundos): nunca antes de nenhum sinal

const r2 = (x) => Math.round(x * 100) / 100;

// operacoes ainda abertas na XM, a partir dos deals de ENTRADA sem saida
function abertasDe(deals, off, abertasPos) {
    const set = new Set((abertasPos || []).map(String));
    return deals.filter(d => (d.tipo === 0 || d.tipo === 1) && d.ent === 0 && set.has(String(d.pos)))
        .map(d => ({ pos: String(d.pos), simbolo: d.sym, direcao: d.tipo === 0 ? "BUY" : "SELL", lote: Number(d.vol), abertoUtc: d.t - off,
            fechadoUtc: LONGE, precoEntrada: Number(d.px), liquido: null, motivo: null, aberta: true }));
}

// Retorna o campo `execucaoXm` que o sinal deve ter agora, ou null = nao afirmar nada ainda.
function decidir(s, { par, semXm, xm, agoraMs, xmReportouMs }) {
    if (par) {
        const op = par.op;
        const out = { estado: "EXECUTADA", aberta: !!op.aberta, entradaXm: Number.isFinite(op.precoEntrada) ? op.precoEntrada : null,
            loteXm: Number.isFinite(op.lote) ? op.lote : null, aberturaXmMs: op.abertoUtc * 1000, atrasoS: par.atrasoS };
        if (!op.aberta) { out.usdXm = r2(op.liquido); out.saidaXm = Number.isFinite(op.precoSaida) ? op.precoSaida : null; out.motivoXm = op.motivo; }
        return out;
    }
    if (!semXm) return null;
    if (agoraMs - s.tMs < JANELA_MIN * 60000) return null;                       // ainda dentro da janela de espera
    if (!Number.isFinite(xmReportouMs) || xmReportouMs < s.tMs + JANELA_MIN * 60000) return null;   // a XM ainda nao reportou depois da janela: nao afirmar
    return { estado: "NAO_EXECUTADA", motivo: classificarSemXm(s, xm) };
}

const semHora = (o) => JSON.stringify(o, Object.keys(o || {}).sort());

// app: sinais (como em revisao.js, mais `existente` = execucaoXm que ja esta gravado); xm: operacoes fechadas + abertas
function calcular(app, xm, { agoraMs, xmReportouMs }) {
    const { pares, appSem } = casar(app, xm);
    const porId = new Map(pares.map(p => [p.s.id, p]));
    const semSet = new Set(appSem.map(s => s.id));
    const mudancas = [];
    for (const s of app) {
        const novo = decidir(s, { par: porId.get(s.id), semXm: semSet.has(s.id), xm, agoraMs, xmReportouMs });
        if (!novo) continue;
        if (s.existente && semHora({ ...s.existente, atualizadoEm: undefined }) === semHora({ ...novo, atualizadoEm: undefined })) continue;
        mudancas.push({ id: s.id, tipo: s.tipo, execucaoXm: { ...novo, atualizadoEm: new Date(agoraMs).toISOString() } });
    }
    return { mudancas, pares: pares.length, semXm: appSem.length };
}

module.exports = { abertasDe, decidir, calcular, JANELA_MIN, INICIO_EXECUCAO, LONGE };

if (require.main === module) {
    (async () => {
        const admin = require("firebase-admin");
        const { organizar, parear } = require("./ler");
        const aplicar = process.argv.includes("--aplicar");
        const sempre = process.argv.includes("--sempre");
        // roda no maximo 1 vez a cada ~15 min (o scanner dispara a cada 5): poupa leituras do banco oficial
        if (!sempre && new Date().getUTCMinutes() % 15 >= 5) { console.log("fora da janela de 15 min deste ciclo; nada a fazer (use --sempre para forçar)"); return; }
        const dias = Number((process.argv.find(a => a.startsWith("--dias=")) || "").slice(7)) || 3;   // padrao 3 dias; --dias=20 para preencher o passado uma vez
        const agoraMs = Date.now(), desdeMs = agoraMs - dias * 24 * 3600e3;
        const oficial = admin.initializeApp({ credential: admin.credential.cert(require("../../serviceAccount.json")) }, "oficial").firestore();
        const lab = admin.initializeApp({ credential: admin.credential.cert(require("../../serviceAccountLab.json")) }, "lab").firestore();
        // ---- app (ultimos `dias` dias)
        const app = [], refs = new Map();
        for (const [col, tipo] of [["historico", "FOREX"], ["historico_materias", "MATERIAS"]]) {
            try {
                const ini = Math.max(desdeMs, Date.parse(INICIO_EXECUCAO[tipo]));
                (await oficial.collection(col).where("timestamp", ">=", ini).get()).forEach(d => {
                    const x = d.data(), t = Number(x.inicioOperacao || x.timestamp);
                    if (!(t >= ini) || (x.direcao !== "BUY" && x.direcao !== "SELL")) return;
                    app.push({ id: d.id, tipo, par: x.par, direcao: x.direcao, tMs: t, status: x.status, existente: x.execucaoXm || null });
                    refs.set(d.id, d.ref);
                });
            } catch (e) { console.log(`aviso: coleção ${col} não lida (${e.message})`); }
        }
        // ---- XM: so os ultimos dias de deals + o documento de estado (poupa leituras)
        const nomeDia = (ms) => "d_" + new Date(ms).toISOString().slice(0, 10).replace(/-/g, "");
        const docs = [];
        const est = await lab.collection("xm_conta").doc("estado").get(); if (est.exists) docs.push({ id: "estado", ...est.data() });
        (await lab.collection("xm_conta").where(admin.firestore.FieldPath.documentId(), ">=", nomeDia(desdeMs - 24 * 3600e3)).where(admin.firestore.FieldPath.documentId(), "<=", "d_99999999").get())
            .forEach(d => docs.push({ id: d.id, ...d.data() }));
        const org = organizar(docs);
        if (!org.estado) { console.log("xm_conta/estado ausente: o exportador não gravou; nada marcado."); return; }
        const off = Number(org.estado.off) || 0, pr = parear(org.deals, off);
        const xm = [...pr.fechadas.filter(x => x.abertoUtc != null), ...abertasDe(org.deals, off, pr.abertasNaJanela)];
        const xmReportouMs = Number(org.estado.gmt) * 1000;
        const { mudancas, pares, semXm } = calcular(app, xm, { agoraMs, xmReportouMs });
        const cont = mudancas.reduce((m, x) => ((m[x.execucaoXm.estado] = (m[x.execucaoXm.estado] || 0) + 1), m), {});
        console.log(`marcar: ${app.length} sinais nos últimos ${dias} dias | casaram ${pares}, sem operação ${semXm} | mudanças a gravar: ${mudancas.length} ${JSON.stringify(cont)} | XM reportou há ${Math.round((agoraMs - xmReportouMs) / 60000)} min | ${aplicar ? "APLICANDO" : "SIMULAÇÃO (use --aplicar)"}`);
        if (!aplicar) { for (const m of mudancas.slice(0, 20)) console.log(`  ${m.tipo} ${m.id}: ${JSON.stringify(m.execucaoXm)}`); return; }
        for (let i = 0; i < mudancas.length; i += 400) {
            const b = oficial.batch();
            for (const m of mudancas.slice(i, i + 400)) b.update(refs.get(m.id), { execucaoXm: m.execucaoXm });   // SO este campo
            await b.commit();
        }
        console.log(`marcar: ${mudancas.length} sinal(is) atualizados (somente o campo execucaoXm)`);
    })().catch(e => { console.error("ERRO:", e.message); process.exit(1); });
}
