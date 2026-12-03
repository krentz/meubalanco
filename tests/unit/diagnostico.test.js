// Diagnóstico: validação do questionário, resumo para o especialista e PDF.
import { describe, it, expect } from 'vitest';
import {
  CAMPOS, CAMPOS_PLANOS, STATUS, diagnosticoInicial, validarDiagnostico,
  resumirDiagnostico, dividasValidas, proximoStatus, rotuloStatus, agendamentoLigado,
} from '../../js/lib/diagnostico.js';
import { montarPDF } from '../../js/lib/pdf-diagnostico.js';

const base = (extra = {}) => ({
  status: 'rascunho',
  respostas: {
    rendaLiquida: 6000, rendaVariavel: 0, rendaConjuge: 0,
    custoFixo: 3000, custoVariavel: 900, dependentes: 1,
    reservaAtual: 1500, aporteMensal: 400,
    objetivoPrincipal: 'Quitar o cartão', prazoObjetivo: 12,
    maiorDificuldade: 'Gasto sem perceber', jaTentou: 'Planilha',
    ...(extra.respostas || {}),
  },
  dividas: extra.dividas !== undefined ? extra.dividas
    : [{ nome: 'Cartão', saldo: 4000, jurosMensalPct: 12, parcelaMinima: 300 }],
});

describe('estrutura do questionário', () => {
  it('cobre renda, custos, reserva e objetivos', () => {
    expect(CAMPOS.map(s => s.secao)).toEqual(['Renda', 'Custos', 'Reserva', 'Objetivos']);
  });

  it('todo campo tem id, rótulo e tipo conhecido', () => {
    for (const c of CAMPOS_PLANOS) {
      expect(c.id).toBeTruthy();
      expect(c.rotulo).toBeTruthy();
      expect(['numero', 'texto', 'longo']).toContain(c.tipo);
    }
  });

  it('os ids não se repetem', () => {
    const ids = CAMPOS_PLANOS.map(c => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('validarDiagnostico', () => {
  it('aceita um questionário completo', () => {
    const v = validarDiagnostico(base());
    expect(v.ok).toBe(true);
    expect(v.erros).toEqual([]);
    expect(v.completude).toBe(1);
  });

  it('cobra os campos obrigatórios', () => {
    const v = validarDiagnostico(diagnosticoInicial());
    expect(v.ok).toBe(false);
    expect(v.completude).toBe(0);
    expect(v.erros.length).toBeGreaterThan(0);
  });

  it('a completude acompanha o preenchimento', () => {
    const parcial = base({ respostas: { custoFixo: '', objetivoPrincipal: '' } });
    const v = validarDiagnostico(parcial);
    expect(v.ok).toBe(false);
    expect(v.completude).toBeGreaterThan(0);
    expect(v.completude).toBeLessThan(1);
    expect(v.camposFaltando).toBe(2);
  });

  it('rejeita valor negativo', () => {
    const v = validarDiagnostico(base({ respostas: { rendaLiquida: -100 } }));
    expect(v.ok).toBe(false);
    expect(v.erros.some(e => e.campo === 'rendaLiquida')).toBe(true);
  });

  it('desconfia de renda zerada com custo informado', () => {
    const v = validarDiagnostico(base({ respostas: { rendaLiquida: 0 } }));
    expect(v.erros.some(e => /zerada/.test(e.mensagem))).toBe(true);
  });

  it('cobra saldo e parcela de cada dívida informada', () => {
    const v = validarDiagnostico(base({ dividas: [{ nome: 'Cartão', saldo: 0, parcelaMinima: 0 }] }));
    expect(v.ok).toBe(false);
    expect(v.erros.some(e => /saldo devedor/.test(e.mensagem))).toBe(true);
  });

  it('linha de dívida totalmente em branco é ignorada, não vira erro', () => {
    const v = validarDiagnostico(base({ dividas: [{ nome: '', saldo: '', parcelaMinima: '' }] }));
    expect(v.ok).toBe(true);
  });

  it('não ter dívida nenhuma é válido', () => {
    expect(validarDiagnostico(base({ dividas: [] })).ok).toBe(true);
  });
});

describe('dividasValidas', () => {
  it('converte o juro de porcentagem para decimal', () => {
    const [d] = dividasValidas(base({ dividas: [{ nome: 'X', saldo: 1000, jurosMensalPct: 12, parcelaMinima: 100 }] }));
    expect(d.jurosMensal).toBe(0.12);
  });

  it('descarta dívida sem saldo', () => {
    expect(dividasValidas(base({ dividas: [{ nome: 'Y', saldo: 0, parcelaMinima: 50 }] }))).toEqual([]);
  });

  it('dá nome a dívida sem nome', () => {
    const [d] = dividasValidas(base({ dividas: [{ saldo: 500, parcelaMinima: 50 }] }));
    expect(d.nome).toBe('Dívida 1');
  });
});

describe('resumirDiagnostico — números', () => {
  const r = resumirDiagnostico(base());

  it('soma renda e custo total', () => {
    expect(r.renda.total).toBe(6000);
    expect(r.custos.total).toBe(3900);
  });

  it('a sobra desconta também as parcelas de dívida', () => {
    expect(r.sobra).toBe(6000 - 3900 - 300);
  });

  it('a renda comprometida inclui as parcelas', () => {
    expect(r.comprometido).toBeCloseTo((3900 + 300) / 6000, 4);
  });

  it('soma a renda do cônjuge quando as contas são juntas', () => {
    const r2 = resumirDiagnostico(base({ respostas: { rendaConjuge: 3000 } }));
    expect(r2.renda.total).toBe(9000);
  });

  it('calcula a meta de reserva sobre o custo FIXO', () => {
    expect(r.reserva.metaMinima).toBe(9000);  // 3 × 3000
    expect(r.reserva.metaIdeal).toBe(18000);
  });

  it('simula a quitação usando a sobra como aporte extra', () => {
    expect(r.plano).not.toBeNull();
    expect(r.plano.bolaDeNeve.orcamentoMensal).toBe(300 + Math.max(0, r.sobra));
  });

  it('sem dívida, não monta plano', () => {
    expect(resumirDiagnostico(base({ dividas: [] })).plano).toBeNull();
  });

  it('a razão dívida/renda anual é informada', () => {
    expect(r.dividaSobreRendaAnual).toBeCloseTo(4000 / (6000 * 12), 4);
  });
});

describe('resumirDiagnostico — renda instável', () => {
  it('30% ou mais de renda variável puxa a meta de reserva para 6 meses', () => {
    const r = resumirDiagnostico(base({ respostas: { rendaLiquida: 6000, rendaVariavel: 2500 } }));
    expect(r.renda.instavel).toBe(true);
    expect(r.reserva.mesesMinimo).toBe(6);
    expect(r.reserva.mesesIdeal).toBe(12);
    expect(r.pontosDeAtencao.some(p => /instável/i.test(p.titulo))).toBe(true);
  });

  it('renda estável mantém 3 e 6 meses', () => {
    const r = resumirDiagnostico(base({ respostas: { rendaVariavel: 200 } }));
    expect(r.renda.instavel).toBe(false);
    expect(r.reserva.mesesMinimo).toBe(3);
  });
});

describe('resumirDiagnostico — pontos de atenção', () => {
  it('aponta orçamento no vermelho como gravidade alta', () => {
    const r = resumirDiagnostico(base({ respostas: { custoFixo: 5500, custoVariavel: 1200 } }));
    const p = r.pontosDeAtencao.find(x => /vermelho/i.test(x.titulo));
    expect(p).toBeTruthy();
    expect(p.gravidade).toBe('alta');
  });

  it('aponta dívida de juro muito alto', () => {
    const r = resumirDiagnostico(base({ dividas: [{ nome: 'Rotativo', saldo: 5000, jurosMensalPct: 14, parcelaMinima: 400 }] }));
    const p = r.pontosDeAtencao.find(x => /juro muito alto/i.test(x.titulo));
    expect(p.gravidade).toBe('alta');
    expect(p.detalhe).toContain('Rotativo');
    expect(p.detalhe).toContain('14');
  });

  it('não aponta juro alto quando a taxa é baixa', () => {
    const r = resumirDiagnostico(base({ dividas: [{ nome: 'Consignado', saldo: 5000, jurosMensalPct: 1.8, parcelaMinima: 400 }] }));
    expect(r.pontosDeAtencao.some(x => /juro muito alto/i.test(x.titulo))).toBe(false);
  });

  it('avisa quando não há reserva nenhuma', () => {
    const r = resumirDiagnostico(base({ respostas: { reservaAtual: 0 } }));
    expect(r.pontosDeAtencao.some(x => /Sem reserva/i.test(x.titulo))).toBe(true);
  });

  it('avisa quando a dívida não fecha com a sobra disponível', () => {
    const r = resumirDiagnostico(base({
      respostas: { rendaLiquida: 3000, custoFixo: 2500, custoVariavel: 300 },
      dividas: [{ nome: 'Rotativo', saldo: 20000, jurosMensalPct: 15, parcelaMinima: 150 }],
    }));
    expect(r.pontosDeAtencao.some(x => /não fecha/i.test(x.titulo))).toBe(true);
  });

  it('os pontos de gravidade alta vêm primeiro', () => {
    const r = resumirDiagnostico(base({
      respostas: { custoFixo: 5500, custoVariavel: 1200, reservaAtual: 0 },
      dividas: [{ nome: 'Rotativo', saldo: 9000, jurosMensalPct: 14, parcelaMinima: 500 }],
    }));
    const graves = r.pontosDeAtencao.filter(p => p.gravidade === 'alta');
    expect(graves.length).toBeGreaterThan(0);
    expect(r.pontosDeAtencao.slice(0, graves.length).every(p => p.gravidade === 'alta')).toBe(true);
  });

  it('situação saudável gera poucos ou nenhum alerta grave', () => {
    const r = resumirDiagnostico(base({
      respostas: { rendaLiquida: 12000, custoFixo: 3000, custoVariavel: 1500, reservaAtual: 20000, aporteMensal: 2000 },
      dividas: [],
    }));
    expect(r.pontosDeAtencao.filter(p => p.gravidade === 'alta')).toEqual([]);
  });

  it('questionário vazio não quebra o resumo', () => {
    const r = resumirDiagnostico(diagnosticoInicial());
    expect(r.renda.total).toBe(0);
    expect(r.sobra).toBe(0);
    expect(r.comprometido).toBeNull();
    expect(Array.isArray(r.pontosDeAtencao)).toBe(true);
  });
});

describe('fluxo de status — sem agendamento configurado', () => {
  it('o agendamento está desligado por padrão', () => {
    expect(agendamentoLigado()).toBe(false);
  });

  it('rascunho → enviado → concluído, sem passo de agendar', () => {
    expect(proximoStatus('rascunho')).toBe('enviado');
    expect(proximoStatus('enviado')).toBe('concluido');
  });

  it('o resumo informa que o agendamento está desligado', () => {
    expect(resumirDiagnostico(base()).agendamentoLigado).toBe(false);
  });

  it('todo status tem rótulo em português', () => {
    for (const chave of Object.keys(STATUS)) {
      expect(rotuloStatus(chave)).toBeTruthy();
      expect(STATUS[chave].classe).toMatch(/^st-/);
    }
  });

  it('status desconhecido cai no rótulo de rascunho em vez de quebrar', () => {
    expect(rotuloStatus('inexistente')).toBe(STATUS.rascunho.rotulo);
  });
});

describe('PDF do diagnóstico', () => {
  const html = montarPDF({
    resumo: resumirDiagnostico(base()),
    respostas: base().respostas,
    identificacao: { nome: 'Fulano de Tal', email: 'fulano@exemplo.test' },
    geradoEm: new Date('2026-11-22T12:00:00Z'),
  });

  it('traz todas as seções que o especialista precisa', () => {
    for (const secao of ['Situação em números', 'Renda e custos', 'Dívidas',
      'Simulação de quitação', 'Reserva de emergência', 'O que a pessoa disse']) {
      expect(html).toContain(secao);
    }
  });

  it('identifica de quem é o diagnóstico', () => {
    expect(html).toContain('Fulano de Tal');
    expect(html).toContain('fulano@exemplo.test');
  });

  it('traz os números formatados em real', () => {
    expect(html).toContain('R$ 6.000,00');
    expect(html).toContain('R$ 3.900,00');
  });

  it('inclui a ressalva da CVM', () => {
    expect(html).toContain('CVM');
    expect(html).toContain('Não constitui recomendação de');
  });

  it('deixa claro que os valores são declarados, não verificados', () => {
    expect(html).toContain('declarados, não verificados');
  });

  it('escapa HTML vindo das respostas da pessoa', () => {
    const malicioso = montarPDF({
      resumo: resumirDiagnostico(base({
        respostas: { objetivoPrincipal: '<script>alert(1)</script>' },
      })),
      respostas: {}, identificacao: { nome: '<img src=x onerror=alert(1)>' },
    });
    expect(malicioso).not.toContain('<script>alert(1)</script>');
    expect(malicioso).not.toContain('<img src=x onerror');
    expect(malicioso).toContain('&lt;script&gt;');
  });

  it('mostra os pontos de atenção quando existem', () => {
    const comAlerta = montarPDF({
      resumo: resumirDiagnostico(base({ respostas: { reservaAtual: 0 } })),
      respostas: {}, identificacao: {},
    });
    expect(comAlerta).toContain('Pontos de atenção');
    expect(comAlerta).toContain('Sem reserva de emergência');
  });

  it('funciona sem dívida nenhuma', () => {
    const semDivida = montarPDF({
      resumo: resumirDiagnostico(base({ dividas: [] })),
      respostas: {}, identificacao: {},
    });
    expect(semDivida).toContain('Sem dívidas informadas');
    expect(semDivida).not.toContain('Simulação de quitação');
  });

  it('avisa no PDF quando a dívida não fecha', () => {
    const impagavel = montarPDF({
      resumo: resumirDiagnostico(base({
        respostas: { rendaLiquida: 3000, custoFixo: 2500, custoVariavel: 300 },
        dividas: [{ nome: 'Rotativo', saldo: 20000, jurosMensalPct: 15, parcelaMinima: 150 }],
      })),
      respostas: {}, identificacao: {},
    });
    expect(impagavel).toContain('não fecha com o valor disponível');
  });

  it('questionário vazio gera PDF sem quebrar', () => {
    expect(() => montarPDF({
      resumo: resumirDiagnostico(diagnosticoInicial()), respostas: {}, identificacao: {},
    })).not.toThrow();
  });
});
