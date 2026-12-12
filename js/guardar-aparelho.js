// ── "Guarde seu histórico": proteções das páginas avulsas ───────────────────
// As páginas avulsas (Raio-X do mês e Método 30 dias) não têm conta: o que a
// pessoa faz fica no localStorage do navegador. Navegador pode apagar isso —
// o Safari do iPhone apaga dados de site depois de 7 dias sem visita, e
// limpar o histórico também apaga. Este módulo junta as três defesas:
//   1. pedir ao navegador para não apagar (navigator.storage.persist);
//   2. cópia em arquivo (salvar e carregar);
//   3. instruções para pôr a página na tela de início (no iPhone, o app da
//      tela de início não entra na regra dos 7 dias).
// Não fala com servidor nenhum. Usado por js/revisao-ui.js e js/metodo-avulso.js.

const CHAVE_INFO = 'guardaAparelho:v1'; // sem prefixo mb_: o app sincroniza mb_* com a nuvem

const ehIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const ehAndroid = () => /Android/i.test(navigator.userAgent);
export const instalado = () =>
  (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;

function lerInfo() {
  try { return JSON.parse(localStorage.getItem(CHAVE_INFO) || '{}') || {}; } catch (e) { return {}; }
}
function gravarInfo(info) {
  try { localStorage.setItem(CHAVE_INFO, JSON.stringify(info)); } catch (e) {}
}

let pedido = null;
/** Pede ao navegador para não apagar os dados deste site. Chamar depois de guardar algo. */
export function pedirParaNaoApagar() {
  if (pedido) return pedido;
  pedido = (async () => {
    try {
      if (!navigator.storage || !navigator.storage.persist) return false;
      if (navigator.storage.persisted && await navigator.storage.persisted()) return true;
      return await navigator.storage.persist();
    } catch (e) { return false; }
  })();
  return pedido;
}

const ESTILO = `
.guarda{background:var(--bg2);border:1px solid var(--border);border-radius:var(--r-lg);padding:18px 16px;margin-top:22px;}
.guarda h2{font-size:16px;margin:0 0 8px;display:flex;align-items:center;gap:7px;}
.guarda p{font-size:13px;line-height:1.55;color:var(--text2);margin:0 0 10px;}
.guarda p strong{color:var(--text);}
.guarda-alerta{background:var(--amber-bg);border:1px solid var(--amber-border);border-radius:var(--r-md);
  padding:11px 12px;font-size:13px;line-height:1.5;color:var(--text);margin-bottom:12px;}
.guarda-ok{background:var(--green-bg);border:1px solid var(--green-border);border-radius:var(--r-md);
  padding:11px 12px;font-size:13px;line-height:1.5;color:var(--text);margin-bottom:12px;}
.guarda-botoes{display:flex;flex-wrap:wrap;gap:8px;margin:4px 0 8px;}
.guarda-btn{font:inherit;font-size:13.5px;font-weight:500;padding:10px 14px;border-radius:var(--r-md);cursor:pointer;
  border:1px solid var(--border2);background:var(--bg3);color:var(--text);display:inline-flex;align-items:center;gap:6px;}
.guarda-btn.prim{background:var(--green);border-color:var(--green);color:#fff;}
.guarda-btn:focus-visible{outline:2px solid var(--blue);outline-offset:2px;}
.guarda-status{font-size:12px;color:var(--text3);}
.guarda-msg{font-size:13px;margin-top:8px;}
.guarda-msg.guarda-msg-erro{color:var(--red);} .guarda-msg.guarda-msg-ok{color:var(--green);}
.guarda details{border-top:1px solid var(--border);margin-top:12px;padding-top:10px;}
.guarda summary{cursor:pointer;font-size:13.5px;font-weight:500;color:var(--text);}
.guarda ol{font-size:13px;line-height:1.6;color:var(--text2);padding-left:20px;margin:8px 0;}
.guarda ol strong{color:var(--text);}
@media print{.guarda{display:none;}}
`;

function estilo() {
  if (document.getElementById('guarda-estilo')) return;
  const s = document.createElement('style');
  s.id = 'guarda-estilo';
  s.textContent = ESTILO;
  document.head.appendChild(s);
}

const dataBR = (ms) => new Date(ms).toLocaleDateString('pt-BR');

/** Baixa o texto como arquivo. No app da tela de início do iPhone, a folha de compartilhar funciona melhor. */
async function baixar(texto, nome) {
  const blob = new Blob([texto], { type: 'application/json' });
  try {
    if (ehIOS() && instalado() && navigator.canShare) {
      const arquivo = new File([blob], nome, { type: 'application/json' });
      if (navigator.canShare({ files: [arquivo] })) {
        await navigator.share({ files: [arquivo], title: nome });
        return true;
      }
    }
  } catch (e) {
    if (e && e.name === 'AbortError') return false; // a pessoa fechou a folha
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = nome;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return true;
}

/**
 * Monta o bloco no elemento `alvo`.
 * opções:
 *   oQue:        'histórico' | 'progresso' (texto)
 *   nomeArquivo: () => string, nome sugerido do arquivo
 *   exportar:    () => string, conteúdo do arquivo
 *   importar:    (texto) => { ok, mensagem }, carrega uma cópia (a página mescla e redesenha)
 * Devolve { atualizar() } para redesenhar a data da última cópia.
 */
export function montarGuarda(alvo, { oQue = 'histórico', nomeArquivo, exportar, importar }) {
  if (!alvo) return { atualizar() {} };
  estilo();
  const ios = ehIOS(), android = ehAndroid(), noIcone = instalado();

  const passosIOS = `
    <ol>
      <li>Abra esta página no <strong>Safari</strong>.</li>
      <li>Toque em <strong>Compartilhar</strong> (o quadrado com a seta para cima).</li>
      <li>Escolha <strong>Adicionar à Tela de Início</strong> e toque em <strong>Adicionar</strong>.</li>
      <li>Daqui em diante, abra sempre pelo ícone.</li>
    </ol>
    <p>No iPhone, o ícone guarda os dados separados do Safari. Se você já tem ${oQue} aqui no Safari,
      toque em <strong>Salvar cópia</strong> antes, abra pelo ícone e use <strong>Carregar cópia</strong>.</p>`;
  const passosAndroid = `
    <ol>
      <li>Abra esta página no <strong>Chrome</strong>.</li>
      <li>Toque nos <strong>três pontinhos</strong> no canto de cima.</li>
      <li>Escolha <strong>Instalar app</strong> ou <strong>Adicionar à tela inicial</strong>.</li>
      <li>Daqui em diante, abra sempre pelo ícone.</li>
    </ol>`;

  alvo.innerHTML = `
    <section class="guarda" aria-labelledby="guarda-titulo">
      <h2 id="guarda-titulo"><i class="ti ti-shield-check" aria-hidden="true"></i> Não perca seu ${oQue}</h2>
      ${noIcone
        ? `<div class="guarda-ok">Você abriu pelo ícone da tela de início. Assim o navegador não apaga seu ${oQue} por falta de visita.
            Mesmo assim, salve uma cópia de vez em quando: se trocar de celular ou apagar o ícone, é ela que traz tudo de volta.</div>`
        : `<div class="guarda-alerta">Seu ${oQue} fica só neste navegador, e navegador pode apagar.
            O Safari do iPhone apaga os dados de um site depois de 7 dias sem abrir a página, e limpar o histórico de navegação também apaga.
            Para não perder: coloque esta página na tela de início e salve uma cópia de vez em quando.</div>`}
      <p>A cópia é um arquivo pequeno que fica com você (no app Arquivos, no Drive, no e-mail). Para recuperar, é só carregar o arquivo aqui.</p>
      <div class="guarda-botoes">
        <button type="button" class="guarda-btn prim" data-guarda="salvar"><i class="ti ti-download" aria-hidden="true"></i> Salvar cópia do meu ${oQue}</button>
        <button type="button" class="guarda-btn" data-guarda="carregar"><i class="ti ti-upload" aria-hidden="true"></i> Carregar cópia</button>
        <input type="file" accept="application/json,.json" hidden data-guarda="arquivo">
      </div>
      <div class="guarda-status" data-guarda="status"></div>
      <div class="guarda-msg" data-guarda="msg" role="status"></div>
      ${noIcone ? '' : `
      <details>
        <summary>Como colocar na tela de início ${ios ? 'do iPhone' : android ? 'do Android' : 'do celular'}</summary>
        ${ios ? passosIOS : android ? passosAndroid : `<p><strong>iPhone</strong></p>${passosIOS}<p><strong>Android</strong></p>${passosAndroid}`}
        <p>Abra sempre pelo mesmo lugar. Aberta dentro de outro app (o da área de membros, o do e-mail),
          a página tem outro espaço de dados e não encontra o que você fez aqui.</p>
      </details>`}
    </section>`;

  const q = (k) => alvo.querySelector(`[data-guarda="${k}"]`);
  const msg = (texto, tipo = '') => { const m = q('msg'); m.textContent = texto; m.className = 'guarda-msg' + (tipo ? ' guarda-msg-' + tipo : ''); };

  function atualizar() {
    const info = lerInfo();
    q('status').textContent = info.ultimaCopia
      ? `Última cópia salva em ${dataBR(info.ultimaCopia)}.`
      : 'Você ainda não salvou nenhuma cópia.';
  }

  q('salvar').addEventListener('click', async () => {
    try {
      const ok = await baixar(exportar(), nomeArquivo());
      if (!ok) return;
      gravarInfo({ ...lerInfo(), ultimaCopia: Date.now() });
      atualizar();
      msg('Cópia salva. Guarde o arquivo num lugar fácil de achar.', 'ok');
    } catch (e) {
      msg('Não conseguimos salvar a cópia neste navegador.', 'erro');
    }
  });
  q('carregar').addEventListener('click', () => q('arquivo').click());
  q('arquivo').addEventListener('change', async (ev) => {
    const f = ev.target.files && ev.target.files[0];
    ev.target.value = '';
    if (!f) return;
    if (f.size > 2 * 1024 * 1024) { msg('Este arquivo é grande demais para ser uma cópia daqui.', 'erro'); return; }
    try {
      const r = importar(await f.text());
      msg(r.mensagem, r.ok ? 'ok' : 'erro');
      if (r.ok) pedirParaNaoApagar();
    } catch (e) {
      msg('Não conseguimos ler este arquivo.', 'erro');
    }
  });

  atualizar();
  return { atualizar };
}
