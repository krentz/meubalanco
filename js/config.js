// ╔══════════════════════════════════════════════════════════════════════════════
// ║  CONFIGURAÇÃO DO PRODUTO — é aqui que você edita preços, links e IDs.
// ║  Este arquivo vai para o navegador, então NÃO coloque segredo nenhum aqui.
// ║  (Chave do webhook da Cakto, hottok da Hotmart: ficam em secrets das Functions.)
// ║
// ║  O mapeamento "produto vendido → acesso liberado" NÃO fica aqui: fica em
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
 * O que está à venda hoje: o app e o Raio-X da Fatura juntos, num produto só
 * da Cakto ("Meu Balanço Completo"). As telas de venda do app e do Raio-X
 * levam para o mesmo checkout. No servidor, esse produto é o `completo` de
 * functions/produtos.js, que libera `app_basico` + `raio_x`.
 *
 * Para voltar a vender separado: crie os produtos na Cakto, mapeie cada um em
 * functions/produtos.js e troque o checkoutUrl de cada item abaixo.
 */
const COMPLETO = {
  nome: 'Meu Balanço Completo',
  preco: 47,
  precoLabel: 'R$ 47',
  checkoutUrl: 'https://pay.cakto.com.br/3fnmyy9_1423854',
};

/**
 * A escada de produtos. `acessos` é o que a compra libera.
 * `checkoutUrl` é o link de pagamento na Cakto.
 *
 * `ativo` diz se o produto está à venda (na vitrine). Com `ativo: false`, a aba
 * dele some do app para quem não comprou; quem tem o acesso continua vendo e
 * usando normalmente. Não mexe em acesso nem em segurança: só no que aparece.
 */
export const PRODUTOS = {
  app_basico: {
    ...COMPLETO,
    chamada: 'O app para controlar entradas, saídas e contas fixas, junto com o Raio-X da sua fatura.',
    acessos: [ACESSOS.APP_BASICO],
    ativo: true,
  },
  raio_x: {
    ...COMPLETO,
    chamada: 'O relatório completo da sua fatura, junto com o app para controlar o mês.',
    acessos: [ACESSOS.RAIO_X],
    ativo: true,
  },
  metodo: {
    nome: 'Método 30 dias',
    preco: 197,
    precoLabel: 'R$ 197',
    chamada: '4 semanas guiadas para sair do vermelho e montar sua reserva. Inclui o app.',
    acessos: [ACESSOS.METODO, ACESSOS.APP_BASICO],
    // Desde 11/12/2026 o Método vem junto com o Meu Balanço Completo: quem tem
    // app_basico ganha o acesso (ver normalizar() e temMetodo() nas Rules).
    // Fica fora da vitrine como produto avulso; quem tem o Completo vê a aba.
    ativo: false,
    checkoutUrl: '', // ← cole aqui o link de checkout do Método
  },
  diagnostico: {
    nome: 'Diagnóstico com especialista',
    preco: 397,
    precoLabel: 'R$ 397',
    chamada: 'Uma análise completa da sua situação, feita com você.',
    acessos: [ACESSOS.DIAGNOSTICO],
    // Fora da vitrine no lançamento: a escada começa com o Meu Balanço Completo.
    // Para colocar à venda, troque para `true` e preencha o checkoutUrl.
    ativo: false,
    checkoutUrl: '', // ← cole aqui o link de checkout do Diagnóstico
  },
};

/**
 * Agendamento do Diagnóstico (Calendly, Cal.com, Google Agenda...).
 * Deixado VAZIO de propósito: enquanto estiver assim, o app não mostra passo de
 * agendamento nenhum e o fluxo do Diagnóstico vai de "questionário" direto para
 * "aguardando análise". Preencher a URL liga o passo de agendar sem mais nada.
 */
/**
 * Produtos avulsos vendidos na Cakto, cada um com a sua página (sem login,
 * fora do app). Não entram em PRODUTOS porque não mexem em acesso nem nas
 * abas do app: servem às páginas que oferecem cada um (ex.: a trava da
 * prévia grátis do Raio-X).
 */
export const AVULSOS = {
  raio_x: {
    nome: 'Raio-X da Fatura',
    preco: 27,
    precoLabel: 'R$ 27',
    checkoutUrl: 'https://pay.cakto.com.br/3935css_1452136',
    pagina: '/raio-x-da-fatura/',
  },
  metodo: {
    nome: 'Método 30 dias',
    preco: 27,
    precoLabel: 'R$ 27',
    checkoutUrl: 'https://pay.cakto.com.br/xotnkdr_1450464',
    pagina: '/metodo-30-dias/',
  },
};

export const AGENDAMENTO = {
  url: '',
  duracaoMin: 60,
};

/**
 * Meta Pixel. Enquanto `id` estiver vazio, NENHUM evento é disparado e o script
 * do Facebook nem é carregado — nada de rastreamento acidental.
 */
export const PIXEL = {
  id: '29162368853464268', // Conjunto de dados "Meu Balanço" no Gerenciador de Eventos da Meta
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

export const SUPORTE = { email: 'suporte.meubalanco@gmail.com' };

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
