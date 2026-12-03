// ── Interface do Diagnóstico com especialista ────────────────────────────────
// Questionário + resumo em PDF. O PDF é gerado no cliente pela impressão
// nativa do aparelho — mesma técnica que o app já usa no relatório mensal,
// sem biblioteca e sem servidor.
//
// Não há passo de agendamento enquanto AGENDAMENTO.url estiver vazio.

import {
  CAMPOS, STATUS, diagnosticoInicial, validarDiagnostico, resumirDiagnostico,
  proximoStatus, rotuloStatus, agendamentoLigado,
} from './lib/diagnostico.js';
import { criarSync } from './lib/sync-doc.js';
import { ACESSOS, AGENDAMENTO, SUPORTE } from './config.js';
import { telaDeVenda } from './navegacao.js';
import { montarPDF } from './lib/pdf-diagnostico.js';
import { escaparHtml as escapar } from './lib/html.js';

const el = (id) => document.getElementById(id);
const view = el('view-diagnostico');

const dinheiro = (n) => 'R$ ' + (Math.round((+n || 0) * 100) / 100)
  .toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });


let diag = diagnosticoInicial();
let temAcesso = false;
let usuario = null;

const sync = criarSync({
  firestore: firebase.firestore(),
  chaveLocal: 'mbDiagnostico',
  caminho: (uid) => `users/${uid}/diagnosticos/principal`,
  aoAtualizar: (d) => { diag = { ...diagnosticoInicial(), ...d }; renderizar(); },
});

async function salvar() {
  if (!diag.criadoEm) diag.criadoEm = new Date().toISOString();
  // Identificação vai gravada no próprio documento: a área admin lista por
  // grupo de coleção e não tem como resolver uid → e-mail sozinha.
  if (usuario) {
    diag.email = (usuario.email || '').toLowerCase();
    diag.nome = usuario.displayName || '';
  }
  await sync.salvar(diag);
}

// ── Render ──────────────────────────────────────────────────────────────────
function renderizar() {
  if (!temAcesso) {
    view.innerHTML = telaDeVenda('diagnostico', { icone: 'ti-stethoscope',
      textoExtra: 'Você preenche um questionário, o app monta um resumo completo da sua situação e o especialista chega na conversa já sabendo tudo.' });
    return;
  }

  const val = validarDiagnostico(diag);
  const st = STATUS[diag.status] || STATUS.rascunho;

  view.innerHTML = `
    <div class="sec">
      <div class="sec-titulo"><i class="ti ti-stethoscope"></i> Diagnóstico com especialista</div>

      <div class="caixa" style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
        <div>
          <div style="font-size:12.5px;color:var(--text2);margin-bottom:5px;">Situação</div>
          <span class="status-selo ${st.classe}"><i class="ti ti-point-filled"></i> ${escapar(st.rotulo)}</span>
        </div>
        <div style="text-align:right;">
          <div style="font-size:11.5px;color:var(--text3);">Questionário</div>
          <div style="font-size:17px;font-weight:600;font-family:var(--mono);color:${val.ok ? 'var(--green)' : 'var(--amber)'};">
            ${Math.round(val.completude * 100)}%</div>
        </div>
      </div>

      ${diag.status === 'rascunho' ? `
        <div style="font-size:13px;color:var(--text2);margin-bottom:16px;line-height:1.6;">
          Responda com calma e com números reais. Tudo fica salvo automaticamente e
          é com isso que o especialista vai trabalhar — chute aqui vira conselho errado lá.
        </div>` : ''}

      <div id="diag-form"></div>

      <div class="sec" id="diag-resumo"></div>

      <div class="acoes" style="display:flex;gap:9px;flex-wrap:wrap;margin-top:18px;">
        <button class="btn-ok btn-ok-entrada" id="diag-enviar" style="flex:1;min-width:160px;"
          ${val.ok ? '' : 'disabled'}>
          <i class="ti ti-send"></i> ${diag.status === 'rascunho' ? 'Enviar questionário' : 'Atualizar respostas'}
        </button>
        <button class="btn-cancel" id="diag-pdf" style="flex:1;min-width:160px;"
          ${val.ok ? '' : 'disabled'}>
          <i class="ti ti-file-text"></i> Gerar PDF
        </button>
      </div>
      ${!val.ok ? `<div style="font-size:11.5px;color:var(--amber);margin-top:9px;">
        Faltam ${val.camposFaltando} ${val.camposFaltando === 1 ? 'campo obrigatório' : 'campos obrigatórios'}.</div>` : ''}

      ${agendamentoLigado() && diag.status !== 'rascunho' ? `
        <a class="btn-ok btn-ok-entrada" href="${escapar(AGENDAMENTO.url)}" target="_blank" rel="noopener"
           style="display:block;text-align:center;text-decoration:none;margin-top:12px;padding:12px;">
          <i class="ti ti-calendar-plus"></i> Agendar a conversa</a>` : ''}

      ${diag.status !== 'rascunho' ? `
        <div style="font-size:12px;color:var(--text3);margin-top:14px;line-height:1.6;">
          Recebemos suas respostas. Vamos entrar em contato pelo e-mail da sua conta.
          Dúvidas: ${escapar(SUPORTE.email)}
        </div>` : ''}
    </div>`;

  montarFormulario();
  montarResumo();

  el('diag-enviar').addEventListener('click', enviar);
  el('diag-pdf').addEventListener('click', gerarPDF);
}

function montarFormulario() {
  const alvo = el('diag-form');
  const r = diag.respostas || {};

  alvo.innerHTML = CAMPOS.map(secao => `
    <div class="caixa">
      <div class="caixa-rot">${escapar(secao.secao)}</div>
      ${secao.campos.map(c => `
        <div class="campo">
          <label for="d-${c.id}">${escapar(c.rotulo)}${c.obrigatorio ? ' <span style="color:var(--red)">*</span>' : ''}</label>
          ${c.tipo === 'longo'
            ? `<textarea id="d-${c.id}" data-campo="${c.id}" placeholder="">${escapar(r[c.id] || '')}</textarea>`
            : `<input id="d-${c.id}" data-campo="${c.id}"
                 type="${c.tipo === 'numero' ? 'number' : 'text'}"
                 ${c.tipo === 'numero' ? 'min="0" step="0.01" placeholder="0,00"' : ''}
                 value="${escapar(r[c.id] ?? '')}">`}
          ${c.dica ? `<div class="campo-dica">${escapar(c.dica)}</div>` : ''}
        </div>`).join('')}
    </div>`).join('') + `
    <div class="caixa">
      <div class="caixa-rot">Dívidas</div>
      <div style="font-size:12px;color:var(--text3);margin-bottom:11px;">
        Liste tudo que você deve hoje. Se não souber a taxa exata, consulte a fatura ou o contrato —
        esse número é o que mais muda o plano.
      </div>
      <div id="diag-dividas">
        ${(diag.dividas || []).map((d, i) => `
          <div class="divida-item" data-divida="${i}">
            <div style="display:flex;gap:8px;align-items:center;margin-bottom:8px;">
              <input type="text" class="dd-nome" value="${escapar(d.nome || '')}" placeholder="Ex.: Cartão Nubank"
                style="flex:1;background:var(--bg2);border:1px solid var(--border2);color:var(--text);border-radius:8px;padding:8px;font-size:13px;font-family:inherit;">
              <button class="btn-x" data-remover="${i}" aria-label="Remover dívida"><i class="ti ti-trash"></i></button>
            </div>
            <div class="divida-grade">
              <div><label style="font-size:11px;color:var(--text3);">Saldo devedor</label>
                <input type="number" class="dd-saldo" value="${d.saldo ?? ''}" min="0" step="0.01" placeholder="0,00"
                  style="width:100%;background:var(--bg2);border:1px solid var(--border2);color:var(--text);border-radius:8px;padding:8px;font-size:13px;font-family:inherit;"></div>
              <div><label style="font-size:11px;color:var(--text3);">Juros ao mês (%)</label>
                <input type="number" class="dd-juros" value="${d.jurosMensalPct ?? ''}" min="0" step="0.01" placeholder="0,00"
                  style="width:100%;background:var(--bg2);border:1px solid var(--border2);color:var(--text);border-radius:8px;padding:8px;font-size:13px;font-family:inherit;"></div>
              <div style="grid-column:1/-1;"><label style="font-size:11px;color:var(--text3);">Parcela mensal</label>
                <input type="number" class="dd-parcela" value="${d.parcelaMinima ?? ''}" min="0" step="0.01" placeholder="0,00"
                  style="width:100%;background:var(--bg2);border:1px solid var(--border2);color:var(--text);border-radius:8px;padding:8px;font-size:13px;font-family:inherit;"></div>
            </div>
          </div>`).join('')}
      </div>
      <button class="btn-cancel" id="diag-add-divida" style="width:100%;padding:10px;font-size:13px;">
        <i class="ti ti-plus"></i> Adicionar dívida
      </button>
      ${!(diag.dividas || []).length
        ? '<div style="font-size:11.5px;color:var(--text3);margin-top:9px;">Sem dívidas? Deixe em branco — é uma ótima notícia.</div>' : ''}
    </div>`;

  // Campos simples
  alvo.querySelectorAll('[data-campo]').forEach(inp => {
    inp.addEventListener('change', async (e) => {
      const campo = e.target.dataset.campo;
      const def = CAMPOS.flatMap(s => s.campos).find(c => c.id === campo);
      const v = def && def.tipo === 'numero'
        ? (e.target.value === '' ? '' : parseFloat(e.target.value))
        : e.target.value;
      diag = { ...diag, respostas: { ...(diag.respostas || {}), [campo]: v } };
      await salvar();
      // Só re-renderiza o que depende dos números, para não perder o foco.
      montarResumo();
      atualizarBotoes();
    });
  });

  // Dívidas
  el('diag-add-divida').addEventListener('click', async () => {
    diag = { ...diag, dividas: [...(diag.dividas || []), { nome: '', saldo: '', jurosMensalPct: '', parcelaMinima: '' }] };
    await salvar();
    renderizar();
  });

  alvo.querySelectorAll('[data-remover]').forEach(b => b.addEventListener('click', async () => {
    const i = Number(b.dataset.remover);
    diag = { ...diag, dividas: (diag.dividas || []).filter((_, x) => x !== i) };
    await salvar();
    renderizar();
  }));

  alvo.querySelectorAll('[data-divida]').forEach(item => {
    const i = Number(item.dataset.divida);
    const atualiza = async () => {
      const novas = [...(diag.dividas || [])];
      novas[i] = {
        nome: item.querySelector('.dd-nome').value,
        saldo: item.querySelector('.dd-saldo').value === '' ? '' : parseFloat(item.querySelector('.dd-saldo').value),
        jurosMensalPct: item.querySelector('.dd-juros').value === '' ? '' : parseFloat(item.querySelector('.dd-juros').value),
        parcelaMinima: item.querySelector('.dd-parcela').value === '' ? '' : parseFloat(item.querySelector('.dd-parcela').value),
      };
      diag = { ...diag, dividas: novas };
      await salvar();
      montarResumo();
      atualizarBotoes();
    };
    item.querySelectorAll('input').forEach(inp => inp.addEventListener('change', atualiza));
  });
}

function atualizarBotoes() {
  const val = validarDiagnostico(diag);
  if (el('diag-enviar')) el('diag-enviar').disabled = !val.ok;
  if (el('diag-pdf')) el('diag-pdf').disabled = !val.ok;
}

function montarResumo() {
  const alvo = el('diag-resumo');
  if (!alvo) return;
  const val = validarDiagnostico(diag);
  if (!val.ok) {
    alvo.innerHTML = `
      <div class="caixa">
        <div class="caixa-rot">Seu retrato</div>
        <div style="font-size:13px;color:var(--text2);">
          Complete os campos obrigatórios e o retrato aparece aqui — o mesmo que vai no PDF do especialista.
        </div>
      </div>`;
    return;
  }

  const r = resumirDiagnostico(diag);
  const linha = (rot, val2, cor = '') =>
    `<div class="res-linha"><span class="res-rot">${rot}</span><span class="res-val ${cor}">${val2}</span></div>`;

  alvo.innerHTML = `
    <div class="caixa" style="border-color:var(--green-border);">
      <div class="caixa-rot" style="color:var(--green)"><i class="ti ti-report-medical"></i> Seu retrato</div>
      ${linha('Renda total', dinheiro(r.renda.total), 'verde')}
      ${linha('Custo total', dinheiro(r.custos.total), 'vermelho')}
      ${r.dividas.quantidade ? linha('Parcelas de dívida', dinheiro(r.dividas.parcelas), 'vermelho') : ''}
      ${linha('Sobra no mês', dinheiro(r.sobra), r.sobra >= 0 ? 'verde' : 'vermelho')}
      ${r.comprometido != null ? linha('Renda comprometida', Math.round(r.comprometido * 100) + '%',
        r.comprometido > 0.8 ? 'vermelho' : 'verde') : ''}
      ${r.dividas.quantidade ? linha('Dívida total', dinheiro(r.dividas.total), 'vermelho') : ''}
      ${linha('Reserva cobre', `${r.reserva.mesesCobertos.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} ${r.reserva.mesesCobertos === 1 ? 'mês' : 'meses'}`)}
      ${linha(`Meta de reserva (${r.reserva.mesesMinimo} meses)`, dinheiro(r.reserva.metaMinima))}
    </div>

    ${r.pontosDeAtencao.length ? `
      <div class="caixa">
        <div class="caixa-rot"><i class="ti ti-alert-triangle"></i> Pontos de atenção</div>
        ${r.pontosDeAtencao.map(p => `
          <div style="padding:9px 0;border-bottom:1px solid var(--border);">
            <div style="font-size:13.5px;font-weight:600;color:${p.gravidade === 'alta' ? 'var(--red)' : 'var(--amber)'};">
              ${escapar(p.titulo)}</div>
            <div style="font-size:12.5px;color:var(--text2);margin-top:3px;line-height:1.5;">${escapar(p.detalhe)}</div>
          </div>`).join('')}
      </div>` : ''}`;
}

// ── Envio ───────────────────────────────────────────────────────────────────
async function enviar() {
  const val = validarDiagnostico(diag);
  if (!val.ok) return;
  if (diag.status === 'rascunho') {
    diag = { ...diag, status: proximoStatus('rascunho'), enviadoEm: new Date().toISOString() };
  }
  diag = { ...diag, atualizadoRespostasEm: new Date().toISOString() };
  await salvar();
  renderizar();
  if (window.mbAnunciar) window.mbAnunciar('Questionário enviado. Vamos entrar em contato pelo e-mail da sua conta.');
}

// ── PDF ─────────────────────────────────────────────────────────────────────
function gerarPDF() {
  const val = validarDiagnostico(diag);
  if (!val.ok) return;
  const resumo = resumirDiagnostico(diag);
  const area = el('print-area');
  area.innerHTML = montarPDF({
    resumo,
    respostas: diag.respostas || {},
    identificacao: {
      nome: (usuario && usuario.displayName) || '',
      email: (usuario && usuario.email) || '',
    },
    geradoEm: new Date(),
  });
  area.style.display = 'block';
  setTimeout(() => {
    window.print();
    setTimeout(() => { area.style.display = 'none'; area.innerHTML = ''; }, 500);
  }, 100);
}

// ── Acesso ──────────────────────────────────────────────────────────────────
window.addEventListener('mb:acessos', async (e) => {
  const d = e.detail || {};
  temAcesso = !!(d.acessos && d.acessos[ACESSOS.DIAGNOSTICO]);
  usuario = d.user || null;
  if (temAcesso && d.user) {
    const carregado = await sync.conectar(d.user.uid);
    if (carregado) diag = { ...diagnosticoInicial(), ...carregado };
  } else {
    sync.desconectar();
    diag = diagnosticoInicial();
  }
  renderizar();
});

renderizar();
window.MB_DIAGNOSTICO = { get diag() { return diag; }, renderizar };
