// ── Interface de importação de extrato/fatura dentro do app ──────────────────
// Reaproveita o leitor e o preparador: js/lib/extrato.js e js/lib/importar.js.
// Nada é gravado antes da pessoa confirmar a prévia.

import { prepararImportacao, aplicarImportacao, resumirImportacao } from './lib/importar.js';
import { parseChaveMes } from './lib/migracao.js';
import { ACESSOS } from './config.js';
import { telaDeVenda } from './navegacao.js';
import { escaparHtml as escapar } from './lib/html.js';
import { lerFaturaPDF } from './lib/fatura-pdf.js';

const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

const el = (id) => document.getElementById(id);
const mostrar = (id, on) => el(id) && el(id).classList.toggle('oculto', !on);
const dinheiro = (n) => 'R$ ' + (Math.round((n || 0) * 100) / 100)
  .toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

let textoArquivo = null;
let preparado = null;
let opcoesLeitura = {};
let bufferPDF = null;      // PDF escolhido, só em memória, para tentar de novo com a senha
let transacoesPDF = null;  // lançamentos já lidos do PDF (o PDF não passa pelo leitor de texto)

/** Lê do localStorage tudo que já existe, mês a mês. */
function dadosExistentes() {
  const out = {};
  for (const k of Object.keys(localStorage)) {
    if (!parseChaveMes(k)) continue;
    try {
      const v = JSON.parse(localStorage.getItem(k) || '[]');
      if (Array.isArray(v)) out[k] = v;
    } catch (e) { /* chave corrompida: ignora */ }
  }
  return out;
}

function regrasUsuario() {
  try { return JSON.parse(localStorage.getItem('mbCategoriaRegras') || '[]'); }
  catch (e) { return []; }
}

const rotuloMes = (chave) => {
  const m = parseChaveMes(chave);
  return m ? `${MESES[m.mes]} de ${m.ano}` : chave;
};

// ── Abertura ────────────────────────────────────────────────────────────────
window.mbAbrirImportacao = function () {
  if (window.MB_ACESSOS && window.MB_ACESSOS[ACESSOS.APP_BASICO] !== true) {
    // Sem o app liberado não há onde importar. Mostra o convite em vez de
    // abrir um fluxo que terminaria em erro das Rules.
    el('view-balanco').insertAdjacentHTML('afterbegin',
      `<div class="caixa" id="imp-venda">${telaDeVenda('app_basico', { icone: 'ti-file-import' })}</div>`);
    return;
  }
  reiniciar();
  el('ov-imp').classList.add('open');
};

function reiniciar() {
  textoArquivo = null; preparado = null; opcoesLeitura = {};
  bufferPDF = null; transacoesPDF = null;
  mostrar('imp-senha', false);
  mostrar('imp-passo-arquivo', true);
  mostrar('imp-passo-mapa', false);
  mostrar('imp-passo-previa', false);
  mostrar('imp-btns-fechar', true);
  mostrar('imp-erro', false);
}

function fechar() {
  el('ov-imp').classList.remove('open');
  reiniciar();
}

el('imp-fechar').addEventListener('click', fechar);
el('imp-cancelar').addEventListener('click', fechar);

function erro(msg) {
  el('imp-erro-txt').textContent = msg;
  mostrar('imp-erro', true);
}

// ── Escolha do arquivo ──────────────────────────────────────────────────────
el('imp-arquivo').addEventListener('change', function () {
  const f = this.files && this.files[0];
  this.value = '';
  if (f) tratarArquivo(f);
});

// Arrastar e soltar o arquivo na área (como no Raio-X). Soltar fora da área,
// com a janela de importação aberta, não deixa o navegador abrir o arquivo.
const area = el('imp-area');
['dragenter', 'dragover'].forEach(ev => area.addEventListener(ev, (e) => {
  e.preventDefault(); area.classList.add('sobre');
}));
['dragleave', 'drop'].forEach(ev => area.addEventListener(ev, (e) => {
  e.preventDefault(); area.classList.remove('sobre');
}));
area.addEventListener('drop', (e) => {
  const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
  if (f) tratarArquivo(f);
});
['dragover', 'drop'].forEach(ev => el('ov-imp').addEventListener(ev, (e) => e.preventDefault()));

function tratarArquivo(f) {
  mostrar('imp-erro', false);
  if (f.size > 12 * 1024 * 1024) {
    erro('Arquivo maior que 12 MB. Confira se escolheu o extrato certo.');
    return;
  }
  mostrar('imp-senha', false);
  if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) {
    f.arrayBuffer()
      .then((buf) => { bufferPDF = buf; textoArquivo = null; transacoesPDF = null; lerPDF(); })
      .catch(() => erro('Não foi possível ler o arquivo.'));
    return;
  }
  bufferPDF = null; transacoesPDF = null;
  const leitor = new FileReader();
  leitor.onerror = () => erro('Não foi possível ler o arquivo.');
  leitor.onload = (e) => { textoArquivo = String(e.target.result || ''); processar(); };
  leitor.readAsText(f, 'UTF-8');
}

// ── PDF (mesmo leitor do Raio-X; o pdf.js só é baixado quando precisa) ──────
async function lerPDF(senha) {
  mostrar('imp-erro', false);
  let linhas;
  try {
    const { lerLinhasDoPDF } = await import('./pdf-leitor.js');
    linhas = await lerLinhasDoPDF(bufferPDF, { senha });
  } catch (e) {
    if (e && e.name === 'PdfComSenha') {
      mostrar('imp-senha', true);
      mostrar('imp-senha-erro', !!e.incorreta);
      el('imp-senha-pdf').value = '';
      el('imp-senha-pdf').focus();
      return;
    }
    mostrar('imp-senha', false);
    if (e && e.name === 'PdfSemTexto') {
      erro('Este PDF é uma imagem, sem texto (fatura escaneada, foto ou PDF "impresso" a partir de outro). ' +
        'Use a fatura original do banco, ou exporte em CSV ou OFX.');
      return;
    }
    erro('Não conseguimos abrir este PDF. Baixe a fatura de novo no banco, ou exporte em CSV ou OFX.');
    return;
  }
  mostrar('imp-senha', false);
  const leitura = lerFaturaPDF(linhas, { anoPadrao: new Date().getFullYear() });
  if (!leitura.ok) { erro(leitura.mensagem); return; }
  transacoesPDF = leitura.transacoes;
  processar();
}

el('imp-senha').addEventListener('submit', (e) => {
  e.preventDefault();
  const senha = el('imp-senha-pdf').value;
  el('imp-senha-pdf').value = '';
  if (!senha || !bufferPDF) return;
  lerPDF(senha);
});

function processar() {
  const p = prepararImportacao(textoArquivo, {
    ...opcoesLeitura,
    transacoes: transacoesPDF,
    dadosExistentes: dadosExistentes(),
    regrasUsuario: regrasUsuario(),
    projetarParcelas: el('imp-parcelas').checked,
  });

  if (!p.ok && p.precisaMapeamento) {
    montarMapa(p.leitura);
    mostrar('imp-passo-arquivo', false);
    mostrar('imp-passo-mapa', true);
    mostrar('imp-btns-fechar', false);
    return;
  }
  if (!p.ok) { erro(p.mensagem || 'Não encontramos lançamentos neste arquivo.'); return; }

  preparado = p;
  montarPrevia(p);
  mostrar('imp-passo-arquivo', false);
  mostrar('imp-passo-mapa', false);
  mostrar('imp-passo-previa', true);
  mostrar('imp-btns-fechar', false);
}

function montarMapa(leitura) {
  const cab = leitura.cabecalho || [];
  const opcoes = (sel) => cab.map((c, i) =>
    `<option value="${i}" ${String(c) === String(sel) ? 'selected' : ''}>${escapar(c || 'coluna ' + (i + 1))}</option>`).join('');
  const sug = leitura.sugestao || {};
  el('imp-col-data').innerHTML = opcoes(sug.data);
  el('imp-col-desc').innerHTML = opcoes(sug.descricao);
  el('imp-col-valor').innerHTML = opcoes(sug.valor);
}

el('imp-btn-mapa').addEventListener('click', () => {
  opcoesLeitura = {
    mapa: {
      data: Number(el('imp-col-data').value),
      descricao: Number(el('imp-col-desc').value),
      valor: Number(el('imp-col-valor').value),
    },
    inverterSinal: el('imp-inverter').checked,
  };
  processar();
});

el('imp-parcelas').addEventListener('change', () => { if (textoArquivo || transacoesPDF) processar(); });

// ── Prévia ──────────────────────────────────────────────────────────────────
function montarPrevia(p) {
  el('imp-resumo').innerHTML =
    (p.banco ? `<strong>${escapar(p.banco)}</strong> — ` : '') +
    escapar(resumirImportacao(p)) +
    (p.totalDuplicados
      ? `<br><span style="font-size:11.5px;color:var(--text3);">Repetidos são identificados pelo código do banco ou por data, valor e descrição iguais.</span>`
      : '');

  const comNovos = p.meses.filter(m => m.novos.length);
  if (!comNovos.length) {
    el('imp-meses').innerHTML =
      '<div style="font-size:13px;color:var(--text2);padding:9px 0;">Tudo que está neste arquivo já consta no app. Nada para importar.</div>';
    el('imp-confirmar').disabled = true;
    return;
  }
  el('imp-confirmar').disabled = false;

  el('imp-meses').innerHTML = comNovos.map(m => {
    const total = m.novos.reduce((s, l) => s + (l.tipo === 's' ? l.valor : 0), 0);
    const futuras = m.novos.filter(l => l.fonte === 'importacao-parcela').length;
    return `
    <div class="imp-mes">
      <div class="imp-mes-topo">
        <input type="checkbox" class="imp-chk" value="${m.chave}" checked>
        <div class="imp-mes-nome">${rotuloMes(m.chave)}</div>
        <div class="imp-mes-cont">${m.novos.length} ${m.novos.length === 1 ? 'novo' : 'novos'}${futuras ? ` · ${futuras} parcela${futuras > 1 ? 's' : ''} futura${futuras > 1 ? 's' : ''}` : ''}</div>
      </div>
      <div class="imp-lista">
        ${m.novos.slice(0, 40).map(l => `
          <div class="imp-lanc">
            <span>${l.tipo === 's' ? '−' : '+'} ${escapar(l.descricao)}</span>
            <span>${dinheiro(l.valor)}</span>
          </div>`).join('')}
        ${m.novos.length > 40 ? `<div class="imp-lanc"><span>e mais ${m.novos.length - 40}...</span><span></span></div>` : ''}
      </div>
      <div style="font-size:11.5px;color:var(--text3);margin-top:7px;">
        Saídas somadas: ${dinheiro(total)}
      </div>
    </div>`;
  }).join('');
}

// ── Confirmação ─────────────────────────────────────────────────────────────
el('imp-confirmar').addEventListener('click', () => {
  if (!preparado) return;
  const selecionados = [...document.querySelectorAll('.imp-chk:checked')].map(c => c.value);
  if (!selecionados.length) { erro('Escolha pelo menos um mês.'); return; }

  const existentes = dadosExistentes();
  const { porMes, adicionados, mesesAfetados } = aplicarImportacao(preparado, existentes, selecionados);

  // lsSet grava local e espelha na nuvem (quando há acesso de gravação).
  for (const [chave, lista] of Object.entries(porMes)) {
    window.lsSet(chave, JSON.stringify(lista));
  }

  fechar();
  if (typeof window.render === 'function') window.render();
  anunciar(`${adicionados} ${adicionados === 1 ? 'lançamento importado' : 'lançamentos importados'} em ${mesesAfetados.length} ${mesesAfetados.length === 1 ? 'mês' : 'meses'}.`);
});

/** Aviso discreto no topo, em vez de alert(). */
function anunciar(msg) {
  let box = el('mb-aviso');
  if (!box) {
    box = document.createElement('div');
    box.id = 'mb-aviso';
    box.setAttribute('role', 'status');
    box.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:92px;z-index:40;' +
      'background:var(--green);color:#fff;padding:11px 18px;border-radius:22px;font-size:13px;' +
      'box-shadow:0 6px 22px rgba(0,0,0,.45);max-width:90vw;text-align:center;';
    document.body.appendChild(box);
  }
  box.textContent = msg;
  box.style.display = 'block';
  clearTimeout(anunciar._t);
  anunciar._t = setTimeout(() => { box.style.display = 'none'; }, 4200);
}
window.mbAnunciar = anunciar;

// ── Importação vinda do Raio-X ──────────────────────────────────────────────
// A página /raio-x coloca as transações no sessionStorage e manda para /?importar=1.
(function importacaoVindaDoRaioX() {
  if (!new URLSearchParams(location.search).has('importar')) return;

  // Apaga ANTES de interpretar. Se o parse falhar, ou se o conteúdo não servir,
  // os lançamentos da pessoa não podem continuar em texto claro na aba —
  // e antes havia dois `return` que saíam sem limpar.
  let bruto = null;
  try {
    bruto = sessionStorage.getItem('mbImportarPendente');
    sessionStorage.removeItem('mbImportarPendente');
  } catch (e) { return; }
  if (!bruto) return;

  let pendente;
  try { pendente = JSON.parse(bruto); } catch (e) { return; }
  if (!pendente || !Array.isArray(pendente.transacoes) || !pendente.transacoes.length) return;

  // Espera o acesso ser confirmado: sem app_basico não há onde importar.
  (window.mbEsperarAcesso ? window.mbEsperarAcesso() : Promise.resolve(null)).then((r) => {
    if (!r || r.acessos[ACESSOS.APP_BASICO] !== true) return;
    // reiniciar() ANTES de preparar: ela zera `preparado`, e chamá-la depois
    // apagaria justamente o que acabamos de montar.
    reiniciar();
    preparado = prepararImportacao(null, {
      transacoes: pendente.transacoes,
      banco: pendente.banco,
      dadosExistentes: dadosExistentes(),
      regrasUsuario: regrasUsuario(),
      projetarParcelas: true,
    });
    if (!preparado.ok) return;
    montarPrevia(preparado);
    mostrar('imp-passo-arquivo', false);
    mostrar('imp-passo-previa', true);
    mostrar('imp-btns-fechar', false);
    el('ov-imp').classList.add('open');
    history.replaceState(null, '', '/');
  });
})();


