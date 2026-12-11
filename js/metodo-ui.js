// ── Interface do Método 30 dias ──────────────────────────────────────────────
// Conteúdo em js/lib/conteudo-metodo.js.
// Cálculos em js/lib/metodo.js (puros e testados).
// Progresso em users/{uid}/metodo/progresso, atrás da regra `metodo`.

import {
  SEMANAS, estadoInicial, calcularProgresso, alternarTarefa, semanaLiberada,
  mediaMensal, mesesParaRetrato, candidatosACorte, resultadoDosCortes,
  calcularReserva, compararMetodos,
} from './lib/metodo.js';
import { CONTEUDO, FECHAMENTO, REVISAR } from './lib/conteudo-metodo.js';
import { parseChaveMes } from './lib/migracao.js';
import { criarSync } from './lib/sync-doc.js';
import { ACESSOS } from './config.js';
import { telaDeVenda } from './navegacao.js';
import { escaparHtml as escapar } from './lib/html.js';

const el = (id) => document.getElementById(id);
const view = el('view-metodo');

const dinheiro = (n) => 'R$ ' + (Math.round((+n || 0) * 100) / 100)
  .toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = (n) => Math.round((+n || 0) * 100) + '%';


let estado = estadoInicial();
let semanaAberta = null;
let temAcesso = false;

const sync = criarSync({
  firestore: firebase.firestore(),
  chaveLocal: 'mbMetodo',
  caminho: (uid) => `users/${uid}/metodo/progresso`,
  aoAtualizar: (dados) => { estado = { ...estadoInicial(), ...dados }; renderizar(); },
});

// ── Dados do app usados nos resultados ──────────────────────────────────────
function dadosPorMes() {
  const out = {};
  for (const k of Object.keys(localStorage)) {
    if (!parseChaveMes(k)) continue;
    try {
      const v = JSON.parse(localStorage.getItem(k) || '[]');
      if (Array.isArray(v)) out[k] = v;
    } catch (e) {}
  }
  return out;
}

/** Lançamentos do mês que o retrato usa (último mês fechado; ver mesesParaRetrato). */
function lancamentosRecentes() {
  const todos = dadosPorMes();
  const { chaves } = mesesParaRetrato(todos, { quantidade: 1 });
  return chaves.length ? todos[chaves[0]] : [];
}

const NOMES_MES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho',
  'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
function nomeDoMes(chave) {
  const p = parseChaveMes(chave);
  return p ? `${NOMES_MES[p.mes]}/${p.ano}` : '';
}

// ── Render ──────────────────────────────────────────────────────────────────
function renderizar() {
  if (!temAcesso) {
    view.innerHTML = telaDeVenda('metodo', { icone: 'ti-calendar-check',
      textoExtra: 'Quatro semanas guiadas dentro do app, com os cálculos feitos a partir dos seus próprios números.' });
    return;
  }

  const prog = calcularProgresso(estado, CONTEUDO);

  if (semanaAberta) { renderizarSemana(semanaAberta, prog); return; }

  view.innerHTML = `
    <div class="sec">
      <div class="sec-titulo"><i class="ti ti-calendar-check"></i> Método 30 dias</div>
      ${REVISAR ? selaRascunho() : ''}
      <div class="prog-wrap">
        <div class="prog-topo">
          <span class="prog-rot">${prog.tarefasFeitas} de ${prog.totalTarefas} tarefas concluídas</span>
          <span class="prog-pct">${pct(prog.pct)}</span>
        </div>
        <div class="prog-trilha"><div class="prog-fill" id="metodo-barra" style="width:${pct(prog.pct)}"></div></div>
        <div style="font-size:11.5px;color:var(--text3);margin-top:8px;">
          ${prog.finalizado
            ? 'Todas as semanas concluídas.'
            : `Semana ${prog.semanaAtual} de 4 — ${escapar(SEMANAS[prog.semanaAtual - 1].objetivo)}`}
        </div>
      </div>

      <div class="semanas" id="metodo-semanas">
        ${prog.semanas.map(s => cardSemana(s)).join('')}
      </div>

      ${prog.finalizado ? blocoFechamento() : ''}
    </div>`;

  view.querySelectorAll('[data-semana]').forEach(card => {
    card.addEventListener('click', () => {
      const n = Number(card.dataset.semana);
      if (!semanaLiberada(n, estado)) return;
      semanaAberta = n;
      renderizar();
    });
  });
}

const selaRascunho = () => `
  <div class="aviso-revisar">
    <i class="ti ti-pencil"></i>
    <span><strong>Conteúdo em rascunho</strong> — primeira versão dos textos, para revisão.</span>
  </div>`;

function cardSemana(s) {
  const classe = s.concluida ? 'concluida' : (s.liberada ? '' : 'travada');
  const icone = s.concluida ? 'ti-check' : (s.liberada ? 'ti-chevron-right' : 'ti-lock');
  return `
    <div class="semana ${classe}" data-semana="${s.numero}"
         role="button" tabindex="${s.liberada ? 0 : -1}"
         aria-disabled="${!s.liberada}">
      <div class="semana-topo">
        <div class="semana-num">${s.concluida ? '<i class="ti ti-check"></i>' : s.numero}</div>
        <div class="semana-info">
          <div class="semana-nome">Semana ${s.numero} — ${escapar(s.nome)}</div>
          <div class="semana-sub">${
            s.liberada
              ? `${s.tarefasFeitas}/${s.tarefasTotal} tarefas · ${escapar(s.objetivo)}`
              : `Conclua a semana ${s.numero - 1} para liberar`}</div>
        </div>
        <i class="ti ${icone} semana-seta" aria-hidden="true"></i>
      </div>
    </div>`;
}

const blocoFechamento = () => `
  <div class="caixa" style="border-color:var(--green-border);background:var(--green-bg);margin-top:16px;">
    <div class="sec-titulo" style="font-size:15px;"><i class="ti ti-trophy" style="color:var(--green)"></i> ${escapar(FECHAMENTO.titulo)}</div>
    <div class="txt">${FECHAMENTO.texto.map(p => `<p>${p}</p>`).join('')}</div>
  </div>`;

// ── Uma semana ──────────────────────────────────────────────────────────────
function renderizarSemana(numero, prog) {
  const c = CONTEUDO.find(x => x.numero === numero);
  const s = prog.semanas[numero - 1];

  view.innerHTML = `
    <div class="sec">
      <button class="btn-cancel" id="metodo-voltar" style="margin-bottom:14px;padding:8px 14px;font-size:13px;">
        <i class="ti ti-arrow-left"></i> Todas as semanas
      </button>

      <div class="sec-titulo"><i class="ti ti-book"></i> ${escapar(c.titulo)}</div>
      <div style="font-size:13px;color:var(--text2);margin-bottom:14px;">${escapar(c.resumo)}</div>
      ${REVISAR ? selaRascunho() : ''}

      <div class="caixa">
        <div class="txt">${c.licao.map(p => `<p>${p}</p>`).join('')}</div>
      </div>

      <div class="caixa">
        <div class="caixa-rot">Tarefas desta semana</div>
        <div id="metodo-tarefas">
          ${c.tarefas.map((t, i) => {
            const feita = estado.tarefas && estado.tarefas[`${numero}.${i}`] === true;
            return `
              <div class="tarefa ${feita ? 'feita' : ''}" data-tarefa="${i}">
                <div class="tarefa-check ${feita ? 'feita' : ''}" role="checkbox"
                     aria-checked="${feita}" tabindex="0"><i class="ti ti-check"></i></div>
                <div class="tarefa-txt">${escapar(t)}</div>
              </div>`;
          }).join('')}
        </div>
        <div style="font-size:11.5px;color:var(--text3);margin-top:11px;padding-top:10px;border-top:1px solid var(--border);">
          ${s.completa
            ? '<span style="color:var(--green)"><i class="ti ti-check"></i> Semana concluída — a próxima está liberada.</span>'
            : `Faltam ${s.tarefasTotal - s.tarefasFeitas} ${s.tarefasTotal - s.tarefasFeitas === 1 ? 'tarefa' : 'tarefas'} para liberar a próxima semana.`}
        </div>
      </div>

      <div id="metodo-resultado"></div>
    </div>`;

  el('metodo-voltar').addEventListener('click', () => { semanaAberta = null; renderizar(); });

  view.querySelectorAll('[data-tarefa]').forEach(linha => {
    linha.addEventListener('click', () => marcar(numero, Number(linha.dataset.tarefa)));
    const chk = linha.querySelector('.tarefa-check');
    chk.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); marcar(numero, Number(linha.dataset.tarefa)); }
    });
  });

  renderizarResultado(c.resultado);
}

async function marcar(numero, indice) {
  estado = alternarTarefa(estado, numero, indice, CONTEUDO);
  await sync.salvar(estado);
  renderizarSemana(numero, calcularProgresso(estado, CONTEUDO));
}

// ── Resultados calculados com os dados da pessoa ────────────────────────────
function renderizarResultado(tipo) {
  const alvo = el('metodo-resultado');
  if (!alvo) return;
  if (tipo === 'retrato') return alvo.innerHTML = resultadoRetrato();
  if (tipo === 'cortes') return montarCortes(alvo);
  if (tipo === 'reserva') return montarReserva(alvo);
  if (tipo === 'plano') return montarPlano(alvo);
}

const caixaResultado = (titulo, corpo, pe = '') => `
  <div class="caixa" style="border-color:var(--green-border);">
    <div class="caixa-rot" style="color:var(--green)"><i class="ti ti-calculator"></i> ${titulo}</div>
    ${corpo}
    ${pe ? `<div style="font-size:11.5px;color:var(--text3);margin-top:11px;padding-top:10px;border-top:1px solid var(--border);">${pe}</div>` : ''}
  </div>`;

const linhaRes = (rot, val, cor = '') =>
  `<div class="res-linha"><span class="res-rot">${rot}</span><span class="res-val ${cor}">${val}</span></div>`;

function resultadoRetrato() {
  const media = mediaMensal(dadosPorMes(), 3);
  if (!media.meses) {
    return caixaResultado('Seu retrato',
      '<div style="font-size:13px;color:var(--text2);">Ainda não há lançamentos. Vá em <strong>Balanço</strong> e adicione, ou use <strong>Importar</strong> para trazer o extrato do mês.</div>');
  }
  const r = media.retratos[0];
  const corpo =
    linhaRes('Renda do mês', dinheiro(r.renda), 'verde') +
    linhaRes('Gasto total', dinheiro(r.gasto), 'vermelho') +
    linhaRes('Sobra', dinheiro(r.saldo), r.saldo >= 0 ? 'verde' : 'vermelho') +
    linhaRes('Custo fixo', dinheiro(r.custoFixo)) +
    linhaRes('Custo variável', dinheiro(r.custoVariavel)) +
    (r.comprometido != null
      ? linhaRes('Renda comprometida', pct(r.comprometido), r.dentroDaMeta ? 'verde' : 'vermelho') : '') +
    (r.maiorCategoria
      ? linhaRes('Maior categoria', `${escapar(r.maiorCategoria.categoria)} — ${dinheiro(r.maiorCategoria.total)}`) : '');

  const pe = r.comprometido != null
    ? (r.dentroDaMeta
      ? 'Você está dentro da meta de 80%. Isso significa folga para a semana 3.'
      : `Acima da meta de 80%: hoje qualquer imprevisto vira dívida. As semanas 2 e 4 atacam exatamente isso.`)
    : '';
  const aviso = media.mesAberto
    ? ' Este é o mês atual, ainda aberto: os números vão mudar até o fim do mês. Para um retrato completo, importe o extrato do mês passado.'
    : '';
  const titulo = media.mesAberto
    ? `Seu retrato — ${nomeDoMes(media.chaves[0])} (mês em andamento)`
    : `Seu retrato — ${nomeDoMes(media.chaves[0])}`;
  return caixaResultado(titulo, corpo, (pe + aviso).trim());
}

function montarCortes(alvo) {
  const candidatos = candidatosACorte(lancamentosRecentes());
  const marcados = new Map((estado.cortes || []).map(c => [c.nome, c.cortado]));

  if (!candidatos.length) {
    alvo.innerHTML = caixaResultado('O que dá para cortar',
      '<div style="font-size:13px;color:var(--text2);">Não encontramos cobranças recorrentes nos seus lançamentos. Marque os gastos que repetem como <strong>recorrentes</strong> na aba Balanço, ou rode o <strong>Raio-X da Fatura</strong> para achar as assinaturas na fatura do cartão.</div>');
    return;
  }

  const res = resultadoDosCortes(candidatos.map(c => ({ ...c, cortado: marcados.get(c.nome) === true })));

  alvo.innerHTML = caixaResultado('O que dá para cortar',
    `<div style="font-size:12.5px;color:var(--text2);margin-bottom:10px;">Marque o que você já cancelou:</div>
     <div id="cortes-lista">
       ${candidatos.map((c, i) => {
         const feito = marcados.get(c.nome) === true;
         return `
         <div class="tarefa ${feito ? 'feita' : ''}" data-corte="${i}">
           <div class="tarefa-check ${feito ? 'feita' : ''}" role="checkbox" aria-checked="${feito}" tabindex="0"><i class="ti ti-check"></i></div>
           <div class="tarefa-txt">${escapar(c.nome)}${c.recorrente ? ' <span style="color:var(--text3);font-size:11px;">· recorrente</span>' : ''}</div>
           <div class="res-val" style="font-size:13px;">${dinheiro(c.valorMensal)}</div>
         </div>`;
       }).join('')}
     </div>
     <div style="margin-top:13px;padding-top:11px;border-top:1px solid var(--border);">
       ${linhaRes('Cortado por mês', dinheiro(res.mensal), 'verde')}
       ${linhaRes('Por ano', dinheiro(res.anual), 'verde')}
       ${linhaRes('Disponível para cortar', dinheiro(res.disponivelMensal))}
     </div>`,
    res.mensal > 0
      ? `Esses ${dinheiro(res.mensal)} por mês precisam de destino agora: reserva (semana 3) ou dívida (semana 4). Sem destino, voltam a ser gastos.`
      : 'Marque o que você cancelou para ver o total liberado.');

  alvo.querySelectorAll('[data-corte]').forEach(linha => {
    const acao = async () => {
      const c = candidatos[Number(linha.dataset.corte)];
      const atual = new Map((estado.cortes || []).map(x => [x.nome, x]));
      const anterior = atual.get(c.nome);
      atual.set(c.nome, { nome: c.nome, valorMensal: c.valorMensal, cortado: !(anterior && anterior.cortado) });
      estado = { ...estado, cortes: [...atual.values()] };
      await sync.salvar(estado);
      montarCortes(alvo);
    };
    linha.addEventListener('click', acao);
    linha.querySelector('.tarefa-check').addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); acao(); }
    });
  });
}

function reservaAtualCalculada() {
  const media = mediaMensal(dadosPorMes(), 3);
  const guardado = estado.reserva || {};
  return {
    media,
    r: calcularReserva({
      custoFixoMensal: guardado.custoFixoMensal != null ? guardado.custoFixoMensal : media.custoFixo,
      reservaAtual: guardado.reservaAtual || 0,
      aporteMensal: guardado.aporteMensal || 0,
    }),
  };
}

/**
 * Os CAMPOS são desenhados uma vez só; a cada alteração só o bloco de
 * RESULTADO é reescrito. Redesenhar os inputs a cada tecla destrói o elemento
 * que está em foco — a pessoa perde o que digitou ao passar para o campo
 * seguinte, e o teclado do celular fecha sozinho.
 */
function montarReserva(alvo) {
  const { media, r } = reservaAtualCalculada();

  alvo.innerHTML = caixaResultado('Sua meta de reserva',
    `<div class="campo"><label for="res-custo">Custo fixo mensal</label>
       <input type="number" id="res-custo" min="0" step="0.01" value="${r.custoFixoMensal || ''}" placeholder="0,00">
       <div class="campo-dica">${media.custoFixo
         ? `Pelos seus lançamentos (${media.mesAberto ? 'mês em andamento' : media.meses > 1 ? `média dos últimos ${media.meses} meses fechados` : 'último mês fechado'}): ${dinheiro(media.custoFixo)}. Conta moradia, mercado, transporte, saúde, educação, impostos e o que é recorrente. Ajuste se faltar algo.`
         : 'Lance seus gastos para o app calcular sozinho.'}</div></div>
     <div class="campo"><label for="res-atual">Quanto você já tem guardado</label>
       <input type="number" id="res-atual" min="0" step="0.01" value="${r.reservaAtual || ''}" placeholder="0,00"></div>
     <div class="campo"><label for="res-aporte">Quanto consegue guardar por mês</label>
       <input type="number" id="res-aporte" min="0" step="0.01" value="${r.aporteMensal || ''}" placeholder="0,00"></div>
     <div id="reserva-resultado"></div>`);

  atualizarResultadoReserva();

  for (const [id, campo] of [['res-custo', 'custoFixoMensal'], ['res-atual', 'reservaAtual'], ['res-aporte', 'aporteMensal']]) {
    el(id).addEventListener('change', async (e) => {
      estado = { ...estado, reserva: { ...(estado.reserva || {}), [campo]: parseFloat(e.target.value) || 0 } };
      atualizarResultadoReserva();   // reflete na hora, sem esperar a nuvem
      await sync.salvar(estado);
    });
  }
}

function atualizarResultadoReserva() {
  const destino = el('reserva-resultado');
  if (!destino) return;
  const { r } = reservaAtualCalculada();

  const pe = r.atingiuIdeal
    ? 'Reserva ideal alcançada. A partir daqui, sobra passa a ser objetivo, não emergência.'
    : (r.atingiuMinima
      ? 'Piso alcançado — você já não vira dívida no primeiro susto. Siga até a meta ideal.'
      : 'Se você tem dívida de juro alto, pare numa reserva de 1 mês de custo fixo e jogue o resto na dívida (semana 4).');

  destino.innerHTML = `
    <div style="margin-top:6px;">
      ${linhaRes(`Meta mínima (${r.mesesMinimo} meses)`, dinheiro(r.metaMinima))}
      ${linhaRes(`Meta ideal (${r.mesesIdeal} meses)`, dinheiro(r.metaIdeal))}
      ${linhaRes('Falta para a mínima', dinheiro(r.faltaMinima), r.atingiuMinima ? 'verde' : 'ambar')}
      ${linhaRes('Hoje você cobre', `${r.mesesCobertos.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} ${r.mesesCobertos === 1 ? 'mês' : 'meses'}`)}
      ${r.mesesParaMinima != null
        ? linhaRes('Prazo para a mínima', r.mesesParaMinima === 0 ? 'já alcançada' : `${r.mesesParaMinima} ${r.mesesParaMinima === 1 ? 'mês' : 'meses'}`, 'verde')
        : linhaRes('Prazo para a mínima', 'defina um aporte', 'apagado')}
    </div>
    <div style="font-size:11.5px;color:var(--text3);margin-top:11px;padding-top:10px;border-top:1px solid var(--border);">${pe}</div>`;
}

function montarPlano(alvo) {
  const dividas = Array.isArray(estado.dividas) ? estado.dividas : [];
  const aporte = (estado.plano && estado.plano.aporteExtraMensal) || 0;
  // A simulação em si fica em atualizarResultadoPlano(): aqui só os campos.
  alvo.innerHTML = caixaResultado('Seu plano de quitação',
    `<div id="dividas-lista">
       ${dividas.map((d, i) => `
         <div class="divida-item" data-divida="${i}">
           <div style="display:flex;gap:8px;align-items:center;margin-bottom:8px;">
             <input type="text" class="d-nome" value="${escapar(d.nome || '')}" placeholder="Nome da dívida" style="flex:1;background:var(--bg2);border:1px solid var(--border2);color:var(--text);border-radius:8px;padding:8px;font-size:13px;font-family:inherit;">
             <button class="btn-x" data-remover="${i}" aria-label="Remover"><i class="ti ti-trash"></i></button>
           </div>
           <div class="divida-grade">
             <div><label style="font-size:11px;color:var(--text3);">Saldo devedor</label>
               <input type="number" class="d-saldo" value="${d.saldo || ''}" min="0" step="0.01" placeholder="0,00" style="width:100%;background:var(--bg2);border:1px solid var(--border2);color:var(--text);border-radius:8px;padding:8px;font-size:13px;font-family:inherit;"></div>
             <div><label style="font-size:11px;color:var(--text3);">Juros ao mês (%)</label>
               <input type="number" class="d-juros" value="${d.jurosMensal != null ? (d.jurosMensal * 100) : ''}" min="0" step="0.01" placeholder="0,00" style="width:100%;background:var(--bg2);border:1px solid var(--border2);color:var(--text);border-radius:8px;padding:8px;font-size:13px;font-family:inherit;"></div>
             <div style="grid-column:1/-1;"><label style="font-size:11px;color:var(--text3);">Parcela mínima mensal</label>
               <input type="number" class="d-parcela" value="${d.parcelaMinima || ''}" min="0" step="0.01" placeholder="0,00" style="width:100%;background:var(--bg2);border:1px solid var(--border2);color:var(--text);border-radius:8px;padding:8px;font-size:13px;font-family:inherit;"></div>
           </div>
         </div>`).join('')}
     </div>
     <button class="btn-cancel" id="add-divida" style="width:100%;margin-bottom:13px;padding:10px;font-size:13px;">
       <i class="ti ti-plus"></i> Adicionar dívida
     </button>

     <div class="campo"><label for="plano-aporte">Quanto você consegue pagar a MAIS por mês</label>
       <input type="number" id="plano-aporte" min="0" step="0.01" value="${aporte || ''}" placeholder="0,00">
       <div class="campo-dica">Além das parcelas mínimas. É aqui que entra o que você cortou na semana 2.</div></div>

     <div id="plano-resultado"></div>`);

  atualizarResultadoPlano();

  el('add-divida').addEventListener('click', async () => {
    estado = { ...estado, dividas: [...dividas, { nome: '', saldo: 0, jurosMensal: 0, parcelaMinima: 0 }] };
    await sync.salvar(estado);
    montarPlano(alvo);
  });

  el('plano-aporte').addEventListener('change', async (e) => {
    estado = { ...estado, plano: { ...(estado.plano || {}), aporteExtraMensal: parseFloat(e.target.value) || 0 } };
    atualizarResultadoPlano();
    await sync.salvar(estado);
  });

  alvo.querySelectorAll('[data-remover]').forEach(b => b.addEventListener('click', async () => {
    const i = Number(b.dataset.remover);
    estado = { ...estado, dividas: dividas.filter((_, x) => x !== i) };
    await sync.salvar(estado);
    montarPlano(alvo);
  }));

  alvo.querySelectorAll('[data-divida]').forEach(item => {
    const i = Number(item.dataset.divida);
    const salvar = async () => {
      const novas = [...dividas];
      novas[i] = {
        nome: item.querySelector('.d-nome').value,
        saldo: parseFloat(item.querySelector('.d-saldo').value) || 0,
        // A pessoa digita 14 (por cento); o cálculo usa 0.14.
        jurosMensal: (parseFloat(item.querySelector('.d-juros').value) || 0) / 100,
        parcelaMinima: parseFloat(item.querySelector('.d-parcela').value) || 0,
      };
      estado = { ...estado, dividas: novas };
      // Só o resultado é reescrito: os campos de dívida continuam de pé, com o
      // foco e o valor que a pessoa está digitando.
      atualizarResultadoPlano();
      await sync.salvar(estado);
    };
    item.querySelectorAll('input').forEach(inp => inp.addEventListener('change', salvar));
  });

  ligarBotoesMetodo();
}

/** Reescreve só a comparação e a ordem de ataque. */
function atualizarResultadoPlano() {
  const destino = el('plano-resultado');
  if (!destino) return;

  const dividas = Array.isArray(estado.dividas) ? estado.dividas : [];
  if (!dividas.length) {
    destino.innerHTML = '<div style="font-size:13px;color:var(--text2);">Adicione suas dívidas acima para ver a simulação.</div>';
    return;
  }

  const aporte = (estado.plano && estado.plano.aporteExtraMensal) || 0;
  const comp = compararMetodos(dividas, { aporteExtraMensal: aporte });
  const escolhido = (estado.plano && estado.plano.metodo) || comp.recomendado;
  const plano = escolhido === 'avalanche' ? comp.avalanche : comp.bolaDeNeve;

  destino.innerHTML = montarComparacao(comp, escolhido, plano) +
    `<div style="font-size:11.5px;color:var(--text3);margin-top:11px;padding-top:10px;border-top:1px solid var(--border);">
       ${escapar(comp.explicacao)}</div>`;

  ligarBotoesMetodo();
}

function ligarBotoesMetodo() {
  document.querySelectorAll('#plano-resultado [data-metodo]').forEach(b =>
    b.addEventListener('click', async () => {
      estado = { ...estado, plano: { ...(estado.plano || {}), metodo: b.dataset.metodo } };
      atualizarResultadoPlano();
      await sync.salvar(estado);
    }));
}

function montarComparacao(comp, escolhido, plano) {
  const botao = (chave, rotulo, p) => `
    <div class="rec-opt-card ${escolhido === chave ? 'active' : ''}" data-metodo="${chave}" style="cursor:pointer;">
      <div class="rec-opt-name">${rotulo}${comp.recomendado === chave ? ' ★' : ''}</div>
      <div class="rec-opt-desc">${p.quitaTudo ? `${p.meses} meses · ${dinheiro(p.totalJuros)} de juros` : 'não quita com este valor'}</div>
    </div>`;

  return `
    <div style="margin:4px 0 13px;">
      <div class="caixa-rot">Comparação dos métodos</div>
      <div class="rec-opt-cards">
        ${botao('bola-de-neve', 'Bola de neve', comp.bolaDeNeve)}
        ${botao('avalanche', 'Avalanche', comp.avalanche)}
      </div>
      ${comp.comparavel && comp.economiaAvalanche > 0
        ? `<div style="font-size:12px;color:var(--green);margin-top:9px;">
             A avalanche economiza ${dinheiro(comp.economiaAvalanche)} em juros.</div>`
        : ''}
    </div>

    ${!plano.quitaTudo ? `<div class="aviso-revisar" style="background:var(--red-bg);border-color:var(--red-border);color:var(--red);">
       <i class="ti ti-alert-triangle"></i><span>${escapar(plano.alerta)}</span></div>` : ''}

    <div class="caixa-rot">Ordem de ataque — ${escolhido === 'avalanche' ? 'Avalanche' : 'Bola de neve'}</div>
    ${plano.ordem.map(d => `
      <div class="res-linha">
        <span class="res-rot">${d.posicao}. ${escapar(d.nome)}
          ${d.jurosAlto ? '<span class="selo-juros" style="color:var(--red);font-size:10.5px;"> juro alto</span>' : ''}
          <br><span style="font-size:11px;color:var(--text3);">${dinheiro(d.saldo)} · ${(d.jurosMensal * 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}% ao mês</span></span>
        <span class="res-val">${d.quitadaNoMes ? `mês ${d.quitadaNoMes}` : '—'}</span>
      </div>`).join('')}

    <div style="margin-top:11px;padding-top:10px;border-top:1px solid var(--border);">
      ${linhaRes('Pagamento mensal total', dinheiro(plano.orcamentoMensal))}
      ${plano.quitaTudo ? linhaRes('Livre em', `${plano.meses} ${plano.meses === 1 ? 'mês' : 'meses'}`, 'verde') : ''}
      ${linhaRes('Juros no período', dinheiro(plano.totalJuros), 'vermelho')}
    </div>`;
}

// ── Acesso e sincronização ──────────────────────────────────────────────────
window.addEventListener('mb:acessos', async (e) => {
  const d = e.detail || {};
  temAcesso = !!(d.acessos && d.acessos[ACESSOS.METODO]);
  if (temAcesso && d.user) {
    const carregado = await sync.conectar(d.user.uid);
    if (carregado) estado = { ...estadoInicial(), ...carregado };
  } else {
    sync.desconectar();
    estado = estadoInicial();
  }
  renderizar();
});

renderizar();
window.MB_METODO = { get estado() { return estado; }, renderizar };
