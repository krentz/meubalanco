// ── Meta Pixel ───────────────────────────────────────────────────────────────
// Enquanto PIXEL.id estiver vazio no js/config.js, NADA é carregado e NENHUM
// evento é disparado: o script do Facebook nem entra na página. Isso evita
// rastreamento acidental e mantém a página do Raio-X limpa, o que importa
// porque a promessa de venda é justamente "seu arquivo não sai do aparelho".
//
// Além do ID, a página precisa pedir o Pixel com <html data-pixel="on">. Só as
// páginas de venda (/completo/, /desafio-2027/, /oferta-especial/) fazem isso,
// e só elas têm na CSP (firebase.json) os domínios do Facebook. O app e o
// Raio-X ficam sem Pixel mesmo com o ID preenchido.

import { PIXEL } from './config.js';

let ligado = false;

export function iniciarPixel() {
  if (ligado) return true;
  const id = String(PIXEL.id || '').trim();
  if (!id) return false; // desligado: é o estado padrão
  if (document.documentElement.dataset.pixel !== 'on') return false; // página sem Pixel

  /* eslint-disable */
  (function (f, b, e, v, n, t, s) {
    if (f.fbq) return; n = f.fbq = function () {
      n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments);
    };
    if (!f._fbq) f._fbq = n;
    n.push = n; n.loaded = true; n.version = '2.0'; n.queue = [];
    t = b.createElement(e); t.async = true; t.src = v;
    s = b.getElementsByTagName(e)[0]; s.parentNode.insertBefore(t, s);
  })(window, document, 'script', 'https://connect.facebook.net/en_US/fbevents.js');
  /* eslint-enable */

  window.fbq('init', id);
  ligado = true;
  return true;
}

/** Dispara um evento padrão do Pixel. No-op silencioso se estiver desligado. */
export function evento(nome, dados) {
  if (!iniciarPixel()) return false;
  try {
    window.fbq('track', nome, dados || undefined);
    return true;
  } catch (e) { return false; }
}

export const pageView        = () => evento(PIXEL.eventos.pageView);
export const verConteudo     = (d) => evento(PIXEL.eventos.verConteudo, d);
export const iniciarCheckout = (d) => evento(PIXEL.eventos.iniciarCheckout, d);

/** Para a interface poder mostrar o estado em modo de desenvolvimento. */
export const pixelConfigurado = () => !!String(PIXEL.id || '').trim();
