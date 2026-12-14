// ── Interface do Raio-X da Fatura (/raio-x) ──────────────────────────────────
// Página PÚBLICA: funciona sem login. A leitura do arquivo e toda a análise
// acontecem aqui no navegador — nada de upload, nada de gravação.
//
// Sobre o bloqueio da prévia, sendo honesto: o relatório é calculado no
// navegador a partir do arquivo DA PRÓPRIA PESSOA, então o bloqueio é de
// interface. Não há nada nosso para vazar, e nenhum dado dela sobe. O que é
// protegido de verdade no servidor é o que fica GRAVADO (Firestore Rules).

import { gerarRaioX, fmtBR } from './lib/raiox.js';
import { BANCOS_SUPORTADOS } from './lib/bancos.js';
import { PRODUTOS, ACESSOS, SUPORTE, AVULSOS } from './config.js';
import { normalizar as normalizarAcessos, vazio as acessosVazios, abaVisivel } from './lib/entitlements.js';
import { pageView, verConteudo, iniciarCheckout } from './pixel.js';
import { lerFaturaPDF } from './lib/fatura-pdf.js';
import { escaparHtml as escapar } from './lib/html.js';

const el = (id) => document.getElementById(id);
const mostrar = (id, on = true) => el(id).classList.toggle('oculto', !on);
const dinheiro = (n) => 'R$ ' + fmtBR(n);

let relatorio = null;
let textoArquivo = null;
let nomeArquivo = null;
let bufferPDF = null;   // PDF escolhido, guardado só em memória para tentar de novo com a senha
// Modo avulso: a página /raiox/<link>/ só existe dentro da área de membros do
// produto "Raio-X da Fatura" da Cakto. Sem conta: o relatório completo vem
// liberado e nada fala com o Firebase. (O bloqueio da prévia é de interface
// de qualquer jeito — ver o comentário do topo.)
const AVULSO = document.body.dataset.modo === 'avulso';
let acessos = AVULSO ? { ...acessosVazios(), [ACESSOS.RAIO_X]: true } : acessosVazios();

// ── Chips de bancos suportados ───────────────────────────────────────────────
// XP entra pela leitura de PDF (fatura-pdf.js), não por dialeto de CSV.
el('chips-bancos').innerHTML = [...BANCOS_SUPORTADOS, 'XP', 'outros bancos']
  .map(b => `<span class="chip-banco">${b}</span>`).join('');

// ── Acessos (opcional: a página funciona sem login) ──────────────────────────
(async function carregarAcessos() {
  if (AVULSO) return;
  try {
    const user = await new Promise((resolve) => {
      const unsub = firebase.auth().onAuthStateChanged(u => { unsub(); resolve(u); });
    });
    if (!user || !user.email) return;
    mostrarBarraDoApp();
    const doc = await firebase.firestore().collection('entitlements').doc(user.email.toLowerCase()).get();
    if (doc.exists) acessos = normalizarAcessos(doc.data());
    document.body.setAttribute('data-acessos', Object.keys(acessos).filter(a => acessos[a]).join(' ') || 'nenhum');
    aplicarVitrineDaBarra();
    if (relatorio) renderizar(); // já tinha relatório na tela: destrava
  } catch (e) { /* sem login, segue na prévia */ }
})();

// ── Barra de abas do app ─────────────────────────────────────────────────────
// Logado, a pessoa veio do app: mostra a mesma barra de baixo, para ela voltar
// ao Balanço (ou a outra aba) sem procurar o caminho. Sem login, a página
// segue sendo a landing pública, só com o link "Ir para o app".
function mostrarBarraDoApp() {
  const nav = el('navbar');
  if (!nav) return;
  aplicarVitrineDaBarra();
  nav.classList.remove('oculto');
  document.body.classList.add('com-nav');
}

// Mesma regra do app: aba de produto fora de venda só aparece para quem comprou.
function aplicarVitrineDaBarra() {
  for (const [id, chave] of [['nav-metodo', 'metodo'], ['nav-diagnostico', 'diagnostico']]) {
    const a = el(id);
    if (a) a.classList.toggle('oculto', !abaVisivel(PRODUTOS[chave], acessos[chave] === true));
  }
}

if (!AVULSO) pageView();

// ── Leitura do arquivo ───────────────────────────────────────────────────────
const area = el('area-solta');
const input = el('arquivo');

area.addEventListener('click', () => input.click());
area.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); }
});
['dragenter', 'dragover'].forEach(ev => area.addEventListener(ev, (e) => {
  e.preventDefault(); area.classList.add('sobre');
}));
['dragleave', 'drop'].forEach(ev => area.addEventListener(ev, (e) => {
  e.preventDefault(); area.classList.remove('sobre');
}));
area.addEventListener('drop', (e) => {
  const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
  if (f) lerArquivo(f);
});
input.addEventListener('change', function () {
  const f = this.files && this.files[0];
  if (f) lerArquivo(f);
  this.value = '';
});

function erro(msg) {
  el('txt-erro').textContent = msg;
  mostrar('box-erro', true);
}

function lerArquivo(file) {
  mostrar('box-erro', false);
  if (file.size > 12 * 1024 * 1024) {
    erro('Esse arquivo tem mais de 12 MB. Faturas e extratos costumam ter poucos KB — confira se escolheu o arquivo certo.');
    return;
  }
  nomeArquivo = file.name;
  mostrar('box-senha', false);
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
    file.arrayBuffer()
      .then((buf) => { bufferPDF = buf; textoArquivo = null; lerPDF(); })
      .catch(() => erro('Não foi possível ler o arquivo. Tente escolher de novo.'));
    return;
  }
  bufferPDF = null;
  const leitor = new FileReader();
  leitor.onerror = () => erro('Não foi possível ler o arquivo. Tente escolher de novo.');
  leitor.onload = (e) => {
    textoArquivo = String(e.target.result || '');
    analisar();
  };
  // latin1 é o encoding mais comum em exportação de banco brasileiro; se o
  // conteúdo for UTF-8 válido, relemos com UTF-8 para não estragar acentos.
  leitor.readAsText(file, 'UTF-8');
}

// ── PDF ──────────────────────────────────────────────────────────────────────
// O pdf.js só é baixado (do próprio site) quando a pessoa escolhe um PDF.
async function lerPDF(senha) {
  mostrar('etapa-envio', false);
  mostrar('etapa-processando', true);
  let linhas;
  try {
    const { lerLinhasDoPDF } = await import('./pdf-leitor.js');
    linhas = await lerLinhasDoPDF(bufferPDF, { senha });
  } catch (e) {
    mostrar('etapa-processando', false);
    mostrar('etapa-envio', true);
    if (e && e.name === 'PdfComSenha') {
      mostrar('box-senha', true);
      mostrar('senha-erro', !!e.incorreta);
      const campo = el('senha-pdf');
      campo.value = '';
      campo.focus();
      return;
    }
    if (e && e.name === 'PdfSemTexto') {
      erro('Este PDF é uma imagem, sem texto (acontece com fatura escaneada, foto ou PDF "impresso" a partir de outro). ' +
        'Baixe a fatura original no app ou no site do banco, ou exporte em CSV ou OFX.');
      return;
    }
    erro('Não conseguimos abrir este PDF. Tente baixar a fatura de novo no banco, ou exporte em CSV ou OFX.');
    return;
  }
  mostrar('box-senha', false);
  const leitura = lerFaturaPDF(linhas, { anoPadrao: new Date().getFullYear() });
  analisar({ leitura });
}

el('box-senha').addEventListener('submit', (e) => {
  e.preventDefault();
  const senha = el('senha-pdf').value;
  el('senha-pdf').value = '';
  if (!senha || !bufferPDF) return;
  lerPDF(senha);
});

function analisar(opcoes = {}) {
  mostrar('etapa-envio', false);
  mostrar('etapa-mapa', false);
  mostrar('etapa-processando', true);

  // setTimeout só para o navegador pintar o "processando" antes do trabalho.
  setTimeout(() => {
    let r;
    try {
      r = gerarRaioX(textoArquivo, opcoes);
    } catch (e) {
      mostrar('etapa-processando', false);
      mostrar('etapa-envio', true);
      erro(opcoes.leitura
        ? 'Tivemos um problema para interpretar este PDF. Tente exportar a fatura em CSV ou OFX.'
        : 'Tivemos um problema para interpretar este arquivo. Se ele veio de um banco fora da lista, tente exportar em CSV ou OFX.');
      return;
    }

    mostrar('etapa-processando', false);

    if (!r.ok && r.precisaMapeamento) {
      montarMapeamento(r.leitura);
      mostrar('etapa-mapa', true);
      return;
    }
    if (!r.ok) {
      mostrar('etapa-envio', true);
      erro(r.mensagem || 'Não encontramos lançamentos neste arquivo.');
      return;
    }

    relatorio = r;
    renderizar();
    mostrar('etapa-resultado', true);
    window.scrollTo({ top: 0, behavior: 'smooth' });

    // Evento de Pixel: só dispara se o ID estiver configurado no js/config.js.
    //
    // NÃO mande `value` aqui. O valor da economia é DERIVADO DA FATURA DA
    // PESSOA — enviá-lo diria à Meta "esta pessoa tem R$ X/ano de gordura na
    // fatura", correlacionado ao IP e aos cookies dela. Isso contradiz
    // diretamente a promessa da página ("nada é enviado para servidor nenhum")
    // e passaria a valer sozinho no instante em que alguém preenchesse PIXEL.id.
    // O evento funciona como conversão sem nenhum parâmetro financeiro.
    verConteudo({ content_name: 'raio-x-previa' });
  }, 40);
}

// ── Mapeamento manual ────────────────────────────────────────────────────────
function montarMapeamento(leitura) {
  const cab = leitura.cabecalho || [];
  const amostra = leitura.amostra || [];

  el('tabela-amostra').innerHTML =
    '<thead><tr>' + cab.map((c, i) => `<th>${escapar(c || 'coluna ' + (i + 1))}</th>`).join('') + '</tr></thead>' +
    '<tbody>' + amostra.slice(0, 5).map(l =>
      '<tr>' + cab.map((_, i) => `<td>${escapar(l[i] ?? '')}</td>`).join('') + '</tr>').join('') + '</tbody>';

  const opcoes = (selecionado) => cab.map((c, i) =>
    `<option value="${i}" ${String(c) === String(selecionado) ? 'selected' : ''}>${escapar(c || 'coluna ' + (i + 1))}</option>`
  ).join('');

  const sug = leitura.sugestao || {};
  el('col-data').innerHTML = opcoes(sug.data);
  el('col-desc').innerHTML = opcoes(sug.descricao);
  el('col-valor').innerHTML = opcoes(sug.valor);
}

el('btn-mapa').addEventListener('click', () => {
  analisar({
    mapa: {
      data: Number(el('col-data').value),
      descricao: Number(el('col-desc').value),
      valor: Number(el('col-valor').value),
    },
    inverterSinal: el('inverter-sinal').checked,
  });
});

// ── Renderização do resultado ────────────────────────────────────────────────
const BANCOS_FEMININOS = new Set(['XP', 'Caixa']);

function renderizar() {
  const r = relatorio;
  const p = r.previa;
  const temAcesso = acessos[ACESSOS.RAIO_X] === true;

  el('res-titulo').textContent = r.economia.temAchado
    ? 'Encontramos dinheiro vazando'
    : 'Sua fatura está enxuta';

  el('res-sub').textContent =
    `${p.transacoes} lançamentos` +
    (p.banco ? ` ${BANCOS_FEMININOS.has(p.banco) ? 'da' : 'do'} ${p.banco}` : '') +
    (p.periodo ? `, em ${p.periodo}.` : '.');

  // Leitura de PDF é nova: pede retorno, sem pedir o arquivo.
  const notaPdf = el('res-nota-pdf');
  if (notaPdf) {
    const ehPdf = r.resumo.formato === 'pdf';
    notaPdf.textContent = ehPdf
      ? `A leitura de PDF é nova. Faltou algum lançamento ou veio algum errado? Conte para a gente em ${SUPORTE.email}, ` +
        'dizendo o banco e o que faltou. Não precisa mandar a fatura.'
      : '';
    notaPdf.classList.toggle('oculto', !ehPdf);
  }

  el('res-anual').textContent = dinheiro(r.economia.anual);
  el('res-mensal').textContent = r.economia.temAchado
    ? `${dinheiro(r.economia.mensal)} por mês. Estimativa conservadora — o teto é ${dinheiro(r.economia.potencialMaximoMensal)}/mês.`
    : 'Não achamos assinaturas esquecidas nem juros no período.';

  el('res-numeros').innerHTML = [
    bloco('ti-repeat', 'Assinaturas', dinheiro(p.assinaturas.totalMensal) + '/mês',
      `${p.assinaturas.quantidade} ${p.assinaturas.quantidade === 1 ? 'cobrança' : 'cobranças'} · ${dinheiro(p.assinaturas.totalAnual)}/ano`),
    bloco('ti-credit-card', 'Parcelas a vencer', dinheiro(p.parcelas.faltaPagarTotal),
      `${p.parcelas.quantidade} ${p.parcelas.quantidade === 1 ? 'compra' : 'compras'} · ${dinheiro(p.parcelas.totalMensal)}/mês`),
    bloco('ti-percentage', 'Juros e tarifas', dinheiro(p.encargos.total),
      p.encargos.quantidade ? `${p.encargos.quantidade} ${p.encargos.quantidade === 1 ? 'cobrança' : 'cobranças'} · ${dinheiro(p.encargos.projecaoAnual)}/ano se repetir` : 'nada no período'),
  ].join('');

  if (r.assinaturas.aviso) {
    el('txt-aviso-meses').textContent = r.assinaturas.aviso;
    mostrar('box-aviso-meses', true);
  } else {
    mostrar('box-aviso-meses', false);
  }

  if (temAcesso) {
    el('res-completo').innerHTML = montarRelatorioCompleto(r);
    mostrar('res-completo', true);
    mostrar('res-tranca', false);
  } else {
    el('res-tranca').innerHTML = montarTranca(r);
    mostrar('res-tranca', true);
    mostrar('res-completo', false);
    // Os botões são links de verdade (abrem o checkout numa aba nova); aqui só
    // avisamos o Pixel de qual oferta a pessoa escolheu.
    const btnRaiox = el('btn-comprar-raiox');
    if (btnRaiox) btnRaiox.addEventListener('click', () => {
      iniciarCheckout({ content_name: 'raio-x-avulso', value: AVULSOS.raio_x.preco, currency: 'BRL' });
    });
    const btnCompleto = el('btn-comprar-completo');
    if (btnCompleto) btnCompleto.addEventListener('click', () => {
      iniciarCheckout({ content_name: 'meu-balanco-completo', value: PRODUTOS.raio_x.preco, currency: 'BRL' });
    });
  }

  // Salvar a análise inteira: só no relatório completo (a prévia não tem detalhe).
  mostrar('acoes-relatorio', temAcesso);

  // Importar para o app: só quem tem o app liberado.
  mostrar('btn-importar', acessos[ACESSOS.APP_BASICO] === true);

  // Avulso: quem quer isso todo mês, sem reenviar arquivo, é cliente do app.
  if (el('upsell-app')) mostrar('upsell-app', true);

  desenharCard(r.card);

  // Avulso: a revisão mensal (js/revisao-ui.js, carregado só nessa página) guarda o resumo do mês.
  if (AVULSO) document.dispatchEvent(new CustomEvent('raiox:resultado', { detail: r }));
}

const bloco = (icone, rot, val, sub) => `
  <div class="num">
    <div class="num-rot"><i class="ti ${icone}"></i> ${rot}</div>
    <div class="num-val">${val}</div>
    <div class="num-sub">${sub}</div>
  </div>`;

// ── Lista de cortes ──────────────────────────────────────────────────────────
// O que dá para cortar, item por item, com uma caixinha para marcar "vou
// cortar" e a soma do que foi marcado. Só no relatório completo: o card de
// compartilhar continua só com totais, sem nomes.
const COMO_CORTAR = {
  juros: 'Some pagando a fatura inteira.',
  multa: 'Some pagando em dia.',
  iof: 'Diminui sem compra internacional, saque e crédito parcelado.',
  tarifa: 'Reveja o pacote de serviços com o banco.',
  anuidade: 'Peça isenção ao banco: muitos dão.',
  'seguro-embutido': 'Dá para cancelar no app do banco.',
};

function montarListaCortes(r) {
  const meses = Math.max(1, r.resumo.qtdMeses || 1);
  const itens = [
    ...r.assinaturas.itens.map(i => ({
      nome: i.estabelecimento, nota: 'Assinatura ou cobrança que se repete. Cancele se não usa.', mensal: i.valorMensal,
    })),
    ...r.encargos.grupos.map(g => ({
      nome: g.rotulo, nota: COMO_CORTAR[g.grupo] || g.explicacao, mensal: Math.round(g.total / meses * 100) / 100,
    })),
  ].filter(i => i.mensal > 0);
  if (!itens.length) return '';

  return secao('ti-checklist', 'Sua lista de cortes',
    `<p class="mini apagado" style="margin-bottom:6px;">Marque o que você vai cortar. Só você sabe o que usa.</p>` +
    itens.map((i, n) => `
      <label class="linha corte-item" for="corte-${n}">
        <input type="checkbox" id="corte-${n}" class="corte-check" data-mensal="${i.mensal}">
        <div class="linha-info">
          <div class="linha-nome">${escapar(i.nome)}</div>
          <div class="linha-meta">${escapar(i.nota)}</div>
        </div>
        <div class="linha-val">${dinheiro(i.mensal)}<small>${dinheiro(i.mensal * 12)}/ano</small></div>
      </label>`).join(''),
    `<span id="corte-total">Marque os itens para somar quanto você economiza.</span>` +
    `<br>Parcelas não entram: a compra já foi feita. O que vale é não abrir novas.`);
}

function atualizarCortes() {
  const marcados = [...document.querySelectorAll('.corte-check:checked')];
  const mensal = marcados.reduce((s, c) => s + Number(c.dataset.mensal || 0), 0);
  const alvo = el('corte-total');
  if (!alvo) return;
  alvo.innerHTML = marcados.length
    ? `Cortando o que você marcou: <strong class="verde">${dinheiro(mensal)}/mês</strong>, ` +
      `<strong class="verde">${dinheiro(mensal * 12)} por ano</strong>.`
    : 'Marque os itens para somar quanto você economiza.';
}
el('res-completo').addEventListener('change', (e) => {
  if (e.target && e.target.classList && e.target.classList.contains('corte-check')) atualizarCortes();
});

function montarRelatorioCompleto(r) {
  const partes = [];

  const cortes = montarListaCortes(r);
  if (cortes) partes.push(cortes);

  if (r.assinaturas.itens.length) {
    partes.push(secao('ti-repeat', 'Assinaturas e cobranças recorrentes',
      r.assinaturas.itens.map(i => `
        <div class="linha">
          <div class="linha-info">
            <div class="linha-nome">${escapar(i.estabelecimento)}
              <span class="selo selo-${i.confianca}">${i.confianca === 'alta' ? 'confirmada' : 'provável'}</span>
            </div>
            <div class="linha-meta">${escapar(i.motivo)}</div>
          </div>
          <div class="linha-val vermelho">${dinheiro(i.valorMensal)}<small>${dinheiro(i.valorAnual)}/ano</small></div>
        </div>`).join(''),
      `Total: <strong class="vermelho">${dinheiro(r.assinaturas.totalMensal)}/mês</strong> — ${dinheiro(r.assinaturas.totalAnual)} por ano.`));
  }

  if (r.parcelas.itens.length) {
    partes.push(secao('ti-credit-card', 'Compras parceladas',
      r.parcelas.itens.map(i => `
        <div class="linha">
          <div class="linha-info">
            <div class="linha-nome">${escapar(i.descricao)}</div>
            <div class="linha-meta">parcela ${i.parcelaAtual} de ${i.totalParcelas} · faltam ${i.parcelasRestantes} ${i.parcelasRestantes === 1 ? 'parcela' : 'parcelas'}</div>
          </div>
          <div class="linha-val">${dinheiro(i.faltaPagar)}<small>${dinheiro(i.valorParcela)}/mês</small></div>
        </div>`).join(''),
      `Ainda vão sair do seu bolso <strong>${dinheiro(r.parcelas.faltaPagarTotal)}</strong>` +
      (r.parcelas.maiorPrazoMeses ? `, a última parcela em ${r.parcelas.maiorPrazoMeses} ${r.parcelas.maiorPrazoMeses === 1 ? 'mês' : 'meses'}.` : '.')));
  }

  if (r.encargos.grupos.length) {
    partes.push(secao('ti-percentage', 'Juros, IOF, encargos e tarifas',
      r.encargos.grupos.map(g => `
        <div class="linha">
          <div class="linha-info">
            <div class="linha-nome">${escapar(g.rotulo)}</div>
            <div class="linha-meta">${escapar(g.explicacao)}</div>
          </div>
          <div class="linha-val vermelho">${dinheiro(g.total)}<small>${g.quantidade}×</small></div>
        </div>`).join(''),
      `<strong class="vermelho">${dinheiro(r.encargos.total)}</strong> em dinheiro que não comprou nada. ` +
      `Repetindo todo mês, são ${dinheiro(r.encargos.projecaoAnual)} por ano.`));
  }

  if (r.categorias.length) {
    const maior = r.categorias[0].total || 1;
    partes.push(secao('ti-chart-donut', 'Para onde o dinheiro foi',
      r.categorias.map(c => `
        <div class="linha">
          <div class="linha-info">
            <div class="linha-nome">${escapar(c.categoria)}</div>
            <div class="barra-cat"><span style="width:${Math.round(c.total / maior * 100)}%"></span></div>
          </div>
          <div class="linha-val">${dinheiro(c.total)}<small>${c.quantidade}×</small></div>
        </div>`).join('')));
  }

  if (r.estabelecimentos.length) {
    partes.push(secao('ti-building-store', 'Onde você mais gastou',
      r.estabelecimentos.map(e => `
        <div class="linha">
          <div class="linha-info">
            <div class="linha-nome">${escapar(e.estabelecimento)}</div>
            <div class="linha-meta">${e.quantidade} ${e.quantidade === 1 ? 'compra' : 'compras'}</div>
          </div>
          <div class="linha-val">${dinheiro(e.total)}</div>
        </div>`).join('')));
  }

  partes.push(secao('ti-scissors', 'De onde sai o corte',
    r.economia.componentes.map(c => `
      <div class="linha">
        <div class="linha-info">
          <div class="linha-nome">${escapar(c.rotulo)}</div>
          <div class="linha-meta">${escapar(c.nota)}</div>
        </div>
        <div class="linha-val verde">${dinheiro(c.valorConsiderado)}<small>de ${dinheiro(c.valorEncontrado)}</small></div>
      </div>`).join(''),
    `Somando, <strong class="verde">${dinheiro(r.economia.mensal)}/mês</strong> — ${dinheiro(r.economia.anual)} por ano.`));

  return partes.join('');
}

const secao = (icone, titulo, corpo, pe) => `
  <section style="margin-top:22px;">
    <h2><i class="ti ${icone}"></i> ${titulo}</h2>
    <div class="card">${corpo}${pe ? `<div class="mini apagado" style="margin-top:12px;padding-top:11px;border-top:1px solid var(--border);">${pe}</div>` : ''}</div>
  </section>`;

function montarTranca(r) {
  // Duas ofertas: o Raio-X avulso (o próximo passo natural de quem veio testar)
  // e o Completo, para quem quer também o app. O que cada uma faz fica escrito
  // aqui, antes do botão, para a pessoa saber o que está comprando.
  const raiox = AVULSOS.raio_x;
  const completo = PRODUTOS.raio_x; // o Completo: é ele que libera o Raio-X dentro do app
  return `
  <div class="trancado">
    <div class="trancado-conteudo" aria-hidden="true">
      <div class="linha"><div class="linha-info"><div class="linha-nome">Assinatura exemplo</div>
        <div class="linha-meta">cobrado em 3 meses com valor parecido</div></div>
        <div class="linha-val">R$ 00,00</div></div>
      <div class="linha"><div class="linha-info"><div class="linha-nome">Compra parcelada exemplo</div>
        <div class="linha-meta">parcela 3 de 10</div></div><div class="linha-val">R$ 000,00</div></div>
      <div class="linha"><div class="linha-info"><div class="linha-nome">Juros</div>
        <div class="linha-meta">cobrado quando a fatura não é paga inteira</div></div>
        <div class="linha-val">R$ 00,00</div></div>
    </div>
    <div class="trancado-capa">
      <i class="ti ti-lock" aria-hidden="true"></i>
      <div class="t">O relatório completo tem ${r.previa.itensNoRelatorioCompleto} itens detalhados</div>
      <div class="s">Você viu os totais. A versão paga mostra <strong>quais</strong> são e <strong>quanto</strong> custa cada um.</div>
    </div>
  </div>

  <div class="oferta-raiox">
    <h3>O que você destrava com o Raio-X da Fatura</h3>
    <ul>
      <li><i class="ti ti-check" aria-hidden="true"></i><span>O nome e o valor de cada assinatura, parcela, juro e tarifa da sua fatura</span></li>
      <li><i class="ti ti-check" aria-hidden="true"></i><span>Uma lista de cortes para marcar, com a soma do que você economiza por mês e por ano</span></li>
      <li><i class="ti ti-check" aria-hidden="true"></i><span>Todo mês, a revisão compara com o mês anterior e mostra se os seus cortes aconteceram</span></li>
      <li><i class="ti ti-check" aria-hidden="true"></i><span>A evolução mês a mês e um teto para cada categoria</span></li>
      <li><i class="ti ti-check" aria-hidden="true"></i><span>Seis meses de aulas curtas, uma nova a cada 30 dias</span></li>
      <li><i class="ti ti-check" aria-hidden="true"></i><span>O relatório completo em PDF, para guardar</span></li>
    </ul>
    <a class="btn btn-primario btn-bloco" id="btn-comprar-raiox" href="${raiox.checkoutUrl}" target="_blank" rel="noopener">
      <i class="ti ti-lock-open" aria-hidden="true"></i> Destravar o Raio-X por ${raiox.precoLabel}</a>
    <div class="mini apagado oferta-nota">Pagamento único, sem mensalidade e com 7 dias de garantia.
      <a href="${raiox.pagina}" target="_blank" rel="noopener">Ver os detalhes</a>.</div>

    <div class="oferta-ou">
      <div class="mini"><strong>Quer também controlar o mês inteiro?</strong> O Meu Balanço Completo traz o Raio-X, o app
        (conta, cartão, Pix e dinheiro) e o Método 30 dias.</div>
      <a class="btn btn-bloco" id="btn-comprar-completo" href="${completo.checkoutUrl}" target="_blank" rel="noopener">
        Meu Balanço Completo por ${completo.precoLabel}</a>
      <div class="mini apagado oferta-nota"><a href="/completo/" target="_blank" rel="noopener">Ver tudo o que vem no Completo</a>.</div>
    </div>

    <div class="mini apagado oferta-nota">Já comprou o Raio-X? Ele abre pelo link da sua área de membros.
      Tem o Completo? <a href="/">Entre com o e-mail da compra</a> e volte aqui.</div>
  </div>`;
}

// ── Card de compartilhamento (canvas → PNG) ──────────────────────────────────
// Desenhado à mão no canvas de propósito: garante que SÓ o que está no objeto
// `card` entra na imagem. Nenhum dado sensível tem como escapar para cá.
function desenharCard(card) {
  const cv = el('card-canvas');
  const ctx = cv.getContext('2d');
  const L = cv.width, A = cv.height;

  const grad = ctx.createLinearGradient(0, 0, L, A);
  grad.addColorStop(0, '#0f1f1a');
  grad.addColorStop(1, '#0d0d0d');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, L, A);

  ctx.strokeStyle = 'rgba(29,158,117,0.35)';
  ctx.lineWidth = 3;
  ctx.strokeRect(1.5, 1.5, L - 3, A - 3);

  const centro = L / 2;
  ctx.textAlign = 'center';

  ctx.fillStyle = '#1D9E75';
  ctx.font = '600 30px "DM Sans", sans-serif';
  ctx.fillText('Meu Balanço', centro, 86);

  ctx.fillStyle = '#f0f0f0';
  ctx.font = '600 46px "DM Sans", sans-serif';
  ctx.fillText(card.titulo, centro, 156);

  ctx.fillStyle = '#888';
  ctx.font = '400 24px "DM Sans", sans-serif';
  ctx.fillText(card.rodape, centro, 198);

  // Destaque
  ctx.fillStyle = 'rgba(29,158,117,0.1)';
  arredondado(ctx, 50, 250, L - 100, 190, 22);
  ctx.fill();
  ctx.strokeStyle = 'rgba(29,158,117,0.45)';
  ctx.lineWidth = 2;
  arredondado(ctx, 50, 250, L - 100, 190, 22);
  ctx.stroke();

  ctx.fillStyle = '#1D9E75';
  ctx.font = '500 21px "DM Sans", sans-serif';
  ctx.fillText('ENCONTREI POR ANO', centro, 303);
  ctx.fillStyle = '#f0f0f0';
  ctx.font = '600 72px "DM Mono", monospace';
  ctx.fillText('R$ ' + fmtBR(card.destaqueValor), centro, 386);

  // Linhas
  let y = 510;
  ctx.textAlign = 'left';
  for (const linha of card.linhas) {
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    arredondado(ctx, 50, y - 38, L - 100, 62, 14);
    ctx.fill();

    ctx.fillStyle = '#aaa';
    ctx.font = '400 25px "DM Sans", sans-serif';
    ctx.fillText(linha.rotulo, 76, y);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#D85A30';
    ctx.font = '500 27px "DM Mono", monospace';
    ctx.fillText('R$ ' + fmtBR(linha.valor) + linha.sufixo, L - 76, y);
    ctx.textAlign = 'left';
    y += 82;
  }

  ctx.textAlign = 'center';
  ctx.fillStyle = '#555';
  ctx.font = '400 22px "DM Sans", sans-serif';
  ctx.fillText('Faça o seu em', centro, A - 92);
  ctx.fillStyle = '#1D9E75';
  ctx.font = '500 25px "DM Sans", sans-serif';
  ctx.fillText(card.marca, centro, A - 58);
}

function arredondado(ctx, x, y, l, a, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + l, y, x + l, y + a, r);
  ctx.arcTo(x + l, y + a, x, y + a, r);
  ctx.arcTo(x, y + a, x, y, r);
  ctx.arcTo(x, y, x + l, y, r);
  ctx.closePath();
}

function cardParaBlob() {
  return new Promise(res => el('card-canvas').toBlob(res, 'image/png'));
}

el('btn-baixar-card').addEventListener('click', async () => {
  const blob = await cardParaBlob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = 'meu-raio-x.png';
  document.body.appendChild(a); a.click();
  setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 1000);
});

el('btn-compartilhar').addEventListener('click', async () => {
  const blob = await cardParaBlob();
  const file = new File([blob], 'meu-raio-x.png', { type: 'image/png' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'Meu Raio-X da Fatura' });
      return;
    } catch (e) { /* cancelou: cai no download */ }
  }
  el('btn-baixar-card').click();
});

// ── Relatório completo em PDF ────────────────────────────────────────────────
// Usa a impressão do navegador ("Salvar como PDF" no computador e no Android;
// no iPhone, compartilhar → salvar em Arquivos). O CSS de impressão da página
// deixa só a análise, em fundo claro. Fica no aparelho: nada é enviado.
el('btn-salvar-relatorio').addEventListener('click', () => {
  if (!relatorio) return;
  const tituloAntes = document.title;
  const periodo = relatorio.previa && relatorio.previa.periodo ? ` - ${relatorio.previa.periodo}` : '';
  document.title = `Raio-X da Fatura${periodo}`; // vira o nome sugerido do arquivo
  document.querySelectorAll('#res-completo details').forEach(d => { d.open = true; });
  window.print();
  setTimeout(() => { document.title = tituloAntes; }, 1500);
});

// ── Outras ações ─────────────────────────────────────────────────────────────
el('btn-outro').addEventListener('click', () => {
  relatorio = null; textoArquivo = null; bufferPDF = null;
  mostrar('box-senha', false);
  // Se a pessoa clicou em importar e voltou atrás, o pacote pendente não pode
  // ficar para trás na aba com os lançamentos dela em texto claro.
  try { sessionStorage.removeItem('mbImportarPendente'); } catch (e) {}
  mostrar('etapa-resultado', false);
  mostrar('etapa-envio', true);
  if (AVULSO) document.dispatchEvent(new Event('raiox:limpo'));
  window.scrollTo({ top: 0 });
});

// Importar para o Meu Balanço: passa as transações pelo sessionStorage e o app
// abre a tela de prévia de importação. Não vai pela URL (dado sensível em query
// string acaba em histórico e em log de servidor).
el('btn-importar').addEventListener('click', () => {
  if (!relatorio) return;
  try {
    sessionStorage.setItem('mbImportarPendente', JSON.stringify({
      origem: 'raio-x',
      nomeArquivo,
      banco: relatorio.resumo.banco,
      transacoes: relatorio.transacoes,
      em: Date.now(),
    }));
    location.href = '/?importar=1';
  } catch (e) {
    alert('Não conseguimos preparar a importação neste navegador. Tente pelo próprio app, em Importar extrato.');
  }
});


// Exposto SÓ em modo emulador, para os testes E2E. Em produção isso ficaria
// pendurado no window com o relatório inteiro, o que não é furo de privacidade
// (é o dado da própria pessoa) mas entrega de bandeja a quem conseguisse rodar
// script na página — justo o que a política de CSP tenta impedir.
if (window.MB_EMU) {
  window.MB_RAIOX = { get relatorio() { return relatorio; }, get acessos() { return acessos; } };
}
