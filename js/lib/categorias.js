// ── Categorização por regras locais ──────────────────────────────────────────
// Sem IA e sem rede: casamento de padrões sobre a descrição normalizada.
// As regras do usuário (editáveis na interface) entram ANTES das padrão, então
// ele sempre consegue sobrepor o que o app decidiu.

import { normalizarTexto } from './valores.js';
import { descricaoSemParcela } from './parcelas.js';

export const CATEGORIAS = [
  'Moradia', 'Mercado', 'Alimentação', 'Transporte', 'Saúde', 'Educação',
  'Lazer', 'Assinaturas', 'Vestuário', 'Serviços', 'Encargos', 'Impostos',
  'Transferências', 'Renda', 'Outros',
];

/**
 * Regras padrão. `termos` são comparados contra a descrição normalizada
 * (sem acento, maiúscula). A ordem importa: a primeira que casa vence.
 * Encargos vem primeiro de propósito — "JUROS" tem de ganhar de qualquer outra.
 */
export const REGRAS_PADRAO = [
  { categoria: 'Encargos', termos: ['JUROS', 'IOF', 'ENCARGO', 'MULTA', 'MORA', 'ATRASO', 'ANUIDADE', 'TARIFA', 'TAXA DE', 'ROTATIVO', 'SAQUE PARCELADO'] },
  { categoria: 'Impostos', termos: ['IPTU', 'IPVA', 'IRPF', 'DARF', 'IMPOSTO', 'INSS', 'LICENCIAMENTO', 'DPVAT'] },
  { categoria: 'Assinaturas', termos: ['NETFLIX', 'SPOTIFY', 'AMAZON PRIME', 'PRIME VIDEO', 'DISNEY', 'HBO', 'MAX ', 'GLOBOPLAY', 'PARAMOUNT', 'APPLE COM', 'APPLE TV', 'ICLOUD', 'GOOGLE ONE', 'YOUTUBE PREMIUM', 'DEEZER', 'KINDLE', 'AUDIBLE', 'CRUNCHYROLL', 'TIDAL', 'DROPBOX', 'NOTION', 'CANVA', 'ADOBE', 'MICROSOFT 365', 'OFFICE 365', 'CHATGPT', 'OPENAI', 'GITHUB', 'LINKEDIN PREMIUM', 'DUOLINGO', 'STRAVA', 'PLAYSTATION', 'XBOX', 'NINTENDO', 'TWITCH', 'PATREON', 'ASSINATURA', 'MENSALIDADE', 'PLANO MENSAL'] },
  { categoria: 'Moradia', termos: ['ALUGUEL', 'CONDOMINIO', 'ENERGIA', 'ELETRICA', 'LIGHT', 'ENEL', 'CEMIG', 'COPEL', 'CELESC', 'SABESP', 'COPASA', 'SANEPAR', 'CASAN', 'AGUA E ESGOTO', 'COMGAS', 'GAS NATURAL', 'INTERNET', 'FIBRA', 'VIVO FIBRA', 'CLARO', 'OI FIBRA', 'TIM ', 'VIVO ', 'NET CLARO', 'IPTU', 'FINANCIAMENTO IMOB', 'SEGURO RESIDENCIAL'] },
  { categoria: 'Mercado', termos: ['SUPERMERCADO', 'MERCADO', 'HIPER', 'ATACADAO', 'ASSAI', 'CARREFOUR', 'PAO DE ACUCAR', 'EXTRA', 'BIG ', 'SENDAS', 'GUANABARA', 'ZAFFARI', 'ANGELONI', 'CONDOR', 'MUFFATO', 'BISTEK', 'FORT ATACADISTA', 'COMPER', 'SAMS CLUB', 'MERCEARIA', 'EMPORIO', 'HORTIFRUTI', 'ACOUGUE', 'PADARIA', 'PANIFICADORA'] },
  { categoria: 'Alimentação', termos: ['IFOOD', 'RAPPI', 'UBER EATS', 'JAMES DELIVERY', 'RESTAURANTE', 'LANCHONETE', 'PIZZARIA', 'HAMBURG', 'BURGER', 'MCDONALD', 'BK ', 'BURGER KING', 'SUBWAY', 'HABIBS', 'GIRAFFAS', 'OUTBACK', 'COFFEE', 'CAFE', 'STARBUCKS', 'SORVETE', 'ACAI', 'BAR E ', 'CHURRASC', 'SUSHI', 'TEMAKI', 'COMIDA'] },
  { categoria: 'Transporte', termos: ['UBER', '99 ', '99POP', '99APP', 'CABIFY', 'TAXI', 'POSTO', 'SHELL', 'IPIRANGA', 'PETROBRAS', 'BR MANIA', 'ALE COMBUST', 'COMBUSTIVEL', 'GASOLINA', 'ETANOL', 'ESTACIONAMENTO', 'ZONA AZUL', 'PEDAGIO', 'SEM PARAR', 'CONECTCAR', 'VELOE', 'METRO', 'CPTM', 'BILHETE UNICO', 'RIOCARD', 'ONIBUS', 'PASSAGEM', 'LATAM', 'GOL LINHAS', 'AZUL LINHAS', 'LOCALIZA', 'MOVIDA', 'UNIDAS', 'OFICINA', 'AUTO PECAS', 'PNEU', 'IPVA', 'SEGURO AUTO'] },
  { categoria: 'Saúde', termos: ['FARMACIA', 'DROGARIA', 'DROGASIL', 'RAIA', 'PACHECO', 'PANVEL', 'SAO JOAO', 'ULTRAFARMA', 'UNIMED', 'AMIL', 'BRADESCO SAUDE', 'SULAMERICA', 'HAPVIDA', 'NOTREDAME', 'PORTO SEGURO SAUDE', 'ODONTO', 'DENTISTA', 'CLINICA', 'HOSPITAL', 'LABORATORIO', 'EXAME', 'CONSULTA', 'PSICOLOG', 'TERAPIA', 'FISIOTERAPIA', 'OTICA', 'VETERINARI'] },
  { categoria: 'Educação', termos: ['ESCOLA', 'COLEGIO', 'FACULDADE', 'UNIVERSIDADE', 'CURSO', 'UDEMY', 'ALURA', 'COURSERA', 'HOTMART', 'KIWIFY', 'EDUZZ', 'LIVRARIA', 'MATERIAL ESCOLAR', 'MENSALIDADE ESCOLAR', 'IDIOMAS', 'WIZARD', 'CCAA', 'CNA ', 'FISK'] },
  { categoria: 'Lazer', termos: ['CINEMA', 'CINEMARK', 'KINOPLEX', 'UCI ', 'TEATRO', 'SHOW', 'INGRESSO', 'SYMPLA', 'EVENTIM', 'TICKET360', 'ACADEMIA', 'SMART FIT', 'BLUEFIT', 'SELFIT', 'PANOBIANCO', 'CROSSFIT', 'PILATES', 'GYMPASS', 'TOTALPASS', 'WELLHUB', 'VIAGEM', 'HOTEL', 'POUSADA', 'AIRBNB', 'BOOKING', 'DECOLAR', 'STEAM', 'EPIC GAMES', 'RIOT', 'BLIZZARD'] },
  { categoria: 'Vestuário', termos: ['RENNER', 'RIACHUELO', 'C&A', 'CEA ', 'MARISA', 'ZARA', 'HERING', 'CALVIN KLEIN', 'NIKE', 'ADIDAS', 'CENTAURO', 'DECATHLON', 'NETSHOES', 'CALCADO', 'SAPATARIA', 'BOUTIQUE', 'MODA', 'CONFECCOES'] },
  { categoria: 'Serviços', termos: ['CORREIOS', 'CARTORIO', 'DESPACHANTE', 'CONTADOR', 'ADVOGAD', 'LAVANDERIA', 'CABELEIREIRO', 'BARBEARIA', 'SALAO', 'MANICURE', 'ESTETICA', 'CHAVEIRO', 'ENCANADOR', 'ELETRICISTA', 'DIARISTA', 'MERCADO LIVRE', 'MERCADOLIVRE', 'AMAZON BR', 'AMERICANAS', 'MAGAZINE LUIZA', 'MAGALU', 'CASAS BAHIA', 'SHOPEE', 'ALIEXPRESS', 'SHEIN'] },
  { categoria: 'Transferências', termos: ['PIX', 'TED ', 'DOC ', 'TRANSFERENCIA', 'TRANSFERIDO', 'PAGAMENTO RECEBIDO', 'PAGAMENTO DE FATURA', 'RESGATE', 'APLICACAO'] },
  { categoria: 'Renda', termos: ['SALARIO', 'PROVENTO', 'VENCIMENTO', 'PRO LABORE', 'FERIAS', 'DECIMO TERCEIRO', '13 SALARIO', 'PLR', 'BONUS', 'COMISSAO', 'FREELA', 'FREELANCE', 'HONORARIO', 'RENDIMENTO', 'DIVIDENDO', 'ALUGUEL RECEBIDO', 'RESTITUICAO', 'REEMBOLSO', 'VALE ALIMENTACAO', 'VALE REFEICAO', 'VR ', 'VA ', 'CAJU', 'FLASH BENEF', 'TICKET REST'] },
];

/**
 * Monta a lista de regras efetiva: as do usuário primeiro (podem sobrepor),
 * depois as padrão.
 * @param {Array<{categoria:string, termos:string[]}>} regrasUsuario
 */
export function montarRegras(regrasUsuario = []) {
  const usuario = (regrasUsuario || [])
    .filter(r => r && r.categoria && Array.isArray(r.termos) && r.termos.length)
    .map(r => ({ categoria: r.categoria, termos: r.termos.map(t => normalizarTexto(t)).filter(Boolean), origem: 'usuario' }));
  const padrao = REGRAS_PADRAO.map(r => ({ ...r, termos: r.termos.map(normalizarTexto), origem: 'padrao' }));
  return [...usuario, ...padrao];
}

/**
 * Categoriza uma descrição. Devolve { categoria, confianca, regra }.
 * `confianca`:
 *   'usuario' → regra que o próprio cliente escreveu
 *   'alta'    → casou um termo específico (nome de estabelecimento)
 *   'baixa'   → caiu em Outros
 *
 * Ao empatar, vence o termo MAIS LONGO: "MERCADO LIVRE" (Serviços) tem de
 * ganhar de "MERCADO" (Mercado), senão todo marketplace vira supermercado.
 */
export function categorizar(descricao, regras = montarRegras()) {
  const texto = normalizarTexto(descricao);
  if (!texto) return { categoria: 'Outros', confianca: 'baixa', regra: null };

  let melhor = null;
  for (const regra of regras) {
    for (const termo of regra.termos) {
      if (!termo || !texto.includes(termo)) continue;
      const peso = (regra.origem === 'usuario' ? 10000 : 0) + termo.length;
      if (!melhor || peso > melhor.peso) melhor = { regra, termo, peso };
    }
    // Regra do usuário que já casou é decisiva: não procura mais.
    if (melhor && melhor.regra.origem === 'usuario') break;
  }

  if (!melhor) return { categoria: 'Outros', confianca: 'baixa', regra: null };
  return {
    categoria: melhor.regra.categoria,
    confianca: melhor.regra.origem === 'usuario' ? 'usuario' : 'alta',
    regra: melhor.termo,
  };
}

/** Categoriza uma lista de transações, devolvendo cópias com `categoria`. */
export function categorizarTransacoes(transacoes, regrasUsuario = []) {
  const regras = montarRegras(regrasUsuario);
  return transacoes.map(t => {
    const c = categorizar(t.descricao, regras);
    return { ...t, categoria: c.categoria, categoriaConfianca: c.confianca, categoriaRegra: c.regra };
  });
}

/** Soma por categoria, só das saídas, ordenado do maior para o menor. */
export function totaisPorCategoria(transacoes) {
  const mapa = new Map();
  for (const t of transacoes) {
    if (t.valor >= 0) continue; // só gasto
    const cat = t.categoria || 'Outros';
    const atual = mapa.get(cat) || { categoria: cat, total: 0, quantidade: 0 };
    atual.total += Math.abs(t.valor);
    atual.quantidade += 1;
    mapa.set(cat, atual);
  }
  return [...mapa.values()]
    .map(c => ({ ...c, total: arred(c.total) }))
    .sort((a, b) => b.total - a.total);
}

/** Soma por estabelecimento (descrição normalizada), só das saídas. */
export function totaisPorEstabelecimento(transacoes, limite = 10) {
  const mapa = new Map();
  for (const t of transacoes) {
    if (t.valor >= 0) continue;
    // descricaoSemParcela PRIMEIRO: normalizarTexto troca a barra por espaço,
    // então depois dela "Sofa - 1/10" e "Sofa - 2/10" não dariam mais a mesma chave.
    const chave = normalizarTexto(descricaoSemParcela(t.descricao)) || 'SEM DESCRICAO';
    const atual = mapa.get(chave) || { estabelecimento: descricaoSemParcela(t.descricao) || t.descricao, chave, total: 0, quantidade: 0 };
    atual.total += Math.abs(t.valor);
    atual.quantidade += 1;
    mapa.set(chave, atual);
  }
  return [...mapa.values()]
    .map(e => ({ ...e, total: arred(e.total) }))
    .sort((a, b) => b.total - a.total)
    .slice(0, limite);
}

const arred = n => Math.round(n * 100) / 100;
