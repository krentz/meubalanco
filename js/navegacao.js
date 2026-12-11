// ── Navegação por abas ───────────────────────────────────────────────────────
// Mostra/esconde as views e liga/desliga as abas conforme os acessos.
// Abas de produto não comprado NÃO desaparecem: viram convite de compra. Se
// sumissem, quem comprou e teve problema de liberação ficaria sem pista do que
// fazer — e a aba visível é também uma vitrine.

import { PRODUTOS, ACESSOS } from './config.js';
import { escaparHtml } from './lib/html.js';
import { abaVisivel } from './lib/entitlements.js';

const el = (id) => document.getElementById(id);
let viewAtual = 'balanco';

document.body.classList.add('com-nav');

export function abrirView(nome) {
  document.querySelectorAll('.view').forEach(v => v.classList.remove('ativa'));
  const alvo = el('view-' + nome);
  if (alvo) alvo.classList.add('ativa');

  document.querySelectorAll('.navbar button[data-view]').forEach(b =>
    b.classList.toggle('ativa', b.dataset.view === nome));

  viewAtual = nome;
  window.scrollTo({ top: 0 });
  window.dispatchEvent(new CustomEvent('mb:view', { detail: { view: nome } }));
}

window.mbAbrirView = abrirView;
window.mbViewAtual = () => viewAtual;

document.querySelectorAll('.navbar button').forEach(btn => {
  btn.addEventListener('click', () => {
    if (btn.dataset.view) { abrirView(btn.dataset.view); return; }
    if (btn.dataset.acao === 'importar') { window.mbAbrirImportacao && window.mbAbrirImportacao(); return; }
    if (btn.dataset.acao === 'raiox') { window.location.href = '/raio-x/'; }
  });
});

// ── Tela de venda para quem não comprou aquele produto ──────────────────────
export function telaDeVenda(chaveProduto, { icone = 'ti-lock', textoExtra = '' } = {}) {
  const p = PRODUTOS[chaveProduto];
  if (!p) return '';
  const temLink = !!p.checkoutUrl;
  return `
    <div class="venda">
      <i class="ti ${icone}" aria-hidden="true"></i>
      <h3>${escaparHtml(p.nome)}</h3>
      <p>${escaparHtml(p.chamada)}${textoExtra ? ' ' + escaparHtml(textoExtra) : ''}</p>
      ${temLink
        ? `<a class="btn-ok btn-ok-entrada" style="display:inline-block;text-decoration:none;padding:12px 22px;"
              href="${escaparHtml(p.checkoutUrl)}" target="_blank" rel="noopener"
              data-compra="${chaveProduto}">Conhecer por ${escaparHtml(p.precoLabel)}</a>`
        : `<div style="font-size:12px;color:var(--text3);line-height:1.6;">
             Link de compra ainda não configurado.<br>
             Preencha <code>PRODUTOS.${chaveProduto}.checkoutUrl</code> em <code>js/config.js</code>.</div>`}
      <div style="font-size:11.5px;color:var(--text3);margin-top:14px;">
        Já comprou com outro e-mail? Fale com o suporte.
      </div>
    </div>`;
}

// ── Vitrine: abas de produto fora de venda ──────────────────────────────────
// Produto com `ativo: false` no config tem a aba escondida para quem não
// comprou. Quem tem o acesso continua vendo. Começa escondida já no carregamento
// para não piscar antes de os acessos chegarem.
const ABAS_DE_PRODUTO = { 'nav-metodo': 'metodo', 'nav-diagnostico': 'diagnostico' };

function aplicarVitrine(acessos = {}) {
  for (const [idBotao, chave] of Object.entries(ABAS_DE_PRODUTO)) {
    const botao = el(idBotao);
    if (!botao) continue;
    const visivel = abaVisivel(PRODUTOS[chave], acessos[chave] === true);
    botao.classList.toggle('oculto', !visivel);
    if (!visivel && viewAtual === chave) abrirView('balanco');
  }
}

aplicarVitrine(window.MB_ACESSOS || {});

// ── Reage aos acessos ───────────────────────────────────────────────────────
// A aba do Raio-X aparece sempre (é a porta de entrada, e a página é pública).
// A do admin só para admin.
window.addEventListener('mb:acessos', (e) => {
  const { admin, acessos } = e.detail || {};
  aplicarVitrine(acessos || {});
  if (admin && !el('nav-admin')) {
    const b = document.createElement('button');
    b.id = 'nav-admin';
    b.innerHTML = '<i class="ti ti-shield-check" aria-hidden="true"></i> Admin';
    b.addEventListener('click', () => { window.location.href = '/admin/'; });
    el('navbar').appendChild(b);
  }
});

// ── Abrir uma aba pelo endereço ─────────────────────────────────────────────
// A barra da página do Raio-X (/raio-x/) volta para cá com ?aba=metodo,
// ?aba=diagnostico ou ?abrir=importar. Depois de abrir, limpa o endereço para
// um recarregar não repetir a ação.
(function abrirPeloEndereco() {
  const params = new URLSearchParams(window.location.search);
  const aba = params.get('aba');
  const abrir = params.get('abrir');
  if (!aba && !abrir) return;
  window.history.replaceState(null, '', window.location.pathname + window.location.hash);
  if (aba && ['balanco', 'metodo', 'diagnostico'].includes(aba)) abrirView(aba);
  if (abrir === 'importar') {
    // A importação depende dos acessos: espera o login decidir.
    window.addEventListener('mb:acessos', function abrirImportacao(e) {
      if (!e.detail || !e.detail.user) return;
      window.removeEventListener('mb:acessos', abrirImportacao);
      if (window.mbAbrirImportacao) window.mbAbrirImportacao();
    });
  }
})();
