// ── Diagnóstico com especialista ─────────────────────────────────────────────
// Questionário que a pessoa preenche antes da conversa, e o resumo que o
// especialista recebe. Puro: validação e cálculo aqui, tela em diagnostico-ui.js.
//
// O passo de AGENDAMENTO está desligado: enquanto AGENDAMENTO.url estiver vazio
// em js/config.js, o fluxo vai de "questionário" direto para "em análise".
// Preencher a URL liga o passo sem mexer em mais nada.

import { AGENDAMENTO, PARAMETROS } from '../config.js';
import { calcularReserva, compararMetodos } from './metodo.js';

const arred = n => Math.round(n * 100) / 100;
const arred4 = n => Math.round(n * 10000) / 10000;
const num = v => { const n = parseFloat(v); return Number.isFinite(n) && n >= 0 ? n : 0; };

/** Campos do questionário. A interface se monta a partir daqui. */
export const CAMPOS = [
  { secao: 'Renda', campos: [
    { id: 'rendaLiquida', rotulo: 'Renda líquida mensal', tipo: 'numero', obrigatorio: true,
      dica: 'O que efetivamente cai na conta, já descontados impostos.' },
    { id: 'rendaVariavel', rotulo: 'Parte variável da renda (comissão, bônus, freela)', tipo: 'numero',
      dica: 'Deixe 0 se a renda é fixa. Renda instável muda a meta de reserva.' },
    { id: 'rendaConjuge', rotulo: 'Renda do cônjuge ou companheiro(a), se somam as contas', tipo: 'numero' },
  ]},
  { secao: 'Custos', campos: [
    { id: 'custoFixo', rotulo: 'Custo fixo mensal', tipo: 'numero', obrigatorio: true,
      dica: 'O que você é obrigado a pagar se a renda parar: moradia, contas, comida, transporte, remédio.' },
    { id: 'custoVariavel', rotulo: 'Gasto variável mensal (média)', tipo: 'numero',
      dica: 'Lazer, delivery, compras — o que muda de mês para mês.' },
    { id: 'dependentes', rotulo: 'Quantas pessoas dependem dessa renda', tipo: 'numero' },
  ]},
  { secao: 'Reserva', campos: [
    { id: 'reservaAtual', rotulo: 'Quanto você tem guardado e disponível hoje', tipo: 'numero',
      dica: 'Só o que dá para sacar em até um dia, sem perder valor.' },
    { id: 'aporteMensal', rotulo: 'Quanto consegue guardar por mês', tipo: 'numero' },
  ]},
  { secao: 'Objetivos', campos: [
    { id: 'objetivoPrincipal', rotulo: 'Qual é o seu objetivo principal', tipo: 'texto', obrigatorio: true,
      dica: 'Em uma frase. Ex.: "sair do cartão em 12 meses", "comprar um carro à vista".' },
    { id: 'prazoObjetivo', rotulo: 'Em quanto tempo você quer chegar lá (meses)', tipo: 'numero' },
    { id: 'maiorDificuldade', rotulo: 'O que mais te atrapalha hoje', tipo: 'longo',
      dica: 'Seja honesto. É isso que a conversa vai atacar.' },
    { id: 'jaTentou', rotulo: 'O que você já tentou e não funcionou', tipo: 'longo' },
  ]},
];

export const CAMPOS_PLANOS = CAMPOS.flatMap(s => s.campos);

export const STATUS = {
  rascunho:   { chave: 'rascunho',   rotulo: 'Em preenchimento', classe: 'st-aguardando' },
  enviado:    { chave: 'enviado',    rotulo: 'Enviado — em análise', classe: 'st-enviado' },
  agendado:   { chave: 'agendado',   rotulo: 'Conversa agendada', classe: 'st-enviado' },
  concluido:  { chave: 'concluido',  rotulo: 'Concluído', classe: 'st-concluido' },
};

/** O passo de agendamento só existe quando há URL configurada. */
export function agendamentoLigado() {
  return !!String(AGENDAMENTO.url || '').trim();
}

export function diagnosticoInicial() {
  return { status: 'rascunho', respostas: {}, dividas: [], criadoEm: null, enviadoEm: null };
}

/**
 * Valida o questionário.
 * `completude` é a fração de campos obrigatórios preenchidos — a barra de
 * progresso da tela sai daqui.
 */
export function validarDiagnostico(diag = diagnosticoInicial()) {
  const r = diag.respostas || {};
  const erros = [];
  const obrigatorios = CAMPOS_PLANOS.filter(c => c.obrigatorio);

  for (const c of obrigatorios) {
    const v = r[c.id];
    if (c.tipo === 'numero') {
      if (v == null || v === '' || !Number.isFinite(parseFloat(v))) {
        erros.push({ campo: c.id, mensagem: `Informe ${c.rotulo.toLowerCase()}.` });
      } else if (parseFloat(v) < 0) {
        erros.push({ campo: c.id, mensagem: `${c.rotulo} não pode ser negativo.` });
      }
    } else if (!String(v ?? '').trim()) {
      erros.push({ campo: c.id, mensagem: `Preencha: ${c.rotulo.toLowerCase()}.` });
    }
  }

  // Renda zero com custo informado é quase sempre erro de digitação.
  if (num(r.rendaLiquida) === 0 && num(r.custoFixo) > 0) {
    erros.push({ campo: 'rendaLiquida', mensagem: 'A renda está zerada mas há custo fixo informado. Confira o valor.' });
  }

  for (const [i, d] of (diag.dividas || []).entries()) {
    if (!String(d.nome || '').trim() && num(d.saldo) === 0) continue; // linha em branco: ignora
    if (num(d.saldo) <= 0) erros.push({ campo: `divida.${i}.saldo`, mensagem: `Dívida ${i + 1}: informe o saldo devedor.` });
    if (num(d.parcelaMinima) <= 0) erros.push({ campo: `divida.${i}.parcelaMinima`, mensagem: `Dívida ${i + 1}: informe a parcela mensal.` });
  }

  const preenchidos = obrigatorios.filter(c => {
    const v = r[c.id];
    return c.tipo === 'numero' ? Number.isFinite(parseFloat(v)) : !!String(v ?? '').trim();
  }).length;

  return {
    ok: erros.length === 0,
    erros,
    completude: obrigatorios.length ? arred4(preenchidos / obrigatorios.length) : 1,
    camposFaltando: obrigatorios.length - preenchidos,
  };
}

/** Dívidas válidas, no formato que planoQuitacao espera. */
export function dividasValidas(diag) {
  return (diag.dividas || [])
    .filter(d => num(d.saldo) > 0)
    .map((d, i) => ({
      nome: String(d.nome || `Dívida ${i + 1}`).trim() || `Dívida ${i + 1}`,
      saldo: num(d.saldo),
      // A pessoa digita em porcentagem; o cálculo usa decimal.
      jurosMensal: num(d.jurosMensalPct) / 100,
      parcelaMinima: num(d.parcelaMinima),
    }));
}

/**
 * Monta o resumo que o especialista lê antes da conversa.
 * Além dos números, devolve `pontosDeAtencao`: o que olhar primeiro.
 */
export function resumirDiagnostico(diag = diagnosticoInicial()) {
  const r = diag.respostas || {};

  const rendaLiquida = num(r.rendaLiquida);
  const rendaVariavel = num(r.rendaVariavel);
  const rendaConjuge = num(r.rendaConjuge);
  const rendaTotal = arred(rendaLiquida + rendaConjuge);

  const custoFixo = num(r.custoFixo);
  const custoVariavel = num(r.custoVariavel);
  const custoTotal = arred(custoFixo + custoVariavel);

  const dividas = dividasValidas(diag);
  const totalDividas = arred(dividas.reduce((s, d) => s + d.saldo, 0));
  const parcelasDividas = arred(dividas.reduce((s, d) => s + d.parcelaMinima, 0));
  const jurosMaisAlto = dividas.reduce((mx, d) => Math.max(mx, d.jurosMensal), 0);

  const sobra = arred(rendaTotal - custoTotal - parcelasDividas);

  // Renda instável puxa a meta de reserva para 6 meses como piso.
  const rendaInstavel = rendaLiquida > 0 && (rendaVariavel / Math.max(rendaLiquida, 1)) >= 0.3;
  const reserva = calcularReserva({
    custoFixoMensal: custoFixo,
    reservaAtual: num(r.reservaAtual),
    aporteMensal: num(r.aporteMensal),
    mesesMinimo: rendaInstavel ? 6 : PARAMETROS.reservaMesesMinimo,
    mesesIdeal: rendaInstavel ? 12 : PARAMETROS.reservaMesesIdeal,
  });

  const plano = dividas.length
    ? compararMetodos(dividas, { aporteExtraMensal: Math.max(0, sobra) })
    : null;

  const comprometido = rendaTotal > 0 ? arred4((custoTotal + parcelasDividas) / rendaTotal) : null;
  const dividaSobreRenda = rendaTotal > 0 ? arred4(totalDividas / (rendaTotal * 12)) : null;

  // ── Pontos de atenção, do mais grave para o menos ──
  const pontosDeAtencao = [];
  if (sobra < 0) {
    pontosDeAtencao.push({
      gravidade: 'alta',
      titulo: 'Orçamento no vermelho',
      detalhe: `Falta R$ ${Math.abs(sobra).toLocaleString('pt-BR', { minimumFractionDigits: 2 })} por mês para fechar as contas. ` +
        'Enquanto isso não virar, qualquer plano de dívida é teórico.',
    });
  }
  if (jurosMaisAlto >= PARAMETROS.jurosAltoMensal) {
    const cara = dividas.find(d => d.jurosMensal === jurosMaisAlto);
    pontosDeAtencao.push({
      gravidade: 'alta',
      titulo: 'Dívida de juro muito alto',
      detalhe: `"${cara.nome}" está a ${(jurosMaisAlto * 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}% ao mês. ` +
        'Renegociar essa taxa muda mais o resultado do que qualquer método de quitação.',
    });
  }
  if (plano && !plano.bolaDeNeve.quitaTudo) {
    pontosDeAtencao.push({
      gravidade: 'alta',
      titulo: 'A dívida não fecha com o valor disponível',
      detalhe: 'Com a sobra atual, nenhum método quita a dívida: os juros crescem mais rápido que o pagamento. ' +
        'A conversa precisa tratar de renegociação ou de aumento de renda antes do plano.',
    });
  }
  if (reserva.reservaAtual <= 0) {
    pontosDeAtencao.push({
      gravidade: 'media',
      titulo: 'Sem reserva de emergência',
      detalhe: 'Qualquer imprevisto hoje vira dívida nova. Uma reserva mínima precisa entrar no plano.',
    });
  }
  if (rendaInstavel) {
    pontosDeAtencao.push({
      gravidade: 'media',
      titulo: 'Renda instável',
      detalhe: `${Math.round(rendaVariavel / Math.max(rendaLiquida, 1) * 100)}% da renda é variável. ` +
        'A meta de reserva foi ajustada para 6 meses de piso.',
    });
  }
  if (comprometido != null && comprometido > PARAMETROS.metaRendaComprometida) {
    pontosDeAtencao.push({
      gravidade: 'media',
      titulo: 'Renda muito comprometida',
      detalhe: `${Math.round(comprometido * 100)}% da renda já tem destino antes de qualquer escolha. ` +
        `Acima de ${Math.round(PARAMETROS.metaRendaComprometida * 100)}% não sobra folga para imprevisto.`,
    });
  }
  if (num(r.dependentes) >= 2 && reserva.mesesCobertos < 3) {
    pontosDeAtencao.push({
      gravidade: 'media',
      titulo: 'Dependentes sem colchão',
      detalhe: `${num(r.dependentes)} pessoas dependem desta renda e a reserva cobre ` +
        `${reserva.mesesCobertos.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} meses.`,
    });
  }

  return {
    renda: { liquida: rendaLiquida, variavel: rendaVariavel, conjuge: rendaConjuge, total: rendaTotal, instavel: rendaInstavel },
    custos: { fixo: custoFixo, variavel: custoVariavel, total: custoTotal, dependentes: num(r.dependentes) },
    dividas: { itens: dividas, quantidade: dividas.length, total: totalDividas, parcelas: parcelasDividas, jurosMaisAlto },
    sobra,
    comprometido,
    dividaSobreRendaAnual: dividaSobreRenda,
    reserva,
    plano,
    objetivo: {
      principal: String(r.objetivoPrincipal || '').trim(),
      prazoMeses: num(r.prazoObjetivo) || null,
      maiorDificuldade: String(r.maiorDificuldade || '').trim(),
      jaTentou: String(r.jaTentou || '').trim(),
    },
    pontosDeAtencao: pontosDeAtencao.sort((a, b) =>
      (a.gravidade === 'alta' ? 0 : 1) - (b.gravidade === 'alta' ? 0 : 1)),
    agendamentoLigado: agendamentoLigado(),
  };
}

/** Próximo status do fluxo — pula o agendamento quando ele está desligado. */
export function proximoStatus(atual) {
  if (atual === 'rascunho') return 'enviado';
  if (atual === 'enviado') return agendamentoLigado() ? 'agendado' : 'concluido';
  if (atual === 'agendado') return 'concluido';
  return 'concluido';
}

export function rotuloStatus(chave) {
  return (STATUS[chave] || STATUS.rascunho).rotulo;
}
