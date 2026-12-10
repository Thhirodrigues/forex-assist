// ===================================================
// FOREX ASSIST - REVISAO app x XM nos DOIS sentidos (SOMENTE LEITURA; nada grava, nada toca no sinal).
// Pedido do usuario (10/12/2026): "o valor do app nao esta de acordo com a XM; no app esta marcando operacoes feitas que nao aparecem na XM".
// Para cada sinal do app (forex `historico` e materias `historico_materias`) acha a operacao da conta XM que o originou e vice-versa.
// Lista: (A) sinais do app SEM operacao na XM, (B) operacoes da XM SEM sinal do app, (C) pareados: diferenca de preco de entrada,
// resultado (WIN/LOSS do app x sinal do liquido da XM) e valor em dolar (app x XM).
// Cada sinal casa com no maximo UMA operacao. Nada e adivinhado: o que nao casa fica marcado como esta.
// ===================================================
const chave = (par) => String(par || "").replace("/", "").toUpperCase();

// app: [{id, tipo, par, direcao, tMs, status, resultado, usd, lote, precoEntrada, ...}]
// xm : [{pos, simbolo, direcao, abertoUtc (s), fechadoUtc (s), lote, precoEntrada, liquido, motivo, origem, ...}]
function casar(app, xm, { antesMs = 60000, depoisMs = 40 * 60000 } = {}) {
    const usados = new Set(), pares = [], xmSem = [];
    const ordenadas = [...xm].sort((a, b) => (a.abertoUtc || 0) - (b.abertoUtc || 0));
    for (const op of ordenadas) {
        if (op.abertoUtc == null) { xmSem.push({ op, motivo: "sem deal de abertura na janela" }); continue; }
        const t = op.abertoUtc * 1000;
        const cand = app.filter(s => !usados.has(s.id) && chave(s.par) === chave(op.simbolo) && s.direcao === op.direcao &&
            s.tMs <= t + antesMs && t - s.tMs <= depoisMs).sort((a, b) => b.tMs - a.tMs);
        if (!cand.length) { xmSem.push({ op, motivo: "nenhum sinal do app no mesmo simbolo e direcao nos 40 min anteriores" }); continue; }
        usados.add(cand[0].id);
        pares.push({ s: cand[0], op, atrasoS: Math.round((t - cand[0].tMs) / 1000) });
    }
    const appSem = app.filter(s => !usados.has(s.id));
    return { pares, appSem, xmSem };
}

const pipDe = (sym) => /JPY/i.test(sym) ? 0.01 : /^(GOLD|XAU)/i.test(sym) ? 0.01 : /^(US100|OIL)/i.test(sym) ? 0.01 : 0.0001;
const r2 = (x) => Math.round(x * 100) / 100;
const med = (a) => { if (!a.length) return null; const b = [...a].sort((x, y) => x - y), m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };
const q = (a, p) => { if (!a.length) return null; const b = [...a].sort((x, y) => x - y); return b[Math.min(b.length - 1, Math.floor(p * b.length))]; };

// resumo dos pareados
function resumirPares(pares) {
    const dif = pares.filter(p => Number.isFinite(p.s.precoEntrada) && Number.isFinite(p.op.precoEntrada))
        .map(p => (p.op.precoEntrada - p.s.precoEntrada) * (p.s.direcao === "BUY" ? 1 : -1) / pipDe(p.op.simbolo));   // + = a XM entrou PIOR que o app (compra mais cara / venda mais barata)
    const fechadas = pares.filter(p => p.s.status === "ENCERRADA" && (p.s.resultado === "WIN" || p.s.resultado === "LOSS"));
    const concorda = fechadas.filter(p => (p.s.resultado === "WIN") === (p.op.liquido > 0));
    const usdApp = fechadas.reduce((a, p) => a + (Number(p.s.usd) || 0), 0), usdXm = fechadas.reduce((a, p) => a + p.op.liquido, 0);
    const razaoLote = pares.filter(p => p.s.lote > 0 && p.op.lote > 0).map(p => p.op.lote / p.s.lote);
    return { n: pares.length, fechadosNosDois: fechadas.length, concordamResultado: concorda.length, discordam: fechadas.length - concorda.length,
        entradaXmPiorQueAppPipsMediana: dif.length ? r2(med(dif)) : null, p90: dif.length ? r2(q(dif, 0.9)) : null, max: dif.length ? r2(Math.max(...dif)) : null,
        usdAppSoma: r2(usdApp), usdXmSoma: r2(usdXm), razaoLoteXmSobreAppMediana: razaoLote.length ? r2(med(razaoLote)) : null,
        atrasoMedianoS: pares.length ? med(pares.map(p => p.atrasoS)) : null };
}

// por que um sinal do app nao virou operacao na XM? (so com os dados da propria XM; o motivo exato esta no log do MT5)
//  SIMBOLO_OCUPADO : ja havia posicao da XM no mesmo simbolo (o executor so abre UMA por simbolo; o app conta todos os sinais)
//  MAX_POSICOES    : a conta tinha >= maxPos posicoes abertas (limite do executor)
//  XM_SEM_ATIVIDADE: nenhuma operacao da XM aberta, fechada ou nova em +-3 h (MT5/executor/PC provavelmente fora do ar)
//  OUTRO           : derrapagem acima de 25% do SL, spread, simbolo nao encontrado, horario, fila atrasada... (ver log do MT5)
function classificarSemXm(s, xm, { maxPos = 12 } = {}) {
    const t = s.tMs, ativa = (x) => x.abertoUtc != null && x.abertoUtc * 1000 <= t + 60000 && x.fechadoUtc * 1000 >= t;
    if (xm.some(x => ativa(x) && chave(x.simbolo) === chave(s.par))) return "SIMBOLO_OCUPADO";
    if (xm.filter(ativa).length >= maxPos) return "MAX_POSICOES";
    if (!xm.some(x => Math.abs((x.abertoUtc || 0) * 1000 - t) <= 3 * 3600e3 || Math.abs(x.fechadoUtc * 1000 - t) <= 3 * 3600e3)) return "XM_SEM_ATIVIDADE";
    return "OUTRO";
}

// sinais do app que comecaram ENQUANTO outro sinal do app do mesmo simbolo ainda estava aberto (o app conta os dois; a XM so abre um)
function sobrepostos(app) {
    const out = [];
    for (const s of app) {
        if (!s.fimMs) continue;
        for (const o of app) if (o.id !== s.id && chave(o.par) === chave(s.par) && o.tMs > s.tMs && o.tMs < s.fimMs) out.push(o.id);
    }
    return [...new Set(out)];
}

module.exports = { chave, casar, resumirPares, pipDe, classificarSemXm, sobrepostos };

if (require.main === module) {
    (async () => {
        const admin = require("firebase-admin");
        const { organizar, parear, RAZAO } = require("./ler");
        const desdeArg = (process.argv.find(a => a.startsWith("--desde=")) || "").slice(8) || "2026-11-25T00:00:00Z";
        const desde = Date.parse(desdeArg);
        const oficial = admin.initializeApp({ credential: admin.credential.cert(require("../../serviceAccount.json")) }, "oficial").firestore();
        const lab = admin.initializeApp({ credential: admin.credential.cert(require("../../serviceAccountLab.json")) }, "lab").firestore();
        const brt = (ms) => new Date(ms - 3 * 3600e3).toISOString().slice(0, 16).replace("T", " ");
        const brtD = (ms) => new Date(ms - 3 * 3600e3).toISOString().slice(0, 10);
        // ---- app
        const app = [];
        for (const [col, tipo] of [["historico", "FOREX"], ["historico_materias", "MATERIAS"]]) {
            try {
                (await oficial.collection(col).get()).forEach(d => {
                    const x = d.data(), t = Number(x.inicioOperacao || x.timestamp);
                    if (!(t >= desde) || (x.direcao !== "BUY" && x.direcao !== "SELL")) return;
                    app.push({ id: d.id, tipo, par: x.par, direcao: x.direcao, tMs: t, status: x.status, resultado: x.resultado || null, usd: Number(x.resultadoFinanceiro) || 0, lote: Number(x.lote) || null,
                        precoEntrada: Number(x.precoEntrada), precoSaida: Number(x.precoSaida ?? x.precoFechamento), fimMs: Number(x.fimOperacao) || null, motivo: x.motivoEncerramento || x.motivoFechamento || null, origem: x.origem || null, manual: !!x.fechadoManualmente });
                });
            } catch (e) { console.log(`aviso: coleção ${col} não lida (${e.message})`); }
        }
        // ---- XM (conta demo; lê o banco do laboratório)
        const docs = []; (await lab.collection("xm_conta").get()).forEach(d => docs.push({ id: d.id, ...d.data() }));
        const org = organizar(docs), off = org.estado ? Number(org.estado.off) || 0 : 0;
        const pr = parear(org.deals, off);
        const razaoEntrada = new Map(); for (const d of org.deals) if ((d.tipo === 0 || d.tipo === 1) && d.ent === 0) razaoEntrada.set(String(d.pos), RAZAO[d.razao] || `RAZAO_${d.razao}`);
        const xm = pr.fechadas.filter(x => x.abertoUtc != null && x.abertoUtc * 1000 >= desde - 3600e3).map(x => ({ ...x, origem: razaoEntrada.get(x.pos) || "?" }));
        console.log(`REVISAO desde ${desdeArg} | sinais do app: ${app.length} (forex ${app.filter(s => s.tipo === "FOREX").length}, materias ${app.filter(s => s.tipo === "MATERIAS").length}) | operações fechadas da XM: ${xm.length} | posições abertas na XM agora: ${org.estado ? org.estado.pos.length : "?"}`);
        const { pares, appSem, xmSem } = casar(app, xm);
        // ---- por dia (BRT)
        const dias = {};
        const dia = (k) => (dias[k] = dias[k] || { app: 0, appFechadas: 0, appAbertas: 0, xmAbertas: 0, pareados: 0, appSemXm: 0, xmSemApp: 0 });
        for (const s of app) { const d = dia(brtD(s.tMs)); d.app++; if (s.status === "ENCERRADA") d.appFechadas++; if (s.status === "ABERTA") d.appAbertas++; }
        for (const x of xm) dia(brtD(x.abertoUtc * 1000)).xmAbertas++;
        for (const p of pares) dia(brtD(p.s.tMs)).pareados++;
        for (const s of appSem) dia(brtD(s.tMs)).appSemXm++;
        for (const x of xmSem) dia(brtD(x.op.abertoUtc * 1000)).xmSemApp++;
        console.log("REVISAO por dia (BRT): dia | sinais app | fechados | abertos | ops XM abertas | pareados | app SEM XM | XM SEM app");
        for (const k of Object.keys(dias).sort()) { const d = dias[k]; console.log(`DIA ${k} | ${d.app} | ${d.appFechadas} | ${d.appAbertas} | ${d.xmAbertas} | ${d.pareados} | ${d.appSemXm} | ${d.xmSemApp}`); }
        // ---- A: app sem XM
        const porTipo = (l) => ["FOREX", "MATERIAS"].map(t => `${t} ${l.filter(s => s.tipo === t).length}`).join(", ");
        console.log(`REVISAO A) sinais do app SEM operação na XM: ${appSem.length} (${porTipo(appSem)}); desses, marcados como ENCERRADOS com WIN/LOSS: ${appSem.filter(s => s.status === "ENCERRADA" && s.resultado).length}, soma US$ ${r2(appSem.filter(s => s.status === "ENCERRADA").reduce((a, s) => a + s.usd, 0))}`);
        for (const s of appSem.sort((a, b) => a.tMs - b.tMs).slice(-80)) console.log(`A | ${brt(s.tMs)} | ${s.tipo} ${s.par} ${s.direcao} | lote ${s.lote} | ${s.status} ${s.resultado || "-"} | US$ ${s.usd} | motivo ${s.motivo || "-"} | origem ${s.origem || "-"} | ${s.id}`);
        const motivos = appSem.reduce((m, x) => { const k = classificarSemXm(x, xm); (m[k] = m[k] || []).push(x); return m; }, {});
        for (const [k, l] of Object.entries(motivos)) console.log(`REVISAO A) motivo provável ${k}: ${l.length} sinais (forex ${l.filter(s => s.tipo === "FOREX").length}, materias ${l.filter(s => s.tipo === "MATERIAS").length}), soma no app US$ ${r2(l.reduce((a, s) => a + s.usd, 0))}`);
        for (const [k, l] of Object.entries(motivos)) for (const s of l.slice(-60)) console.log(`AM | ${k} | ${brt(s.tMs)} | ${s.tipo} ${s.par} ${s.direcao} | ${s.resultado} US$ ${s.usd}`);
        const sob = sobrepostos(app);
        console.log(`REVISAO A2) sinais do app que começaram com outro do MESMO símbolo ainda aberto no app: ${sob.length} (forex ${app.filter(s => sob.includes(s.id) && s.tipo === "FOREX").length}, materias ${app.filter(s => sob.includes(s.id) && s.tipo === "MATERIAS").length}); desses, sem operação na XM: ${appSem.filter(s => sob.includes(s.id)).length}`);
        // ---- B: XM sem app
        console.log(`REVISAO B) operações da XM SEM sinal do app: ${xmSem.length}; por origem da entrada: ${JSON.stringify(xmSem.reduce((m, x) => ((m[x.op.origem] = (m[x.op.origem] || 0) + 1), m), {})).replace(/[{}]/g, "")}; soma líquida US$ ${r2(xmSem.reduce((a, x) => a + x.op.liquido, 0))}`);
        for (const x of xmSem.sort((a, b) => a.op.abertoUtc - b.op.abertoUtc).slice(-80)) console.log(`B | ${brt(x.op.abertoUtc * 1000)} | ${x.op.simbolo} ${x.op.direcao} | lote ${x.op.lote} | origem ${x.op.origem} | fechou por ${x.op.motivo} | líquido US$ ${x.op.liquido} | ${x.motivo}`);
        // ---- C: pareados
        console.log(`REVISAO C) pareados: ${JSON.stringify(resumirPares(pares)).replace(/[{}]/g, "")}`);
        for (const tipo of ["FOREX", "MATERIAS"]) console.log(`REVISAO C) ${tipo}: ${JSON.stringify(resumirPares(pares.filter(p => p.s.tipo === tipo))).replace(/[{}]/g, "")}`);
        const pp = (p) => pipDe(p.op.simbolo);
        const tpsl = pares.filter(p => p.s.tipo === "FOREX" && p.op.tp && p.op.sl && Number.isFinite(p.op.precoEntrada)).map(p => ({ tpXm: Math.abs(p.op.tp - p.op.precoEntrada) / pp(p), slXm: Math.abs(p.op.sl - p.op.precoEntrada) / pp(p), ganhoXm: p.op.liquido }));
        const mm = (a) => a.length ? `mediana ${r2(med(a))} (mín ${r2(Math.min(...a))}, máx ${r2(Math.max(...a))})` : "-";
        console.log(`REVISAO C2) forex pareados: TP da XM em pips: ${mm(tpsl.map(x => x.tpXm))} | SL da XM em pips: ${mm(tpsl.map(x => x.slXm))}`);
        const xmTp = pares.filter(p => p.s.tipo === "FOREX" && p.op.motivo === "TP").map(p => p.op.liquido), xmSl = pares.filter(p => p.s.tipo === "FOREX" && p.op.motivo === "SL").map(p => p.op.liquido);
        console.log(`REVISAO C2) forex na XM: ${xmTp.length} fecharam no TP (US$ médio ${r2(xmTp.reduce((a, b) => a + b, 0) / (xmTp.length || 1))}), ${xmSl.length} no SL (US$ médio ${r2(xmSl.reduce((a, b) => a + b, 0) / (xmSl.length || 1))}); no app o valor é sempre ±${r2(med(pares.filter(p => p.s.tipo === "FOREX").map(p => Math.abs(p.s.usd))))}`);
        const discord = pares.filter(p => p.s.status === "ENCERRADA" && (p.s.resultado === "WIN") !== (p.op.liquido > 0));
        console.log(`REVISAO C3) discordâncias de resultado: ${discord.length}; app WIN e XM LOSS: ${discord.filter(p => p.s.resultado === "WIN").length}; app LOSS e XM WIN: ${discord.filter(p => p.s.resultado === "LOSS").length}`);
        const maiores = [...pares].filter(p => p.s.status === "ENCERRADA").sort((a, b) => Math.abs(b.s.usd - b.op.liquido) - Math.abs(a.s.usd - a.op.liquido)).slice(0, 25);
        console.log("REVISAO C) as 25 maiores diferenças de valor (app US$ x XM US$):");
        for (const p of maiores) console.log(`C | ${brt(p.s.tMs)} | ${p.s.tipo} ${p.s.par} ${p.s.direcao} | atraso ${p.atrasoS}s | entrada app ${p.s.precoEntrada} XM ${p.op.precoEntrada} | lote app ${p.s.lote} XM ${p.op.lote} | app ${p.s.resultado} US$ ${p.s.usd} (${p.s.motivo || "-"}) | XM US$ ${p.op.liquido} (${p.op.motivo}) | ${p.s.id}`);
        // ---- abertas
        const abertas = app.filter(s => s.status === "ABERTA");
        console.log(`REVISAO D) sinais do app ainda ABERTOS: ${abertas.length}`);
        for (const s of abertas) console.log(`D | ${brt(s.tMs)} BRT | ${s.tipo} ${s.par} ${s.direcao} | idade ${Math.round((Date.now() - s.tMs) / 3600e3)} h | lote ${s.lote} | ${s.id}`);
        if (org.estado) for (const p of org.estado.pos) console.log(`E | XM aberta agora: ${p.sym} tipo ${p.tipo} vol ${p.vol} px ${p.px} atual ${p.atual} lucro ${p.lucro}`);
    })().catch(e => { console.error("ERRO:", e.message); process.exit(1); });
}
