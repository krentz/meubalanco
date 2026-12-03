// ╔══════════════════════════════════════════════════════════════════════════════
// ║  CONFIGURAÇÃO DO PRODUTO — é aqui que você edita preços, links e IDs.
// ║  Este arquivo vai para o navegador, então NÃO coloque segredo nenhum aqui.
// ║  (Hottok da Hotmart, chaves de API privadas: ficam em secrets das Functions.)
// ║
// ║  O mapeamento "produto da Hotmart → acesso liberado" NÃO fica aqui: fica em
// ║  functions/produtos.js, no servidor, porque o cliente não pode ser a
// ║  autoridade sobre quem comprou o quê.
// ╚══════════════════════════════════════════════════════════════════════════════

/** Os quatro acessos (entitlements) que existem no sistema. */
export const ACESSOS = {
  APP_BASICO:  'app_basico',
  RAIO_X:      'raio_x',
  METODO:      'metodo',
  DIAGNOSTICO: 'diagnostico',
};

/**
 * A escada de produtos. `acessos` é o que a compra libera.
 * `checkoutUrl` é o link de pagamento da Hotmart — troque pelos seus quando
 * criar os produtos (ver RELATORIO.md, seção "O que configurar na Hotmart").
 */
export const PRODUTOS = {
  app_basico: {
    nome: 'Meu Balanço',
    preco: 27,
    precoLabel: 'R$ 27',
    chamada: 'Controle de entradas e saídas, recorrentes e relatórios.',
    acessos: [ACESSOS.APP_BASICO],
    checkoutUrl: 'https://pay.hotmart.com/O106585271M?bid=1783113593135',
  },
  raio_x: {
    nome: 'Raio-X da Fatura',
    preco: 37,
    precoLabel: 'R$ 37',
    chamada: 'Descubra em 2 minutos quanto a sua fatura esconde.',
    acessos: [ACESSOS.RAIO_X],
    checkoutUrl: '', // ← cole aqui o link de checkout do Raio-X
  },
  metodo: {
    nome: 'Método 30 dias',
    preco: 197,
    precoLabel: 'R$ 197',
    chamada: '4 semanas guiadas para sair do vermelho e montar sua reserva. Inclui o app.',
    acessos: [ACESSOS.METODO, ACESSOS.APP_BASICO],
    checkoutUrl: '', // ← cole aqui o link de checkout do Método
  },
  diagnostico: {
    nome: 'Diagnóstico com especialista',
    preco: 397,
    precoLabel: 'R$ 397',
    chamada: 'Uma análise completa da sua situação, feita com você.',
    acessos: [ACESSOS.DIAGNOSTICO],
    checkoutUrl: '', // ← cole aqui o link de checkout do Diagnóstico
  },
};

/**
 * Agendamento do Diagnóstico (Calendly, Cal.com, Google Agenda...).
 * Deixado VAZIO de propósito: enquanto estiver assim, o app não mostra passo de
 * agendamento nenhum e o fluxo do Diagnóstico vai de "questionário" direto para
 * "aguardando análise". Preencher a URL liga o passo de agendar sem mais nada.
 */
export const AGENDAMENTO = {
  url: '',
  duracaoMin: 60,
};

/**
 * Meta Pixel. Enquanto `id` estiver vazio, NENHUM evento é disparado e o script
 * do Facebook nem é carregado — nada de rastreamento acidental.
 */
export const PIXEL = {
  id: '',
  eventos: { pageView: 'PageView', verConteudo: 'ViewContent', iniciarCheckout: 'InitiateCheckout' },
};

/**
 * Firebase App Check (item 2 do SEGURANCA.md). Vazio = desligado.
 * Pegue o site key em Firebase Console → App Check → reCAPTCHA v3.
 * Ligue em modo monitor no Console ANTES de exigir enforce.
 */
export const APP_CHECK = { recaptchaSiteKey: '' };

/** Quem enxerga a área administrativa. Precisa bater com o allowlist das Firestore Rules. */
export const ADMINS = ['krentz.rafael@gmail.com'];

export const SUPORTE = { email: 'krentz.rafael@gmail.com' };

/** Parâmetros dos cálculos do Método (ajustáveis sem mexer na lógica). */
export const PARAMETROS = {
  // Meta de renda comprometida que o app já usava na barra do topo.
  metaRendaComprometida: 0.8,
  // Reserva de emergência, em meses de custo fixo.
  reservaMesesMinimo: 3,
  reservaMesesIdeal: 6,
  // Acima disso, uma dívida é tratada como "caríssima" e priorizada no plano.
  jurosAltoMensal: 0.05,
};

/**
 * Quanto de cada achado do Raio-X entra na estimativa de corte.
 * Fator 1 = 100% do valor é considerado economizável.
 * Os fatores são conservadores de propósito: prometer que a pessoa corta todas
 * as assinaturas é mentira, e uma estimativa furada queima a confiança no
 * produto na primeira vez que ela confere.
 */
export const FATORES_ECONOMIA = {
  encargos: 1.0,      // juros, multa, IOF por atraso: 100% evitável pagando em dia
  anuidade: 1.0,      // quase todo banco isenta se o cliente pedir
  assinaturas: 0.4,   // na prática a pessoa corta parte, não tudo
};
