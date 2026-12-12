// ── Método 30 dias — versão avulsa, sem login ───────────────────────────────
// Página aberta por um link que só existe dentro da área de membros da Cakto.
// Não há conta: a pessoa digita os números e tudo fica no localStorage deste
// aparelho. Os cálculos são os mesmos do app (js/lib/metodo.js, testados).
//
// A chave de armazenamento NÃO começa com `mb_`: no mesmo domínio, o app
// sincroniza com a nuvem tudo que começa com `mb_`, e estes dados não são dele.

import {
  SEMANAS, estadoInicial, calcularProgresso, alternarTarefa, semanaLiberada,
  retratoDoMes, resultadoDosCortes, calcularReserva, compararMetodos,
} from './lib/metodo.js';
import { CONTEUDO, FECHAMENTO } from './lib/conteudo-metodo-avulso.js';
import { escaparHtml as escapar } from './lib/html.js';
import { exportarProgresso, importarProgresso } from './lib/copia-metodo.js';
import { montarGuarda, pedirParaNaoApagar } from './guardar-aparelho.js';

const CHAVE = 'metodoAvulso:v1';
// Cópia da planilha (aba "Comece aqui" explica). Vazio = o bloco não aparece.
const PLANILHA_URL = 'https://docs.google.com/spreadsheets/d/1zkE_IYx9uAB8B37MLSHYMD6Qa9MHFQMGC8UwbcLGj8Y/copy';

const el = (id) => document.getElementById(id);
const view = el('metodo');

const dinheiro = (n) => 'R$ ' + (Math.round((+n || 0) * 100) / 100)
  .toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = (n) => Math.round((+n || 0) * 100) + '%';
const num = (v) => { const n = parseFloat(String(v).replace(',', '.')); return Number.isFinite(n) && n > 0 ? n : 0; };

// ── Estado no aparelho ──────────────────────────────────────────────────────
function carregar() {
  try {
    const bruto = JSON.parse(localStorage.getItem(CHAVE) || 'null');
    return { ...estadoInicial(), retrato: {}, ...(bruto || {}) };
  } catch (e) { return { ...estadoInicial(), retrato: {} }; }
}
let estado = carregar();
let semanaAberta = null;
let avisoGravacao = false;

function salvar() {
  try {
    localStorage.setItem(CHAVE, JSON.stringify(estado));
    pedirParaNaoApagar();
  } catch (e) {
    // Aba anônima ou armazenamento cheio: a página continua, mas avisa uma vez.
    if (!avisoGravacao) {
      avisoGravacao = true;
      const a = el('aviso-gravacao');
      if (a) a.hidden = false;
    }
  }
}

// ── Grupos de gasto da semana 1 ─────────────────────────────────────────────
// `categoria` usa os nomes do app, para o custo essencial seguir a mesma regra.
const GRUPOS = [
  { categoria: 'Moradia',     rotulo: 'Casa',                  dica: 'aluguel ou financiamento, condomínio, luz, água, gás, internet' },
  { categoria: 'Mercado',     rotulo: 'Mercado',               dica: 'supermercado, feira, padaria, farmácia do dia a dia' },
  { categoria: 'Transporte',  rotulo: 'Transporte',            dica: 'combustível, ônibus, aplicativo, estacionamento, parcela do carro' },
  { categoria: 'Saúde',       rotulo: 'Saúde',                 dica: 'plano de saúde, remédios, consultas' },
  { categoria: 'Educação',    rotulo: 'Educação',              dica: 'escola, faculdade, cursos' },
  { categoria: 'Impostos',    rotulo: 'Impostos',              dica: 'IPTU, IPVA, DAS' },
  { categoria: 'Encargos',    rotulo: 'Dívidas e juros',       dica: 'parcelas de empréstimo, juros, multas, tarifas, anuidade' },
  { categoria: 'Assinaturas', rotulo: 'Assinaturas',           dica: 'streaming, música, apps, academia' },
  { categoria: 'Alimentação', rotulo: 'Comer fora',            dica: 'restaurante, delivery, lanche' },
  { categoria: 'Lazer',       rotulo: 'Lazer',                 dica: 'passeios, viagens, bares, jogos' },
  { categoria: 'Vestuário',   rotulo: 'Roupas e compras',      dica: 'roupas, calçados, compras on-line' },
  { categoria: 'Outros',      rotulo: 'Outros',                dica: 'tudo o que não coube acima' },
];

function retratoAtual() {
  const r = estado.retrato || {};
  const lancamentos = [];
  if (num(r.renda)) lancamentos.push({ tipo: 'e', descricao: 'Renda', categoria: 'Renda', valor: num(r.renda) });
  for (const g of GRUPOS) {
    const v = num((r.gastos || {})[g.categoria]);
    if (v) lancamentos.push({ tipo: 's', descricao: g.rotulo, categoria: g.categoria, valor: v });
  }
  if (!lancamentos.length) return null;
  const res = retratoDoMes(lancamentos);
  // Mostra o nome do grupo como a pessoa leu, não o nome interno.
  const nome = (cat) => (GRUPOS.find(g => g.categoria === cat) || {}).rotulo || cat;
  return { ...res, maiorCategoria: res.maiorCategoria && { ...res.maiorCategoria, categoria: nome(res.maiorCategoria.categoria) } };
}

// ── Render ──────────────────────────────────────────────────────────────────
function renderizar() {
  const prog = calcularProgresso(estado, CONTEUDO);
  if (semanaAberta) { renderizarSemana(semanaAberta, prog); return; }

  view.innerHTML = `
    <div class="prog-wrap">
      <div class="prog-topo">
        <span class="prog-rot">${prog.tarefasFeitas} de ${prog.totalTarefas} tarefas concluídas</span>
        <span class="prog-pct">${pct(prog.pct)}</span>
      </div>
      <div class="prog-trilha"><div class="prog-fill" style="width:${pct(prog.pct)}"></div></div>
      <div class="prog-pe">
        ${prog.finalizado
          ? 'Todas as semanas concluídas.'
          : `Semana ${prog.semanaAtual} de 4 — ${escapar(SEMANAS[prog.semanaAtual - 1].objetivo)}`}
      </div>
    </div>

    <div class="semanas">
      ${prog.semanas.map(cardSemana).join('')}
    </div>

    ${prog.finalizado ? blocoFechamento() : ''}
    ${blocoPlanilha()}
    ${blocoApp()}`;

  view.querySelectorAll('[data-semana]').forEach(card => {
    const abrir = () => {
      const n = Number(card.dataset.semana);
      if (!semanaLiberada(n, estado)) return;
      semanaAberta = n;
      renderizar();
      window.scrollTo(0, 0);
    };
    card.addEventListener('click', abrir);
    card.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abrir(); } });
  });
}

function cardSemana(s) {
  const classe = s.concluida ? 'concluida' : (s.liberada ? '' : 'travada');
  const icone = s.concluida ? 'ti-check' : (s.liberada ? 'ti-chevron-right' : 'ti-lock');
  return `
    <div class="semana ${classe}" data-semana="${s.numero}" role="button"
         tabindex="${s.liberada ? 0 : -1}" aria-disabled="${!s.liberada}">
      <div class="semana-topo">
        <div class="semana-num">${s.concluida ? '<i class="ti ti-check"></i>' : s.numero}</div>
        <div class="semana-info">
          <div class="semana-nome">Semana ${s.numero} — ${escapar(s.nome)}</div>
          <div class="semana-sub">${s.liberada
            ? `${s.tarefasFeitas}/${s.tarefasTotal} tarefas · ${escapar(s.objetivo)}`
            : `Conclua a semana ${s.numero - 1} para liberar`}</div>
        </div>
        <i class="ti ${icone} semana-seta" aria-hidden="true"></i>
      </div>
    </div>`;
}

const blocoFechamento = () => `
  <div class="caixa destaque">
    <h2 class="caixa-titulo"><i class="ti ti-trophy"></i> ${escapar(FECHAMENTO.titulo)}</h2>
    <div class="txt">${FECHAMENTO.texto.map(p => `<p>${p}</p>`).join('')}</div>
  </div>`;

const blocoPlanilha = () => !PLANILHA_URL ? '' : `
  <div class="caixa">
    <h2 class="caixa-titulo"><i class="ti ti-table"></i> Prefere planilha?</h2>
    <p class="nota">As mesmas contas numa planilha do Google, para você guardar no seu Drive.</p>
    <a class="botao-sec" href="${PLANILHA_URL}" target="_blank" rel="noopener">Fazer uma cópia da planilha</a>
  </div>`;

const blocoApp = () => `
  <div class="caixa app">
    <h2 class="caixa-titulo"><i class="ti ti-device-mobile"></i> Quer que isso aconteça sozinho?</h2>
    <p class="nota">No app Meu Balanço você importa o extrato e a fatura, e o retrato, a lista de cortes e a reserva saem dos seus lançamentos, sem digitar nada. Vem com o Raio-X da Fatura e este mesmo Método.</p>
    <a class="botao-sec" href="/completo/" target="_blank" rel="noopener">Conhecer o Meu Balanço Completo</a>
  </div>`;

// ── Uma semana ──────────────────────────────────────────────────────────────
function renderizarSemana(numero, prog) {
  const c = CONTEUDO.find(x => x.numero === numero);
  const s = prog.semanas[numero - 1];

  view.innerHTML = `
    <button class="voltar" id="voltar"><i class="ti ti-arrow-left"></i> Todas as semanas</button>

    <h2 class="semana-titulo">${escapar(c.titulo)}</h2>
    <p class="semana-resumo">${escapar(c.resumo)}</p>

    <div class="caixa"><div class="txt">${c.licao.map(p => `<p>${p}</p>`).join('')}</div></div>

    <div class="caixa">
      <div class="caixa-rot">Tarefas desta semana</div>
      ${c.tarefas.map((t, i) => {
        const feita = estado.tarefas && estado.tarefas[`${numero}.${i}`] === true;
        return `
          <div class="tarefa ${feita ? 'feita' : ''}" data-tarefa="${i}">
            <div class="tarefa-check ${feita ? 'feita' : ''}" role="checkbox" aria-checked="${feita}" tabindex="0"><i class="ti ti-check"></i></div>
            <div class="tarefa-txt">${escapar(t)}</div>
          </div>`;
      }).join('')}
      <div class="pe">${s.concluida
        ? '<span class="verde"><i class="ti ti-check"></i> Semana concluída.' + (numero < 4 ? ' A próxima está liberada.' : '') + '</span>'
        : `Faltam ${s.tarefasTotal - s.tarefasFeitas} ${s.tarefasTotal - s.tarefasFeitas === 1 ? 'tarefa' : 'tarefas'} para concluir a semana.`}</div>
    </div>

    <div id="ferramenta"></div>

    ${numero < 4 && s.concluida ? `<button class="botao" id="proxima">Ir para a semana ${numero + 1}</button>` : ''}`;

  el('voltar').addEventListener('click', () => { semanaAberta = null; renderizar(); });
  const prox = el('proxima');
  if (prox) prox.addEventListener('click', () => { semanaAberta = numero + 1; renderizar(); window.scrollTo(0, 0); });

  view.querySelectorAll('[data-tarefa]').forEach(linha => {
    const marcar = () => {
      estado = alternarTarefa(estado, numero, Number(linha.dataset.tarefa), CONTEUDO);
      salvar();
      const y = window.scrollY;
      renderizarSemana(numero, calcularProgresso(estado, CONTEUDO));
      window.scrollTo(0, y);
    };
    linha.addEventListener('click', marcar);
    linha.querySelector('.tarefa-check').addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); marcar(); }
    });
  });

  const alvo = el('ferramenta');
  if (c.resultado === 'retrato') montarRetrato(alvo);
  if (c.resultado === 'cortes') montarCortes(alvo);
  if (c.resultado === 'reserva') montarReserva(alvo);
  if (c.resultado === 'plano') montarPlano(alvo);
}

const caixaFerramenta = (titulo, corpo) => `
  <div class="caixa ferramenta">
    <div class="caixa-rot verde"><i class="ti ti-calculator"></i> ${titulo}</div>
    ${corpo}
  </div>`;
const linhaRes = (rot, val, cor = '') =>
  `<div class="res-linha"><span class="res-rot">${rot}</span><span class="res-val ${cor}">${val}</span></div>`;
const campoValor = (id, rotulo, valor, dica = '') => `
  <div class="campo">
    <label for="${id}">${rotulo}</label>
    <input type="number" inputmode="decimal" id="${id}" min="0" step="0.01" placeholder="0,00" value="${num(valor) || ''}">
    ${dica ? `<div class="campo-dica">${dica}</div>` : ''}
  </div>`;

// Os campos são desenhados uma vez; a cada tecla só o resultado é reescrito,
// para o celular não perder o foco nem fechar o teclado.

// ── Semana 1: retrato ───────────────────────────────────────────────────────
function montarRetrato(alvo) {
  const r = estado.retrato || {};
  alvo.innerHTML = caixaFerramenta('Seu retrato do mês', `
    ${campoValor('ret-renda', 'Renda do mês (tudo o que entrou)', r.renda, 'Salário, extras, pensão recebida. Use o valor líquido, o que caiu na conta.')}
    <div class="caixa-rot" style="margin-top:6px;">Quanto saiu, por grupo</div>
    <div class="grade-gastos">
      ${GRUPOS.map(g => campoValor(`ret-${g.categoria}`, g.rotulo, (r.gastos || {})[g.categoria], g.dica)).join('')}
    </div>
    <div id="ret-resultado"></div>`);

  const atualizar = () => {
    const destino = el('ret-resultado');
    const res = retratoAtual();
    if (!res || !res.gasto) {
      destino.innerHTML = '<p class="nota">Preencha a renda e os gastos para ver o retrato.</p>';
      return;
    }
    destino.innerHTML = `
      <div class="resultado">
        ${linhaRes('Renda do mês', dinheiro(res.renda), 'verde')}
        ${linhaRes('Gasto total', dinheiro(res.gasto), 'vermelho')}
        ${linhaRes('Sobra', dinheiro(res.saldo), res.saldo >= 0 ? 'verde' : 'vermelho')}
        ${linhaRes('Custo essencial', dinheiro(res.custoFixo))}
        ${linhaRes('Gasto variável', dinheiro(res.custoVariavel))}
        ${res.comprometido != null ? linhaRes('Renda comprometida', pct(res.comprometido), res.dentroDaMeta ? 'verde' : 'vermelho') : ''}
        ${res.maiorCategoria ? linhaRes('Onde mais saiu', `${escapar(res.maiorCategoria.categoria)} — ${dinheiro(res.maiorCategoria.total)}`) : ''}
      </div>
      <div class="pe">${res.comprometido == null
        ? 'Preencha a renda para ver quanto dela já está comprometido.'
        : res.dentroDaMeta
          ? 'Você está dentro da meta de 80%. Isso significa folga para a semana 3.'
          : 'Acima da meta de 80%: hoje qualquer imprevisto vira dívida. As semanas 2 e 4 atacam exatamente isso.'}
        Custo essencial é casa, mercado, transporte, saúde, educação, impostos e dívidas: o que continua chegando se a renda parar. Ele vai para a semana 3.</div>`;
  };

  const ler = () => {
    const gastos = {};
    for (const g of GRUPOS) gastos[g.categoria] = num(el(`ret-${g.categoria}`).value);
    estado = { ...estado, retrato: { renda: num(el('ret-renda').value), gastos } };
    salvar();
    atualizar();
  };
  alvo.querySelectorAll('input').forEach(i => i.addEventListener('input', ler));
  atualizar();
}

// ── Semana 2: cortes ────────────────────────────────────────────────────────
function montarCortes(alvo) {
  // Só para desenhar: os botões leem `estado` na hora, porque os campos já
  // podem ter mudado depois deste desenho.
  const cortes = Array.isArray(estado.cortes) ? estado.cortes : [];
  alvo.innerHTML = caixaFerramenta('Sua lista de corte', `
    <p class="nota" style="margin-bottom:10px;">Uma linha por cobrança. Marque quando tiver cancelado de verdade.</p>
    <div id="cortes-lista">
      ${cortes.map((c, i) => `
        <div class="corte-linha" data-corte="${i}">
          <button class="check ${c.cortado ? 'feito' : ''}" data-alternar="${i}" aria-label="Cancelado" aria-pressed="${!!c.cortado}"><i class="ti ti-check"></i></button>
          <input type="text" class="c-nome" value="${escapar(c.nome || '')}" placeholder="Ex.: streaming que não uso">
          <input type="number" inputmode="decimal" class="c-valor" value="${num(c.valorMensal) || ''}" min="0" step="0.01" placeholder="R$/mês">
          <button class="btn-x" data-remover="${i}" aria-label="Remover"><i class="ti ti-trash"></i></button>
        </div>`).join('')}
    </div>
    <button class="botao-sec" id="add-corte"><i class="ti ti-plus"></i> Adicionar cobrança</button>
    <div id="cortes-resultado"></div>`);

  const atualizar = () => {
    const res = resultadoDosCortes(estado.cortes || []);
    el('cortes-resultado').innerHTML = !res.quantidadeAvaliada
      ? '<p class="nota" style="margin-top:12px;">Comece pelos juros, multas e tarifas: são o corte que não custa nada.</p>'
      : `<div class="resultado">
           ${linhaRes('Cortado por mês', dinheiro(res.mensal), 'verde')}
           ${linhaRes('Por ano', dinheiro(res.anual), 'verde')}
           ${linhaRes('Na lista', dinheiro(res.disponivelMensal))}
         </div>
         <div class="pe">${res.mensal > 0
           ? `Esses ${dinheiro(res.mensal)} por mês precisam de destino agora: reserva (semana 3) ou dívida (semana 4). Sem destino, voltam a ser gastos.`
           : 'Marque o que você cancelou para ver o total liberado.'}</div>`;
  };

  el('add-corte').addEventListener('click', () => {
    estado = { ...estado, cortes: [...(estado.cortes || []), { nome: '', valorMensal: 0, cortado: false }] };
    salvar();
    montarCortes(alvo);
    const ultimo = alvo.querySelectorAll('.c-nome');
    if (ultimo.length) ultimo[ultimo.length - 1].focus();
  });
  alvo.querySelectorAll('[data-remover]').forEach(b => b.addEventListener('click', () => {
    const i = Number(b.dataset.remover);
    estado = { ...estado, cortes: (estado.cortes || []).filter((_, x) => x !== i) };
    salvar();
    montarCortes(alvo);
  }));
  alvo.querySelectorAll('[data-alternar]').forEach(b => b.addEventListener('click', () => {
    const i = Number(b.dataset.alternar);
    const novos = [...(estado.cortes || [])];
    novos[i] = { ...novos[i], cortado: !novos[i].cortado };
    estado = { ...estado, cortes: novos };
    salvar();
    b.classList.toggle('feito', novos[i].cortado);
    b.setAttribute('aria-pressed', String(novos[i].cortado));
    atualizar();
  }));
  alvo.querySelectorAll('[data-corte]').forEach(linha => {
    const i = Number(linha.dataset.corte);
    const ler = () => {
      const novos = [...(estado.cortes || [])];
      novos[i] = { ...novos[i], nome: linha.querySelector('.c-nome').value, valorMensal: num(linha.querySelector('.c-valor').value) };
      estado = { ...estado, cortes: novos };
      salvar();
      atualizar();
    };
    linha.querySelectorAll('input').forEach(inp => inp.addEventListener('input', ler));
  });
  atualizar();
}

// ── Semana 3: reserva ───────────────────────────────────────────────────────
function montarReserva(alvo) {
  const g = estado.reserva || {};
  const ret = retratoAtual();
  const sugerido = ret ? ret.custoFixo : 0;
  alvo.innerHTML = caixaFerramenta('Sua meta de reserva', `
    ${campoValor('res-custo', 'Custo essencial por mês', g.custoFixoMensal != null ? g.custoFixoMensal : sugerido,
      sugerido ? `Pelo seu retrato da semana 1: ${dinheiro(sugerido)}. Ajuste se faltar algo.` : 'O que continua chegando se a renda parar: casa, mercado, transporte, saúde, dívidas.')}
    ${campoValor('res-atual', 'Quanto você já tem guardado', g.reservaAtual)}
    ${campoValor('res-aporte', 'Quanto consegue guardar por mês', g.aporteMensal, 'O que você cortou na semana 2 entra aqui.')}
    <div id="reserva-resultado"></div>`);

  const atualizar = () => {
    const r = calcularReserva({
      custoFixoMensal: num(el('res-custo').value),
      reservaAtual: num(el('res-atual').value),
      aporteMensal: num(el('res-aporte').value),
    });
    const pe = r.atingiuIdeal
      ? 'Reserva ideal alcançada. A partir daqui, sobra passa a ser objetivo, não emergência.'
      : r.atingiuMinima
        ? 'Piso alcançado — você já não vira dívida no primeiro susto. Siga até a meta ideal.'
        : 'Se você tem dívida de juro alto, pare numa reserva de 1 mês de custo essencial e jogue o resto na dívida (semana 4).';
    el('reserva-resultado').innerHTML = !r.custoFixoMensal
      ? '<p class="nota">Preencha o custo essencial para ver a meta.</p>'
      : `<div class="resultado">
           ${linhaRes(`Meta mínima (${r.mesesMinimo} meses)`, dinheiro(r.metaMinima))}
           ${linhaRes(`Meta ideal (${r.mesesIdeal} meses)`, dinheiro(r.metaIdeal))}
           ${linhaRes('Falta para a mínima', dinheiro(r.faltaMinima), r.atingiuMinima ? 'verde' : 'ambar')}
           ${linhaRes('Hoje você cobre', `${r.mesesCobertos.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} ${r.mesesCobertos === 1 ? 'mês' : 'meses'}`)}
           ${r.mesesParaMinima != null
             ? linhaRes('Prazo para a mínima', r.mesesParaMinima === 0 ? 'já alcançada' : `${r.mesesParaMinima} ${r.mesesParaMinima === 1 ? 'mês' : 'meses'}`, 'verde')
             : linhaRes('Prazo para a mínima', 'defina quanto guardar', 'apagado')}
         </div>
         <div class="pe">${pe}</div>`;
  };

  const ler = () => {
    estado = { ...estado, reserva: {
      custoFixoMensal: num(el('res-custo').value),
      reservaAtual: num(el('res-atual').value),
      aporteMensal: num(el('res-aporte').value),
    } };
    salvar();
    atualizar();
  };
  alvo.querySelectorAll('input').forEach(i => i.addEventListener('input', ler));
  atualizar();
}

// ── Semana 4: plano de quitação ─────────────────────────────────────────────
function montarPlano(alvo) {
  const dividas = Array.isArray(estado.dividas) ? estado.dividas : [];
  const aporte = (estado.plano && estado.plano.aporteExtraMensal) || 0;
  alvo.innerHTML = caixaFerramenta('Seu plano de quitação', `
    <div id="dividas-lista">
      ${dividas.map((d, i) => `
        <div class="divida-item" data-divida="${i}">
          <div class="divida-topo">
            <input type="text" class="d-nome" value="${escapar(d.nome || '')}" placeholder="Nome da dívida (ex.: cartão Nubank)">
            <button class="btn-x" data-remover="${i}" aria-label="Remover"><i class="ti ti-trash"></i></button>
          </div>
          <div class="divida-grade">
            <label>Saldo devedor<input type="number" inputmode="decimal" class="d-saldo" value="${num(d.saldo) || ''}" min="0" step="0.01" placeholder="0,00"></label>
            <label>Juros ao mês (%)<input type="number" inputmode="decimal" class="d-juros" value="${d.jurosMensal ? +(d.jurosMensal * 100).toFixed(4) : ''}" min="0" step="0.01" placeholder="0,00"></label>
            <label class="largo">Parcela mínima por mês<input type="number" inputmode="decimal" class="d-parcela" value="${num(d.parcelaMinima) || ''}" min="0" step="0.01" placeholder="0,00"></label>
          </div>
        </div>`).join('')}
    </div>
    <button class="botao-sec" id="add-divida"><i class="ti ti-plus"></i> Adicionar dívida</button>
    ${campoValor('plano-aporte', 'Quanto você consegue pagar a MAIS por mês', aporte, 'Além das parcelas mínimas. É aqui que entra o que você cortou na semana 2.')}
    <div id="plano-resultado"></div>`);

  el('add-divida').addEventListener('click', () => {
    estado = { ...estado, dividas: [...(estado.dividas || []), { nome: '', saldo: 0, jurosMensal: 0, parcelaMinima: 0 }] };
    salvar();
    montarPlano(alvo);
    const nomes = alvo.querySelectorAll('.d-nome');
    if (nomes.length) nomes[nomes.length - 1].focus();
  });
  alvo.querySelectorAll('[data-remover]').forEach(b => b.addEventListener('click', () => {
    const i = Number(b.dataset.remover);
    estado = { ...estado, dividas: (estado.dividas || []).filter((_, x) => x !== i) };
    salvar();
    montarPlano(alvo);
  }));
  alvo.querySelectorAll('[data-divida]').forEach(item => {
    const i = Number(item.dataset.divida);
    const ler = () => {
      const novas = [...(estado.dividas || [])];
      novas[i] = {
        nome: item.querySelector('.d-nome').value,
        saldo: num(item.querySelector('.d-saldo').value),
        // A pessoa digita 14 (por cento); o cálculo usa 0.14.
        jurosMensal: num(item.querySelector('.d-juros').value) / 100,
        parcelaMinima: num(item.querySelector('.d-parcela').value),
      };
      estado = { ...estado, dividas: novas };
      salvar();
      atualizarPlano();
    };
    item.querySelectorAll('input').forEach(inp => inp.addEventListener('input', ler));
  });
  el('plano-aporte').addEventListener('input', (e) => {
    estado = { ...estado, plano: { ...(estado.plano || {}), aporteExtraMensal: num(e.target.value) } };
    salvar();
    atualizarPlano();
  });
  atualizarPlano();
}

function atualizarPlano() {
  const destino = el('plano-resultado');
  const dividas = (estado.dividas || []).filter(d => num(d.saldo) > 0);
  if (!dividas.length) {
    destino.innerHTML = '<p class="nota">Adicione suas dívidas acima para ver a simulação.</p>';
    return;
  }
  const comp = compararMetodos(dividas.map((d, i) => ({ ...d, nome: d.nome || `Dívida ${i + 1}` })),
    { aporteExtraMensal: (estado.plano && estado.plano.aporteExtraMensal) || 0 });
  const escolhido = (estado.plano && estado.plano.metodo) || comp.recomendado;
  const plano = escolhido === 'avalanche' ? comp.avalanche : comp.bolaDeNeve;

  const botao = (chave, rotulo, p) => `
    <button class="metodo-opcao ${escolhido === chave ? 'ativo' : ''}" data-metodo="${chave}">
      <span class="metodo-nome">${rotulo}${comp.recomendado === chave ? ' · recomendado' : ''}</span>
      <span class="metodo-desc">${p.quitaTudo ? `${p.meses} meses · ${dinheiro(p.totalJuros)} de juros` : 'não quita com este valor'}</span>
    </button>`;

  destino.innerHTML = `
    <div class="caixa-rot" style="margin-top:4px;">Comparação dos métodos</div>
    <div class="metodo-opcoes">
      ${botao('bola-de-neve', 'Bola de neve', comp.bolaDeNeve)}
      ${botao('avalanche', 'Avalanche', comp.avalanche)}
    </div>
    ${comp.comparavel && comp.economiaAvalanche > 0
      ? `<p class="nota verde" style="margin-bottom:12px;">A avalanche economiza ${dinheiro(comp.economiaAvalanche)} em juros.</p>` : ''}
    ${!plano.quitaTudo ? `<div class="alerta"><i class="ti ti-alert-triangle"></i><span>${escapar(plano.alerta)}</span></div>` : ''}
    <div class="caixa-rot">Ordem de ataque — ${escolhido === 'avalanche' ? 'Avalanche' : 'Bola de neve'}</div>
    <div class="resultado">
      ${plano.ordem.map(d => `
        <div class="res-linha">
          <span class="res-rot">${d.posicao}. ${escapar(d.nome)}${d.jurosAlto ? ' <span class="vermelho" style="font-size:11px;">juro alto</span>' : ''}
            <br><span class="sub">${dinheiro(d.saldo)} · ${(d.jurosMensal * 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}% ao mês</span></span>
          <span class="res-val">${d.quitadaNoMes ? `mês ${d.quitadaNoMes}` : '—'}</span>
        </div>`).join('')}
      ${linhaRes('Pagamento mensal total', dinheiro(plano.orcamentoMensal))}
      ${plano.quitaTudo ? linhaRes('Livre em', `${plano.meses} ${plano.meses === 1 ? 'mês' : 'meses'}`, 'verde') : ''}
      ${linhaRes('Juros no período', dinheiro(plano.totalJuros), 'vermelho')}
    </div>
    <div class="pe">${escapar(comp.explicacao)}</div>`;

  destino.querySelectorAll('[data-metodo]').forEach(b => b.addEventListener('click', () => {
    estado = { ...estado, plano: { ...(estado.plano || {}), metodo: b.dataset.metodo } };
    salvar();
    atualizarPlano();
  }));
}

// ── Apagar os dados deste aparelho ──────────────────────────────────────────
const apagar = el('apagar');
if (apagar) apagar.addEventListener('click', () => {
  if (apagar.dataset.confirmar !== 'sim') {
    apagar.dataset.confirmar = 'sim';
    apagar.textContent = 'Toque de novo para apagar tudo';
    setTimeout(() => { apagar.dataset.confirmar = ''; apagar.textContent = 'Apagar meus dados deste aparelho'; }, 4000);
    return;
  }
  try { localStorage.removeItem(CHAVE); } catch (e) {}
  estado = { ...estadoInicial(), retrato: {} };
  semanaAberta = null;
  apagar.dataset.confirmar = '';
  apagar.textContent = 'Apagar meus dados deste aparelho';
  renderizar();
});

// ── Proteções: cópia em arquivo, tela de início ─────────────────────────────
montarGuarda(el('guarda'), {
  oQue: 'progresso',
  nomeArquivo: () => `metodo-30-dias-progresso-${new Date().toISOString().slice(0, 10)}.json`,
  exportar: () => exportarProgresso(estado),
  importar: (texto) => {
    const r = importarProgresso(texto);
    if (!r.ok) return r;
    estado = r.estado;
    semanaAberta = null;
    salvar();
    renderizar();
    return { ok: true, mensagem: 'Cópia carregada. Seu progresso foi restaurado.' };
  },
});

renderizar();
