// ===================================================
// FOREX ASSIST - CONFERÊNCIA DO XM_Ouro (pré-registro 6.81). SOMENTE LEITURA, roda local.
// Compara o arquivo de decisões do EA (MQL5\Files\XM_Ouro_decisoes.csv) com o avaliador offline (lab/materias.js) sobre as MESMAS velas M1
// exportadas do MT5 (XM_ExportarBarras, GOLD) e calcula os critérios E1 a E3:
//   E1 paridade: >= 95% das decisões iguais (mesma vela, mesma direção, T igual até 1 tick), só nos instantes em que o EA estava ligado
//      (o EA grava uma linha em TODA vela de :29/:59, inclusive SEM_SINAL);
//   E2 atraso mediano vela -> ordem <= 5 s e >= 90% dos sinais executados (OCUPADO = já havia posição do EA: fora da conta, por desenho);
//   E3 mediana de |preço executado - abertura da vela seguinte| <= 1 spread mediano.
// Uso: node scripts/xm/ouro-paridade.js <XM_Ouro_decisoes.csv> <xm_barras_M1_GOLD.csv>
// ===================================================
const mat = require("../../lab/materias");

const SEM_SINAL = new Set(["SEM_SINAL", "ROLLOVER", "LACUNA", "SPREAD_ALTO"]);
const NAO_EXEC = new Set(["FALHOU", "ATRASADO", "STOP_PERTO", "SEM_PRECO"]);
const mediana = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

function lerDecisoes(texto) {
    const linhas = String(texto).split(/\r?\n/).filter(Boolean);
    const cab = linhas[0].split(",");
    return linhas.slice(1).map(l => { const c = l.split(","), o = {}; cab.forEach((k, i) => { o[k] = c[i] ?? ""; }); o.ms = Date.parse(o.vela_decisao_utc); return o; }).filter(o => Number.isFinite(o.ms));
}

// decisões do avaliador offline, por instante de decisão (abertura da vela seguinte, UTC ms): { dir, T } ou { motivo } se o candidato não vira sinal
function decisoesOffline(barras, ativo = "GOLD", espec = mat.ESPEC[ativo]) {
    const out = new Map();
    for (const c of mat.candidatos(barras)) {
        const ms = barras[c.i].ms + 60000, d = mat.dimensionar(barras, c.i);
        if (!d) { out.set(ms, { motivo: "SEM_DIMENSAO" }); continue; }
        if (!mat.lotePorRisco(d.S, ativo, espec)) { out.set(ms, { motivo: "RISCO_ACIMA" }); continue; }
        out.set(ms, { dir: c.compra ? "BUY" : "SELL", T: d.T });
    }
    return out;
}

function conferir(decisoes, barras, { ativo = "GOLD" } = {}) {
    const off = decisoesOffline(barras, ativo), tick = Math.pow(10, -(barras[0] ? barras[0].dig : 2));
    const ultimaBarra = barras.length ? barras[barras.length - 1].ms + 60000 : 0;
    let iguais = 0, total = 0; const diferencas = [];
    for (const e of decisoes) {
        if (e.ms > ultimaBarra) continue;                                            // o export ainda não cobre esse instante
        const o = off.get(e.ms), eaSinal = !SEM_SINAL.has(e.resultado) && e.resultado !== "SEM_DIMENSAO" && e.resultado !== "RISCO_ACIMA";
        const offSinal = !!(o && o.dir);
        if (!eaSinal && !offSinal) continue;                                         // os dois disseram "nada": não conta (seria trivial)
        total++;
        const ok = eaSinal && offSinal && e.direcao === o.dir && Math.abs(Number(e.T) - o.T) <= tick + 1e-9;
        if (ok) iguais++; else diferencas.push({ vela: e.vela_decisao_utc, ea: eaSinal ? `${e.direcao} T=${e.T}` : e.resultado, offline: offSinal ? `${o.dir} T=${o.T}` : (o ? o.motivo : "SEM_SINAL") });
    }
    // sinais que o offline viu em instantes que o EA nem registrou = EA desligado (cobertura, não paridade)
    const vistos = new Set(decisoes.map(e => e.ms));
    const foraDoAr = [...off.entries()].filter(([ms, o]) => o.dir && !vistos.has(ms) && ms >= (decisoes[0] ? decisoes[0].ms : Infinity) && ms <= ultimaBarra).length;
    const sinais = decisoes.filter(e => e.resultado === "ENTROU" || NAO_EXEC.has(e.resultado));
    const entrou = sinais.filter(e => e.resultado === "ENTROU");
    const atrasos = entrou.map(e => Number(e.atraso_s)).filter(Number.isFinite);
    const derrap = entrou.map(e => Math.abs(Number(e.preco_exec) - Number(e.abertura_seguinte)) / Number(e.spread_med)).filter(Number.isFinite);
    const r = {
        E1: { iguais, total, pct: total ? Math.round(1000 * iguais / total) / 10 : null, diferencas, sinaisComEaDesligado: foraDoAr },
        E2: { atrasoMedianoS: mediana(atrasos), executados: entrou.length, sinais: sinais.length, pct: sinais.length ? Math.round(1000 * entrou.length / sinais.length) / 10 : null, ocupado: decisoes.filter(e => e.resultado === "OCUPADO").length },
        E3: { derrapagemMedianaEmSpreads: mediana(derrap) === null ? null : Math.round(mediana(derrap) * 100) / 100 },
        ensaio: decisoes.filter(e => e.resultado === "ENSAIO").length
    };
    r.E1.passou = r.E1.pct !== null && r.E1.pct >= 95;
    r.E2.passou = r.E2.atrasoMedianoS !== null && r.E2.atrasoMedianoS <= 5 && r.E2.pct !== null && r.E2.pct >= 90;
    r.E3.passou = r.E3.derrapagemMedianaEmSpreads !== null && r.E3.derrapagemMedianaEmSpreads <= 1;
    r.entradasReais = entrou.length;
    return r;
}

module.exports = { lerDecisoes, decisoesOffline, conferir };

if (require.main === module) {
    const fs = require("fs");
    const { lerCsv, paraUtc } = require("./rejulgar");
    const [arqEa, arqBarras] = process.argv.slice(2);
    if (!arqEa || !arqBarras) { console.log("uso: node scripts/xm/ouro-paridade.js <XM_Ouro_decisoes.csv> <xm_barras_M1_GOLD.csv>"); process.exit(0); }
    const decisoes = lerDecisoes(fs.readFileSync(arqEa, "utf8"));
    const barras = paraUtc(lerCsv(fs.readFileSync(arqBarras, "utf8")), "regra").GOLD || [];
    const r = conferir(decisoes, barras);
    console.log(JSON.stringify({ ...r, E1: { ...r.E1, diferencas: r.E1.diferencas.slice(0, 20) } }, null, 1));
    console.log(`Critérios (>= 30 entradas reais em >= 10 dias): E1 ${r.E1.passou ? "OK" : "NÃO"}, E2 ${r.E2.passou ? "OK" : "NÃO"}, E3 ${r.E3.passou ? "OK" : "NÃO"}; entradas reais ${r.entradasReais}`);
}
