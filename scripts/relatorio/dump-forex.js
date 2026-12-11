// ===================================================
// FOREX ASSIST - EXPORTA (somente leitura) os sinais de forex do `historico` oficial e as operações fechadas da conta demo XM (`xm_conta`, LAB)
// para um arquivo JSON (artefato do workflow), para análises offline (pedido do usuário em 11/12/2026: "o que faz o forex despencar nas semanas ruins").
// Não grava nada em banco nenhum. Sem número de conta (o exportador não grava; só operações).
// ===================================================
const CAMPOS = ["timestamp", "inicioOperacao", "fimOperacao", "par", "direcao", "status", "resultado", "resultadoFinanceiro", "saldoAntes", "saldoDepois",
    "precoEntrada", "precoSaida", "precoFechamento", "motivoEncerramento", "motivoFechamento", "score", "janelaOrigem", "operacaoReal", "execucaoXm"];
function enxugar(x) {
    const o = {};
    for (const k of CAMPOS) if (x[k] !== undefined) o[k] = x[k] && typeof x[k].toMillis === "function" ? x[k].toMillis() : x[k];
    if (x.indicadores) o.indicadores = { adx: x.indicadores.adx, rsi: x.indicadores.rsi, atr: x.indicadores.atr };
    if (x.financeiro) o.financeiro = { regimeTPSL: x.financeiro.regimeTPSL, tpPips: x.financeiro.tpPips, slPips: x.financeiro.slPips, lote: x.financeiro.lote };
    return o;
}
module.exports = { enxugar };
if (require.main === module) {
    (async () => {
        const fs = require("fs"), admin = require("firebase-admin");
        const { organizar, parear } = require("../xm/ler");
        const oficial = admin.initializeApp({ credential: admin.credential.cert(require("../../serviceAccount.json")) }, "oficial").firestore();
        const lab = admin.initializeApp({ credential: admin.credential.cert(require("../../serviceAccountLab.json")) }, "lab").firestore();
        const sinais = []; (await oficial.collection("historico").get()).forEach(d => sinais.push({ id: d.id, ...enxugar(d.data()) }));
        const docs = []; (await lab.collection("xm_conta").get()).forEach(d => docs.push({ id: d.id, ...d.data() }));
        const org = organizar(docs), pr = parear(org.deals, org.estado ? Number(org.estado.off) || 0 : 0);
        fs.mkdirSync("saida", { recursive: true });
        fs.writeFileSync("saida/forex_dump.json", JSON.stringify({ geradoEm: new Date().toISOString(), sinais, xmFechadas: pr.fechadas, xmSaldos: pr.saldos }));
        console.log(`dump: ${sinais.length} sinais de forex; ${pr.fechadas.length} operações fechadas da XM`);
    })().catch(e => { console.error("ERRO:", e.message); process.exit(1); });
}
