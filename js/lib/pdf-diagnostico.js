// ── PDF do Diagnóstico ───────────────────────────────────────────────────────
// Monta o HTML que vai para a impressão. Separado da interface para ser testado
// sem navegador: recebe dados, devolve string. É o documento que o especialista
// lê antes da conversa — tem que caber em poucas páginas e ser escaneável.

import { escaparHtml as escapar } from './html.js';

const dinheiro = (n) => 'R$ ' + (Math.round((+n || 0) * 100) / 100)
  .toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = (n) => (n == null ? '—' : Math.round(n * 100) + '%');


const ESTILO = `
  * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
  body, html { background: #fff !important; }
  #print-area { font-family: Arial, Helvetica, sans-serif; color: #111; background: #fff !important;
    padding: 30px; max-width: 700px; margin: 0 auto; line-height: 1.5; }
  #print-area h1 { font-size: 21px; margin-bottom: 3px; color: #0d0d0d; }
  #print-area .sub { font-size: 12px; color: #666; margin-bottom: 20px; }
  #print-area h2 { font-size: 12px; text-transform: uppercase; letter-spacing: .06em;
    color: #888; margin: 22px 0 9px; border-bottom: 1px solid #e0e0e0; padding-bottom: 4px; }
  #print-area .grid { display: grid; grid-template-columns: repeat(3,1fr); gap: 9px; margin-bottom: 6px; }
  #print-area .card { border: 1px solid #e0e0e0; border-radius: 6px; padding: 9px 11px; }
  #print-area .card-label { font-size: 9.5px; color: #999; text-transform: uppercase;
    letter-spacing: .04em; margin-bottom: 3px; }
  #print-area .card-val { font-size: 15px; font-weight: 700; }
  #print-area .green { color: #1D7F5F; } #print-area .red { color: #C04A24; } #print-area .amber { color: #B97A2E; }
  #print-area table { width: 100%; border-collapse: collapse; font-size: 11.5px; }
  #print-area th { text-align: left; border-bottom: 1.5px solid #ddd; padding: 5px 6px;
    font-size: 9.5px; color: #999; text-transform: uppercase; }
  #print-area td { padding: 6px; border-bottom: 1px solid #f0f0f0; }
  #print-area td.num { text-align: right; font-variant-numeric: tabular-nums; }
  #print-area .linha { display: flex; justify-content: space-between; gap: 14px;
    padding: 5px 0; border-bottom: 1px solid #f2f2f2; font-size: 12px; }
  #print-area .linha b { font-variant-numeric: tabular-nums; }
  #print-area .atencao { border-left: 3px solid #C04A24; background: #fdf4f1;
    padding: 8px 11px; margin-bottom: 7px; border-radius: 0 4px 4px 0; }
  #print-area .atencao.media { border-left-color: #B97A2E; background: #fdf9f1; }
  #print-area .atencao-t { font-size: 12px; font-weight: 700; margin-bottom: 2px; }
  #print-area .atencao-d { font-size: 11px; color: #444; }
  #print-area .resposta { font-size: 11.5px; margin-bottom: 9px; }
  #print-area .resposta .p { color: #888; font-size: 10px; text-transform: uppercase; letter-spacing: .04em; }
  #print-area .resposta .r { color: #111; white-space: pre-wrap; }
  #print-area .rodape { margin-top: 26px; padding-top: 10px; border-top: 1px solid #e0e0e0;
    font-size: 9.5px; color: #999; line-height: 1.6; }
  @media print { #print-area { padding: 0; } h2 { page-break-after: avoid; } }
`;

/** Monta o HTML do PDF. */
export function montarPDF({ resumo, respostas = {}, identificacao = {}, geradoEm = new Date() }) {
  const r = resumo;
  const data = geradoEm instanceof Date ? geradoEm : new Date(geradoEm);

  return `
<style>${ESTILO}</style>

<h1>Diagnóstico financeiro</h1>
<div class="sub">
  ${escapar(identificacao.nome || identificacao.email || 'Cliente')}
  ${identificacao.nome && identificacao.email ? ' · ' + escapar(identificacao.email) : ''}
  · Gerado em ${data.toLocaleDateString('pt-BR')}
</div>

<h2>Situação em números</h2>
<div class="grid">
  <div class="card"><div class="card-label">Renda total</div>
    <div class="card-val green">${dinheiro(r.renda.total)}</div></div>
  <div class="card"><div class="card-label">Custo total</div>
    <div class="card-val red">${dinheiro(r.custos.total)}</div></div>
  <div class="card"><div class="card-label">Sobra no mês</div>
    <div class="card-val ${r.sobra >= 0 ? 'green' : 'red'}">${dinheiro(r.sobra)}</div></div>
  <div class="card"><div class="card-label">Renda comprometida</div>
    <div class="card-val ${r.comprometido != null && r.comprometido > 0.8 ? 'red' : ''}">${pct(r.comprometido)}</div></div>
  <div class="card"><div class="card-label">Dívida total</div>
    <div class="card-val ${r.dividas.total > 0 ? 'red' : 'green'}">${dinheiro(r.dividas.total)}</div></div>
  <div class="card"><div class="card-label">Reserva hoje</div>
    <div class="card-val">${dinheiro(r.reserva.reservaAtual)}</div></div>
</div>

${r.pontosDeAtencao.length ? `
<h2>Pontos de atenção — comece por aqui</h2>
${r.pontosDeAtencao.map(p => `
  <div class="atencao ${p.gravidade === 'alta' ? '' : 'media'}">
    <div class="atencao-t">${escapar(p.titulo)}</div>
    <div class="atencao-d">${escapar(p.detalhe)}</div>
  </div>`).join('')}` : ''}

<h2>Renda e custos</h2>
<div class="linha"><span>Renda líquida</span><b>${dinheiro(r.renda.liquida)}</b></div>
${r.renda.variavel > 0 ? `<div class="linha"><span>Parte variável da renda</span><b>${dinheiro(r.renda.variavel)}${r.renda.instavel ? ' (renda instável)' : ''}</b></div>` : ''}
${r.renda.conjuge > 0 ? `<div class="linha"><span>Renda do cônjuge</span><b>${dinheiro(r.renda.conjuge)}</b></div>` : ''}
<div class="linha"><span>Custo fixo</span><b>${dinheiro(r.custos.fixo)}</b></div>
<div class="linha"><span>Custo variável</span><b>${dinheiro(r.custos.variavel)}</b></div>
${r.custos.dependentes > 0 ? `<div class="linha"><span>Pessoas dependentes dessa renda</span><b>${r.custos.dependentes}</b></div>` : ''}

<h2>Dívidas</h2>
${r.dividas.quantidade ? `
<table>
  <thead><tr><th>Dívida</th><th class="num">Saldo</th><th class="num">Juros/mês</th><th class="num">Parcela</th></tr></thead>
  <tbody>
    ${r.dividas.itens.map(d => `
      <tr>
        <td>${escapar(d.nome)}</td>
        <td class="num">${dinheiro(d.saldo)}</td>
        <td class="num ${d.jurosMensal >= 0.05 ? 'red' : ''}">${(d.jurosMensal * 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%</td>
        <td class="num">${dinheiro(d.parcelaMinima)}</td>
      </tr>`).join('')}
    <tr><td><b>Total</b></td><td class="num"><b>${dinheiro(r.dividas.total)}</b></td>
      <td class="num"></td><td class="num"><b>${dinheiro(r.dividas.parcelas)}</b></td></tr>
  </tbody>
</table>` : '<div class="resposta"><span class="r">Sem dívidas informadas.</span></div>'}

${r.plano ? `
<h2>Simulação de quitação</h2>
<div class="linha"><span>Valor mensal disponível para dívida</span><b>${dinheiro(r.plano.bolaDeNeve.orcamentoMensal)}</b></div>
${r.plano.comparavel ? `
  <div class="linha"><span>Bola de neve</span><b>${r.plano.bolaDeNeve.meses} meses · ${dinheiro(r.plano.bolaDeNeve.totalJuros)} de juros</b></div>
  <div class="linha"><span>Avalanche</span><b>${r.plano.avalanche.meses} meses · ${dinheiro(r.plano.avalanche.totalJuros)} de juros</b></div>
  <div class="linha"><span>Diferença</span><b class="green">${dinheiro(Math.abs(r.plano.economiaAvalanche))} a favor da avalanche</b></div>
  <div class="resposta" style="margin-top:9px;"><span class="r">${escapar(r.plano.explicacao)}</span></div>`
  : `<div class="atencao"><div class="atencao-t">A dívida não fecha com o valor disponível</div>
       <div class="atencao-d">${escapar(r.plano.explicacao)}</div></div>`}
<div class="resposta" style="margin-top:7px;"><span class="p">Ordem sugerida (${r.plano.recomendado === 'avalanche' ? 'avalanche' : 'bola de neve'})</span>
  <span class="r">${(r.plano.recomendado === 'avalanche' ? r.plano.avalanche : r.plano.bolaDeNeve)
    .ordem.map(d => `${d.posicao}. ${escapar(d.nome)}`).join('  →  ')}</span></div>` : ''}

<h2>Reserva de emergência</h2>
<div class="linha"><span>Guardado hoje</span><b>${dinheiro(r.reserva.reservaAtual)}</b></div>
<div class="linha"><span>Cobre</span><b>${r.reserva.mesesCobertos.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} meses de custo fixo</b></div>
<div class="linha"><span>Meta mínima (${r.reserva.mesesMinimo} meses)</span><b>${dinheiro(r.reserva.metaMinima)}</b></div>
<div class="linha"><span>Meta ideal (${r.reserva.mesesIdeal} meses)</span><b>${dinheiro(r.reserva.metaIdeal)}</b></div>
<div class="linha"><span>Aporte mensal declarado</span><b>${dinheiro(r.reserva.aporteMensal)}</b></div>
<div class="linha"><span>Prazo para a meta mínima</span><b>${
  r.reserva.mesesParaMinima == null ? 'sem aporte definido'
  : r.reserva.mesesParaMinima === 0 ? 'já alcançada'
  : r.reserva.mesesParaMinima + ' meses'}</b></div>

<h2>O que a pessoa disse</h2>
<div class="resposta"><span class="p">Objetivo principal</span>
  <span class="r">${escapar(r.objetivo.principal) || '—'}</span></div>
${r.objetivo.prazoMeses ? `<div class="resposta"><span class="p">Prazo desejado</span>
  <span class="r">${r.objetivo.prazoMeses} meses</span></div>` : ''}
<div class="resposta"><span class="p">Maior dificuldade</span>
  <span class="r">${escapar(r.objetivo.maiorDificuldade) || '—'}</span></div>
<div class="resposta"><span class="p">O que já tentou</span>
  <span class="r">${escapar(r.objetivo.jaTentou) || '—'}</span></div>

<div class="rodape">
  Meu Balanço — Diagnóstico financeiro. Documento gerado automaticamente a partir do
  questionário preenchido pelo próprio cliente; os valores são declarados, não verificados.<br>
  Conteúdo de orçamento, dívidas, reserva e metas. <strong>Não constitui recomendação de
  investimento</strong> — recomendação de produto de investimento exige profissional
  registrado na CVM.
</div>`;
}
