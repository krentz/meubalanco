// ── Área administrativa ──────────────────────────────────────────────────────
// Lista os diagnósticos comprados e gera o PDF de cada um.
//
// A lista vem de uma consulta por grupo de coleção em `diagnosticos`, que as
// Firestore Rules liberam SÓ para o e-mail de admin. Esconder a aba não é
// proteção: quem abrir /admin sem ser admin recebe erro de permissão do
// servidor, não uma tela vazia.

import { ADMINS } from './config.js';
import { resumirDiagnostico, STATUS, rotuloStatus } from './lib/diagnostico.js';
import { montarPDF } from './lib/pdf-diagnostico.js';
import { escaparHtml as escapar } from './lib/html.js';

const el = (id) => document.getElementById(id);
const mostrar = (id, on) => el(id).classList.toggle('oculto', !on);
const dinheiro = (n) => 'R$ ' + (Math.round((+n || 0) * 100) / 100)
  .toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });


let registros = [];
let filtro = 'todos';

firebase.auth().onAuthStateChanged(async (user) => {
  const email = user && user.email ? user.email.toLowerCase() : null;
  const verificado = user ? (user.emailVerified || (user.providerData || []).every(p => p.providerId !== 'password')) : false;

  if (!email || !ADMINS.includes(email) || !verificado) {
    mostrar('admin-carregando', false);
    mostrar('admin-negado', true);
    return;
  }

  try {
    await carregar();
    mostrar('admin-carregando', false);
    mostrar('admin-conteudo', true);
    renderizar();
  } catch (e) {
    // Rules recusaram: é isso que acontece com quem não é admin de verdade.
    el('admin-carregando').innerHTML =
      '<div class="aviso erro"><i class="ti ti-alert-triangle"></i><div>' +
      'Não foi possível carregar os diagnósticos: ' + escapar(e.code || e.message) +
      '</div></div>';
  }
});

async function carregar() {
  const snap = await firebase.firestore()
    .collectionGroup('diagnosticos')
    .get();

  registros = snap.docs.map(d => {
    // users/{uid}/diagnosticos/{id}
    const uid = d.ref.path.split('/')[1];
    const dados = d.data() || {};
    return {
      id: d.id, uid, caminho: d.ref.path, dados,
      status: dados.status || 'rascunho',
      criadoEm: dados.criadoEm || null,
      enviadoEm: dados.enviadoEm || null,
    };
  }).sort((a, b) => String(b.enviadoEm || b.criadoEm || '').localeCompare(String(a.enviadoEm || a.criadoEm || '')));
}

el('admin-filtros').addEventListener('click', (e) => {
  const b = e.target.closest('.filtro');
  if (!b) return;
  filtro = b.dataset.filtro;
  document.querySelectorAll('.filtro').forEach(x => x.classList.toggle('ativo', x === b));
  renderizar();
});

function renderizar() {
  const lista = filtro === 'todos' ? registros : registros.filter(r => r.status === filtro);

  const enviados = registros.filter(r => r.status === 'enviado').length;
  el('admin-resumo').textContent =
    `${registros.length} ${registros.length === 1 ? 'diagnóstico' : 'diagnósticos'} no total` +
    (enviados ? ` · ${enviados} aguardando sua análise.` : '.');

  if (!lista.length) {
    el('admin-lista').innerHTML =
      '<div class="card" style="color:var(--text2);font-size:14px;">Nada aqui com este filtro.</div>';
    return;
  }

  el('admin-lista').innerHTML = lista.map((r, i) => {
    let resumo = null;
    try { resumo = resumirDiagnostico(r.dados); } catch (e) { /* dado incompleto */ }
    const st = STATUS[r.status] || STATUS.rascunho;
    const graves = resumo ? resumo.pontosDeAtencao.filter(p => p.gravidade === 'alta') : [];

    return `
      <div class="diag">
        <div class="diag-topo">
          <div class="diag-id">
            <div class="diag-email">${escapar(r.dados.email || r.uid)}</div>
            <div class="diag-meta">
              ${r.enviadoEm ? 'Enviado em ' + new Date(r.enviadoEm).toLocaleDateString('pt-BR') : 'Ainda não enviado'}
              · ${escapar(r.uid.slice(0, 10))}…
            </div>
          </div>
          <span class="selo ${st.classe}">${escapar(st.rotulo)}</span>
        </div>

        ${resumo ? `
        <div class="diag-nums">
          <div class="dn"><div class="dn-r">Renda</div><div class="dn-v verde">${dinheiro(resumo.renda.total)}</div></div>
          <div class="dn"><div class="dn-r">Sobra</div>
            <div class="dn-v ${resumo.sobra >= 0 ? 'verde' : 'vermelho'}">${dinheiro(resumo.sobra)}</div></div>
          <div class="dn"><div class="dn-r">Dívida</div>
            <div class="dn-v ${resumo.dividas.total > 0 ? 'vermelho' : ''}">${dinheiro(resumo.dividas.total)}</div></div>
          <div class="dn"><div class="dn-r">Reserva</div><div class="dn-v">${dinheiro(resumo.reserva.reservaAtual)}</div></div>
        </div>
        ${graves.length ? `<div class="atencao-mini">
          <i class="ti ti-alert-triangle"></i> ${graves.map(p => escapar(p.titulo)).join(' · ')}
        </div>` : ''}` : '<div class="atencao-mini">Questionário incompleto.</div>'}

        <div class="diag-acoes">
          <button class="btn btn-azul" data-pdf="${i}" ${resumo ? '' : 'disabled'}>
            <i class="ti ti-file-text"></i> Baixar PDF</button>
          ${r.status !== 'concluido'
            ? `<button class="btn" data-concluir="${i}"><i class="ti ti-check"></i> Marcar como concluído</button>`
            : `<button class="btn" data-reabrir="${i}"><i class="ti ti-rotate"></i> Reabrir</button>`}
        </div>
      </div>`;
  }).join('');

  el('admin-lista').querySelectorAll('[data-pdf]').forEach(b =>
    b.addEventListener('click', () => gerarPDF(lista[Number(b.dataset.pdf)])));
  el('admin-lista').querySelectorAll('[data-concluir]').forEach(b =>
    b.addEventListener('click', () => mudarStatus(lista[Number(b.dataset.concluir)], 'concluido')));
  el('admin-lista').querySelectorAll('[data-reabrir]').forEach(b =>
    b.addEventListener('click', () => mudarStatus(lista[Number(b.dataset.reabrir)], 'enviado')));
}

async function mudarStatus(registro, status) {
  try {
    await firebase.firestore().doc(registro.caminho)
      .set({ status, atualizadoEm: Date.now() }, { merge: true });
    registro.status = status;
    registro.dados.status = status;
    renderizar();
  } catch (e) {
    alert('Não foi possível atualizar: ' + (e.code || e.message));
  }
}

function gerarPDF(registro) {
  const resumo = resumirDiagnostico(registro.dados);
  const area = el('print-area');
  area.innerHTML = montarPDF({
    resumo,
    respostas: registro.dados.respostas || {},
    identificacao: { nome: registro.dados.nome || '', email: registro.dados.email || registro.uid },
    geradoEm: new Date(),
  });
  area.style.display = 'block';
  setTimeout(() => {
    window.print();
    setTimeout(() => { area.style.display = 'none'; area.innerHTML = ''; }, 500);
  }, 100);
}

window.MB_ADMIN = { get registros() { return registros; }, carregar, renderizar };
