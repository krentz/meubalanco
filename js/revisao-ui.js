// ── Revisão mensal: interface (só na página do Raio-X avulso) ────────────────
// Escuta o resultado do Raio-X (evento 'raiox:resultado', disparado pelo
// raiox-ui.js só no modo avulso), guarda o resumo do mês neste navegador e
// mostra a comparação com o mês anterior, a evolução e o teto por categoria.
// Nada vai para servidor. A lógica fica em js/lib/revisao.js (testada).

import * as R from './lib/revisao.js';
import { fmtBR } from './lib/raiox.js';
import { escaparHtml as escapar } from './lib/html.js';
import { montarGuarda, pedirParaNaoApagar } from './guardar-aparelho.js';

const CHAVE = 'raioxMensal:v1'; // sem prefixo mb_: o app sincroniza mb_* com a nuvem
const el = (id) => document.getElementById(id);
const dinheiro = (n) => 'R$ ' + fmtBR(n);
const mesCurto = (mes) => {
  const r = R.rotuloMes(mes);
  return r ? r.replace(/^(\w{3})\w*/, '$1').replace(' de ', '/') : mes;
};

let estado = carregar();
let relatorio = null;
let mesAtual = null;
let gravou = true;

function carregar() {
  try { return R.normalizarEstado(JSON.parse(localStorage.getItem(CHAVE) || 'null')); } catch (e) { return R.estadoVazio(); }
}
function salvar() {
  try {
    localStorage.setItem(CHAVE, JSON.stringify(estado));
    gravou = true;
    pedirParaNaoApagar();
  } catch (e) {
    gravou = false;
  }
  return gravou;
}

// ── Antes do envio: o que já está guardado ───────────────────────────────────
function desenharInicio() {
  const alvo = el('revisao-inicio');
  if (!alvo) return;
  const h = estado.historico;
  alvo.innerHTML = h.length
    ? `<i class="ti ti-history" aria-hidden="true"></i><div>Seu histórico neste aparelho: <strong>${h.length} ${h.length === 1 ? 'mês' : 'meses'}</strong>
        (${h.length === 1 ? R.rotuloMes(h[0].mes) : `de ${R.rotuloMes(h[0].mes)} a ${R.rotuloMes(h[h.length - 1].mes)}`}).
        Passe a fatura nova para comparar com o mês anterior.</div>`
    : `<i class="ti ti-history" aria-hidden="true"></i><div>Depois da análise, o resumo do mês fica guardado neste aparelho.
        Na próxima fatura, a gente compara um mês com o outro e confere se os seus cortes aconteceram.</div>`;
  alvo.classList.remove('oculto');
}

// ── Depois do resultado: revisão do mês ──────────────────────────────────────
const variacao = (d, { bomQuandoCai = true } = {}) => {
  if (Math.abs(d) < 0.01) return '<span class="rv-igual">igual ao mês anterior</span>';
  const caiu = d < 0;
  const bom = bomQuandoCai ? caiu : !caiu;
  return `<span class="${bom ? 'rv-bom' : 'rv-ruim'}">${caiu ? '▼' : '▲'} ${dinheiro(Math.abs(d))} ${caiu ? 'a menos' : 'a mais'}</span>`;
};

const numero = (rot, valor, delta) => `
  <div class="rv-num">
    <div class="rv-rot">${rot}</div>
    <div class="rv-val">${valor}</div>
    <div class="rv-delta">${delta}</div>
  </div>`;

function blocoComparacao(atual, anterior, c) {
  const partes = [];
  partes.push(`<p class="rv-texto">Comparando com <strong>${R.rotuloMes(anterior.mes)}</strong>${anterior.mesesNoArquivo > 1
    ? ` (naquele arquivo eram ${anterior.mesesNoArquivo} meses, então os valores de lá são a média por mês)` : ''}.</p>`);
  partes.push(`<div class="rv-grade">
    ${numero('Assinaturas e recorrentes', dinheiro(atual.assinaturasMensal) + '/mês', variacao(c.assinaturas))}
    ${numero('Juros e tarifas', dinheiro(atual.encargosMensal) + '/mês', variacao(c.encargos))}
    ${numero('Parcelas a vencer', dinheiro(atual.parcelasFaltaPagar), variacao(c.parcelasFaltaPagar))}
    ${numero('Gasto no cartão', dinheiro(atual.gastoMensal) + '/mês', variacao(c.gasto))}
  </div>`);

  if (!(anterior.cortes || []).length) {
    partes.push(`<p class="rv-texto">Em ${R.rotuloMes(anterior.mes)} você não marcou nenhum corte. Marque agora na lista de cortes logo abaixo:
      no mês que vem a gente confere se aconteceram.</p>`);
  } else {
    const linhas = [
      ...c.cortesSumiram.map(x => `<li class="rv-feito"><i class="ti ti-circle-check" aria-hidden="true"></i>
        <span><strong>${escapar(x.nome)}</strong> sumiu da fatura${x.valorMensal ? `: ${dinheiro(x.valorMensal)} por mês a menos` : ''}.</span></li>`),
      ...c.cortesAinda.map(x => `<li class="rv-pendente"><i class="ti ti-alert-circle" aria-hidden="true"></i>
        <span><strong>${escapar(x.nome)}</strong> ainda foi cobrado (${dinheiro(x.valorMensal)}). Se o cancelamento já foi pedido, confira no app ou no site do serviço.</span></li>`),
    ];
    partes.push(`<h3>Os cortes que você marcou em ${R.rotuloMes(anterior.mes)}</h3><ul class="rv-lista">${linhas.join('')}</ul>`);
    if (c.economizadoComCortes > 0) {
      partes.push(`<p class="rv-texto rv-bom">Com o que sumiu, são <strong>${dinheiro(c.economizadoComCortes)} por mês</strong>,
        ${dinheiro(c.economizadoComCortes * 12)} em um ano.</p>`);
    }
  }

  if (c.novas.length) {
    partes.push(`<h3>Cobranças novas que se repetem</h3><ul class="rv-lista">${c.novas.map(n => `
      <li class="rv-novo"><i class="ti ti-plus" aria-hidden="true"></i><span><strong>${escapar(n.nome)}</strong>: ${dinheiro(n.valorMensal)}/mês.
        Não estava em ${R.rotuloMes(anterior.mes)}. Foi você que assinou?</span></li>`).join('')}</ul>`);
  }
  return partes.join('');
}

function blocoEvolucao() {
  const linhas = R.evolucao(estado);
  if (linhas.length < 2) return '';
  const temMedia = estado.historico.some(h => h.mesesNoArquivo > 1);
  return `
    <h3>Sua evolução</h3>
    <div class="rv-tabela-wrap"><table class="rv-tabela">
      <thead><tr><th scope="col">Mês</th><th scope="col">Recorrentes</th><th scope="col">Juros e tarifas</th><th scope="col">Parcelas</th><th scope="col">Gasto</th></tr></thead>
      <tbody>${linhas.map(l => {
        const h = estado.historico.find(x => x.mes === l.mes);
        return `<tr${l.mes === mesAtual ? ' class="rv-atual"' : ''}>
          <th scope="row">${mesCurto(l.mes)}${h && h.mesesNoArquivo > 1 ? '*' : ''}</th>
          <td>${fmtBR(l.assinaturasMensal)}</td><td>${fmtBR(l.encargosMensal)}</td>
          <td>${fmtBR(l.parcelasFaltaPagar)}</td><td>${fmtBR(l.gastoMensal)}</td></tr>`;
      }).join('')}</tbody>
    </table></div>
    <p class="rv-nota">Valores em reais. Recorrentes, juros e gasto são por mês; parcelas é o que ainda falta pagar.${temMedia ? ' * Média dos meses que vieram no arquivo.' : ''}</p>`;
}

const FORA_DO_TETO = new Set(['Renda', 'Transferências', 'Encargos', 'Outros']);

function blocoTetos(atual, aberto) {
  const cats = atual.categorias.filter(c => !FORA_DO_TETO.has(c.categoria) && c.mensal > 0).slice(0, 8);
  if (!cats.length) return '';
  const avaliados = new Map(R.avaliarTetos(cats, estado.tetos).map(a => [a.categoria, a]));
  const estourados = [...avaliados.values()].filter(a => a.estourou);
  return `
    <details class="rv-tetos" ${aberto || Object.keys(estado.tetos).length ? 'open' : ''}>
      <summary><i class="ti ti-target-arrow" aria-hidden="true"></i> Teto por categoria</summary>
      <p class="rv-texto">Defina até quanto quer gastar por mês em cada categoria. O teto fica guardado e vale para os próximos meses.</p>
      ${estourados.length ? `<p class="rv-texto rv-ruim">Passou do teto em ${R.rotuloMes(atual.mes)}: ${estourados.map(e => `${escapar(e.categoria)} (${dinheiro(e.diferenca)} acima)`).join(', ')}.</p>` : ''}
      ${cats.map(c => {
        const a = avaliados.get(c.categoria);
        const pct = a ? Math.min(100, Math.round(c.mensal / a.teto * 100)) : 0;
        return `<div class="rv-teto">
          <div class="rv-teto-topo">
            <label for="teto-${escapar(c.categoria)}">${escapar(c.categoria)}</label>
            <span>${dinheiro(c.mensal)}${atual.mesesNoArquivo > 1 ? ' por mês' : ''}</span>
          </div>
          <div class="rv-teto-linha">
            <span class="rv-teto-rot">Teto R$</span>
            <input type="number" inputmode="decimal" min="0" step="10" id="teto-${escapar(c.categoria)}"
              data-categoria="${escapar(c.categoria)}" class="rv-teto-input" value="${estado.tetos[c.categoria] || ''}" placeholder="sem teto">
            ${a ? `<span class="${a.estourou ? 'rv-ruim' : 'rv-bom'}">${a.estourou ? `${dinheiro(a.diferenca)} acima` : `sobrou ${dinheiro(-a.diferenca)}`}</span>` : ''}
          </div>
          ${a ? `<div class="rv-barra"><span class="${a.estourou ? 'estourou' : ''}" style="width:${pct}%"></span></div>` : ''}
        </div>`;
      }).join('')}
    </details>`;
}

function desenharRevisao() {
  const alvo = el('revisao-mes');
  if (!alvo || !mesAtual) return;
  const atual = estado.historico.find(h => h.mes === mesAtual);
  if (!atual) { alvo.innerHTML = ''; return; }
  const anterior = R.anteriorA(estado, mesAtual);
  const aberto = !!(alvo.querySelector('.rv-tetos') && alvo.querySelector('.rv-tetos').open);
  const c = anterior ? R.comparar(atual, anterior, { transacoes: relatorio && relatorio.transacoes }) : null;

  alvo.innerHTML = `
    <div class="card rv">
      <h2><i class="ti ti-calendar-stats" aria-hidden="true"></i> Revisão de ${R.rotuloMes(mesAtual)}</h2>
      ${gravou
        ? `<p class="rv-nota">O resumo deste mês ficou guardado neste aparelho: só os totais e os nomes das cobranças que se repetem. A fatura não fica guardada.</p>`
        : `<p class="rv-texto rv-ruim">Este navegador não está deixando guardar o histórico (aba anônima?). A análise funciona, mas o mês não fica guardado para comparar.</p>`}
      ${c ? blocoComparacao(atual, anterior, c)
        : `<p class="rv-texto">Este é o primeiro mês do seu histórico. Marque na lista de cortes logo abaixo o que você vai cortar.
            Quando a próxima fatura fechar, passe o arquivo aqui de novo: a gente compara os dois meses e confere se os cortes aconteceram.</p>`}
      ${blocoEvolucao()}
      ${blocoTetos(atual, aberto)}
    </div>`;
}

// Recoloca as marcações já feitas neste mês (quando a pessoa analisa o mesmo mês de novo).
function restaurarCortes() {
  const atual = estado.historico.find(h => h.mes === mesAtual);
  if (!atual || !atual.cortes.length) return;
  const marcados = new Set(atual.cortes);
  document.querySelectorAll('#res-completo .corte-check').forEach(cx => {
    if (marcados.has(nomeDoCorte(cx)) && !cx.checked) {
      cx.checked = true;
      cx.dispatchEvent(new Event('change', { bubbles: true }));
    }
  });
}
const nomeDoCorte = (cx) => {
  const n = cx.closest('.corte-item') && cx.closest('.corte-item').querySelector('.linha-nome');
  return n ? n.textContent.trim() : '';
};

document.addEventListener('raiox:resultado', (ev) => {
  relatorio = ev.detail;
  const resumo = R.resumoDoMes(relatorio);
  if (!resumo) return;
  mesAtual = resumo.mes;
  estado = R.registrar(carregar(), resumo);
  salvar();
  desenharRevisao();
  restaurarCortes();
  desenharInicio();
});

document.addEventListener('raiox:limpo', () => {
  relatorio = null; mesAtual = null;
  if (el('revisao-mes')) el('revisao-mes').innerHTML = '';
  desenharInicio();
});

document.addEventListener('change', (ev) => {
  const t = ev.target;
  if (!t || !mesAtual) return;
  if (t.classList && t.classList.contains('corte-check')) {
    const nomes = [...document.querySelectorAll('#res-completo .corte-check:checked')].map(nomeDoCorte);
    estado = R.marcarCortes(carregar(), mesAtual, nomes);
    salvar();
  } else if (t.classList && t.classList.contains('rv-teto-input')) {
    estado = R.definirTeto(carregar(), t.dataset.categoria, Number(String(t.value).replace(',', '.')) || 0);
    salvar();
    // Redesenha depois que o foco já foi para o próximo campo, e devolve o foco a ele.
    setTimeout(() => {
      const a = document.activeElement;
      const ativo = a && a.classList && a.classList.contains('rv-teto-input') ? a.dataset.categoria : null;
      desenharRevisao();
      const volta = ativo && document.querySelector(`.rv-teto-input[data-categoria="${CSS.escape(ativo)}"]`);
      if (volta) volta.focus();
    }, 0);
  }
});

// ── Proteções: cópia em arquivo, tela de início ─────────────────────────────
const guarda = montarGuarda(el('guarda'), {
  oQue: 'histórico',
  nomeArquivo: () => `raio-x-historico-${new Date().toISOString().slice(0, 10)}.json`,
  exportar: () => R.exportar(carregar()),
  importar: (texto) => {
    const r = R.importar(texto);
    if (!r.ok) return r;
    estado = R.mesclar(carregar(), r.estado);
    if (!salvar()) return { ok: false, mensagem: 'Este navegador não está deixando guardar o histórico.' };
    desenharInicio();
    if (mesAtual) desenharRevisao();
    const n = estado.historico.length;
    return { ok: true, mensagem: `Cópia carregada: ${n} ${n === 1 ? 'mês' : 'meses'} no seu histórico.` };
  },
});

const apagar = el('apagar-historico');
if (apagar) apagar.addEventListener('click', () => {
  if (apagar.dataset.confirmar !== 'sim') {
    apagar.dataset.confirmar = 'sim';
    apagar.textContent = 'Toque de novo para apagar o histórico';
    setTimeout(() => { apagar.dataset.confirmar = ''; apagar.textContent = 'Apagar meu histórico deste aparelho'; }, 4000);
    return;
  }
  try { localStorage.removeItem(CHAVE); } catch (e) {}
  estado = R.estadoVazio();
  apagar.dataset.confirmar = '';
  apagar.textContent = 'Histórico apagado';
  setTimeout(() => { apagar.textContent = 'Apagar meu histórico deste aparelho'; }, 3000);
  if (el('revisao-mes')) el('revisao-mes').innerHTML = '';
  mesAtual = null;
  desenharInicio();
  guarda.atualizar();
});

desenharInicio();
