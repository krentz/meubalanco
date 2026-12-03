// ── Conteúdo do Método 30 dias — PRIMEIRO RASCUNHO, PARA REVISAR ─────────────
//
// ⚠️  TODO o texto deste arquivo é rascunho e está marcado como "revisar" na
//     interface. Escrevi na voz que me pareceu combinar com o app (direta, sem
//     floreio, segunda pessoa), mas quem vende é você: ajuste à vontade.
//
// Limites que respeitei de propósito e vale manter:
//   • nada de recomendação de investimento específico (ação, fundo, cripto) —
//     isso exige registro na CVM. O conteúdo fica em orçamento, dívida,
//     reserva e meta.
//   • nada de promessa de retorno ou de prazo garantido.
//   • "reserva de emergência" é tratada como colchão de liquidez, sem indicar
//     onde aplicar.
//
// Para editar: cada semana tem `licao` (array de parágrafos; strings com HTML
// simples são permitidas) e `tarefas` (array de strings). Mexer aqui não quebra
// cálculo nenhum — os números vivem em js/lib/metodo.js.

export const REVISAR = true; // deixa o selo "rascunho" visível na interface

export const CONTEUDO = [
  {
    numero: 1,
    chave: 'mapear',
    nome: 'Mapear',
    titulo: 'Semana 1 — Onde o seu dinheiro realmente está indo',
    resumo: 'Antes de cortar qualquer coisa, você precisa ver o tamanho do problema.',
    licao: [
      'Quase ninguém gasta mal por falta de disciplina. A maioria gasta mal porque <strong>não sabe para onde o dinheiro vai</strong>. É diferente de não saber quanto ganha: isso todo mundo sabe. O que escapa é a soma dos pequenos.',
      'Essa semana tem um objetivo só: colocar na tela o retrato do seu mês. Quanto entrou, quanto saiu, e em quais categorias. Sem julgamento e sem corte ainda. Só o retrato.',
      'Existe um número que vale mais que todos os outros: a <strong>sua renda comprometida</strong>, que é quanto do que entra já sai. Acima de 80%, qualquer imprevisto vira dívida, porque não existe folga. É esse número que a gente vai derrubar nas próximas três semanas.',
      'Um aviso sobre honestidade: se você maquiar os números aqui, as três semanas seguintes trabalham com dado errado e o plano no fim não vai servir. Ninguém além de você vê isso.',
      '<strong>Atalho que vale a semana:</strong> em vez de digitar tudo à mão, use <em>Importar</em> e jogue o extrato e a fatura do último mês. O app separa por categoria e você só confere.',
    ],
    tarefas: [
      'Lançar (ou importar) todas as entradas do último mês fechado',
      'Lançar (ou importar) todas as saídas do último mês fechado',
      'Marcar como recorrente tudo que repete todo mês',
      'Olhar o resultado abaixo e anotar qual categoria te surpreendeu',
    ],
    resultado: 'retrato',
  },

  {
    numero: 2,
    chave: 'cortar',
    nome: 'Cortar',
    titulo: 'Semana 2 — Cortar o que não devolve nada',
    resumo: 'O dinheiro mais fácil de ganhar é o que você já está perdendo.',
    licao: [
      'Existe uma hierarquia de corte, e ela não é óbvia. Na ordem do mais fácil para o mais difícil:',
      '<strong>1. Juros, multa e tarifa.</strong> Isso não comprou nada. Não trouxe conforto, não trouxe comida, não trouxe lazer. É o corte de maior retorno e o único que não exige abrir mão de nada — só de organização.',
      '<strong>2. Assinatura que você esqueceu.</strong> O modelo de assinatura funciona justamente porque é fácil esquecer. Se você não usou nos últimos 30 dias, não é um gasto, é um vazamento.',
      '<strong>3. Assinatura duplicada.</strong> Dois streamings de música. Três de vídeo. Academia e app de treino. Escolha um.',
      '<strong>4. O que você usa e gosta.</strong> Esse é o último da fila, e muita gente começa por ele — corta o cafezinho, sofre duas semanas e desiste do processo inteiro. Não faça isso.',
      'A meta da semana não é cortar o máximo. É cortar o que você não vai sentir falta, e <strong>dar destino ao valor cortado</strong>. Dinheiro cortado sem destino volta a ser gasto em até dois meses. Na semana 3 ele vira reserva; na semana 4, pagamento de dívida.',
      '<strong>Atalho:</strong> o Raio-X da Fatura lista as assinaturas e os encargos da sua fatura com nome e valor. É a lista de corte pronta.',
    ],
    tarefas: [
      'Listar todas as cobranças recorrentes que você tem hoje',
      'Marcar abaixo o que vai cortar e confirmar o cancelamento com o fornecedor',
      'Zerar juros e multa: colocar as faturas em débito automático ou no calendário',
      'Decidir o destino do valor cortado (reserva ou dívida) e escrever a decisão',
    ],
    resultado: 'cortes',
  },

  {
    numero: 3,
    chave: 'reserva',
    nome: 'Reserva',
    titulo: 'Semana 3 — O colchão que te tira do sufoco',
    resumo: 'Reserva não é para enriquecer. É para o imprevisto não virar dívida.',
    licao: [
      'A reserva de emergência tem uma função única e específica: fazer com que um problema normal da vida — pneu furado, dentista, perder o emprego — não se transforme numa dívida de juro alto.',
      'O erro mais comum é medir a reserva em múltiplos da renda. O certo é medir em <strong>meses de custo fixo</strong>: o que você é obrigado a pagar se a renda parar hoje. Aluguel, luz, água, comida, transporte, remédio. Não é o seu padrão de vida inteiro — é o mínimo para a casa continuar funcionando.',
      'O alvo razoável é <strong>3 meses de custo fixo como piso</strong> e <strong>6 meses como meta</strong>. Se a sua renda é instável (autônomo, comissão, PJ), puxe para 6 meses como piso.',
      'Uma inversão importante de prioridade: <strong>se você tem dívida de juro alto, não acumule reserva grande primeiro.</strong> Guardar dinheiro rendendo pouco enquanto paga juro de cartão é perder dinheiro todo mês. Nesse caso, monte uma reserva pequena de emergência — um mês de custo fixo, para não voltar a se endividar no primeiro susto — e jogue todo o resto na dívida. Depois de quitada, você volta e completa a reserva.',
      'Sobre onde deixar: a reserva precisa ser <strong>líquida</strong> (dá para sacar no mesmo dia) e <strong>previsível</strong> (não oscila para baixo). Essas são as duas características que importam. Que produto específico atende isso é escolha sua ou do seu assessor — não é o que este app faz.',
    ],
    tarefas: [
      'Calcular o seu custo fixo mensal de verdade (use o resultado abaixo)',
      'Definir a meta: 3 meses como piso, 6 como alvo',
      'Decidir o valor que vai guardar todo mês e automatizar isso',
      'Escolher onde a reserva vai ficar — líquida e sem oscilar',
    ],
    resultado: 'reserva',
  },

  {
    numero: 4,
    chave: 'plano',
    nome: 'Plano',
    titulo: 'Semana 4 — Sair da dívida com uma ordem definida',
    resumo: 'Qualquer ordem é melhor que nenhuma. Mas duas são melhores que as outras.',
    licao: [
      'Pagar um pouco de cada dívida é a forma mais lenta e mais cara de sair delas. O que funciona é escolher <strong>uma</strong> dívida como foco, pagar o mínimo nas outras e jogar todo o excedente na escolhida. Quando ela morre, a parcela dela inteira vai para a próxima. É aí que o processo acelera.',
      'A única pergunta é: qual vem primeiro? Existem dois métodos consagrados.',
      '<strong>Bola de neve</strong> — do menor saldo para o maior. Você quita a primeira dívida rápido, sente progresso de verdade e cria o hábito. Paga um pouco mais de juros no total.',
      '<strong>Avalanche</strong> — do maior juro para o menor. Matematicamente é sempre o mais barato, porque você mata primeiro o que cresce mais rápido. Mas se a dívida mais cara também for a maior, você pode passar meses sem ver nenhuma vitória — e é aí que as pessoas abandonam.',
      'O app simula os dois com os seus números e mostra a diferença em reais. <strong>Se a diferença for pequena, vá de bola de neve</strong> — a motivação vale mais que alguns reais. Se for grande, vá de avalanche e use o número economizado como motivação.',
      'Antes de simular, vale uma ligação: <strong>renegociar a taxa muda o jogo mais do que qualquer método.</strong> Trocar uma dívida de 14% ao mês por uma de 3% faz mais diferença do que qualquer ordem de pagamento. Cartão rotativo e cheque especial são os dois juros mais caros que existem no mercado brasileiro — sair deles é prioridade sobre tudo.',
      'E a regra que sustenta o resto: <strong>enquanto estiver pagando dívida, não crie dívida nova.</strong> Parcelamento novo durante o plano reinicia o plano.',
    ],
    tarefas: [
      'Listar todas as dívidas abaixo com saldo, juro mensal e parcela mínima',
      'Ligar para os credores das duas dívidas mais caras e pedir renegociação',
      'Comparar os dois métodos no simulador e escolher um',
      'Definir o valor mensal que vai para a dívida e colocar no calendário',
      'Combinar consigo mesmo: nenhum parcelamento novo até o plano terminar',
    ],
    resultado: 'plano',
  },
];

/** Encerramento, mostrado quando as quatro semanas são concluídas. */
export const FECHAMENTO = {
  titulo: 'Você terminou as 4 semanas',
  texto: [
    'Você saiu de "não sei para onde vai meu dinheiro" para ter um retrato do mês, uma lista de cortes feita, uma meta de reserva com prazo e um plano de dívida com ordem definida. Isso é mais do que a maioria das pessoas tem.',
    'O que sustenta tudo isso de agora em diante é bem menos glamouroso: <strong>lançar os gastos</strong>. Quinze minutos por semana. O plano não falha por falta de plano, falha por falta de registro.',
    'Revisite a semana 1 no fim de cada mês. O retrato muda, e é bom que mude.',
  ],
};
