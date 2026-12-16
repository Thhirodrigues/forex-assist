// ===================================================
// FOREX ASSIST - SITUAÇÃO DOS TESTES EM ANDAMENTO (somente leitura; só contagens e agregados; não aplica critério nenhum)
// Pedido do usuário (16/12/2026): "como estão os testes". Matérias-primas (6.70/6.78), sinal por IA (6.38), "entrei/não entrei" (6.62).
// O marco do forex (6.25/6.37) é lido pelo workflow marco-625 (regra625.js).
// ===================================================
const DIA = (ms) => new Date(ms - 3 * 3600e3).toISOString().slice(0, 10);
function resumoMaterias(docs, desdeMs) {
    const out = {};
    for (const d of docs) {
        if (!(Number(d.timestamp) >= desdeMs)) continue;
        const o = (out[d.par] = out[d.par] || { sinais: 0, fechadas: 0, win: 0, loss: 0, semDados: 0, abertas: 0, dias: new Set(), usd: 0, r: 0 });
        o.sinais++;
        if (d.status === "ABERTA") { o.abertas++; continue; }
        if (d.resultado === "WIN" || d.resultado === "LOSS") {
            o.fechadas++; o[d.resultado === "WIN" ? "win" : "loss"]++; o.dias.add(DIA(Number(d.timestamp)));
            o.usd += Number(d.resultadoFinanceiro) || 0; o.r += Number(d.resultadoR) || 0;
        } else o.semDados++;
    }
    for (const o of Object.values(out)) { o.dias = o.dias.size; o.usd = Math.round(o.usd * 100) / 100; o.rMedio = o.fechadas ? Math.round(1000 * o.r / o.fechadas) / 1000 : null; delete o.r; }
    return out;
}
module.exports = { resumoMaterias };
if (require.main === module) {
    (async () => {
        const admin = require("firebase-admin");
        const db = admin.initializeApp({ credential: admin.credential.cert(require("../../serviceAccount.json")) }).firestore();
        const mat = []; (await db.collection("historico_materias").get()).forEach(d => mat.push(d.data()));
        console.log("STATUS materias (desde 25/11): " + JSON.stringify(resumoMaterias(mat, Date.parse("2026-11-25T00:00:00Z"))));
        try {
            const ia = []; (await db.collection("historico_ia").get()).forEach(d => ia.push(d.data()));
            const porStatus = ia.reduce((m, x) => ((m[x.status || "?"] = (m[x.status || "?"] || 0) + 1), m), {});
            const ts = ia.map(x => Number(x.timestamp || x.criadoEm || 0)).filter(Boolean).sort((a, b) => a - b);
            const fech = ia.filter(x => x.status === "ENCERRADA" && (x.resultado === "WIN" || x.resultado === "LOSS"));
            console.log(`STATUS ia: ${ia.length} registros ${JSON.stringify(porStatus)}; fechadas WIN/LOSS ${fech.length}; primeiro ${ts.length ? new Date(ts[0]).toISOString() : "-"}; último ${ts.length ? new Date(ts[ts.length - 1]).toISOString() : "-"}`);
        } catch (e) { console.log("STATUS ia: não lido (" + e.message + ")"); }
        const dec = { entrei: 0, naoEntrei: 0, primeiro: null };
        (await db.collection("historico").where("timestamp", ">=", Date.parse("2026-11-22T00:00:00Z")).get()).forEach(d => {
            const x = d.data().decisaoUsuario; if (!x) return;
            x.entrei ? dec.entrei++ : dec.naoEntrei++;
            const t = Number(x.em) || null; if (t && (!dec.primeiro || t < dec.primeiro)) dec.primeiro = t;
        });
        console.log(`STATUS entrei/nao entrei: entrei ${dec.entrei}, não entrei ${dec.naoEntrei}, primeiro registro ${dec.primeiro ? new Date(dec.primeiro).toISOString() : "-"}`);
    })().catch(e => { console.error("ERRO:", e.message); process.exit(1); });
}
