"""Gera uma fatura FICTÍCIA no layout da fatura XP (dados inventados), para os testes.

Saídas:
  fatura-xp-ficticia.pdf          sem senha
  fatura-xp-ficticia-senha.pdf    com a senha "12345" (só para testar o pedido de senha)
"""
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont

pdfmetrics.registerFont(TTFont('Sans', '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'))
pdfmetrics.registerFont(TTFont('SansB', '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'))
W, H = A4

def cabecalho(c):
    c.setFont('Sans', 7); c.drawString(110, H - 60, 'Titular'); c.drawString(250, H - 60, 'Endereço'); c.drawString(450, H - 60, 'Vencimento')
    c.setFont('SansB', 7); c.drawString(110, H - 70, 'MARIA EXEMPLO DA SILVA'); c.drawString(250, H - 70, 'RUA DAS FLORES 100, 12')
    c.drawString(450, H - 70, '20/11/2026')

def tabela(c, y, titulo, linhas, subtotal):
    c.setFont('SansB', 9); c.drawString(45, y, titulo); y -= 16
    c.setFont('SansB', 7); c.drawString(48, y, 'Data'); c.drawString(95, y, 'Descrição'); c.drawRightString(490, y, 'R$'); c.drawRightString(525, y, 'US$'); y -= 15
    for data, desc, parcela, rs, us in linhas:
        c.setFont('Sans', 7); c.drawString(48, y, data); c.drawString(95, y, desc)
        if parcela:
            x = 95 + pdfmetrics.stringWidth(desc, 'Sans', 7)
            c.setFont('SansB', 7); c.drawString(x, y, ' - ' + parcela)
        c.setFont('Sans', 7); c.drawRightString(490, y, rs)
        if us is not None: c.drawRightString(525, y, us)
        y -= 15
    c.setFont('SansB', 7); c.drawString(48, y, 'Subtotal'); c.drawRightString(490, y, subtotal)
    return y - 30

c = canvas.Canvas('fatura-xp-ficticia.pdf', pagesize=A4)
# Página 1: resumo e boleto
c.setFont('Sans', 16); c.drawString(45, H - 120, 'Olá, MARIA! Chegou sua fatura com vencimento em Novembro')
c.drawString(45, H - 140, 'no valor de R$ 2.005,57')
c.setFont('Sans', 9)
c.drawString(90, H - 190, 'Vencimento'); c.drawString(260, H - 190, 'Pagamento total'); c.drawString(430, H - 190, 'Pagamento mínimo')
c.setFont('SansB', 9)
c.drawString(90, H - 204, '20/11/2026'); c.drawString(260, H - 204, 'R$ 2.005,57'); c.drawString(430, H - 204, 'R$ 299,81')
c.setFont('Sans', 8); c.drawString(45, H - 240, '2x R$ 1.059,32   Total de 2.118,64')
c.drawString(60, H - 300, 'Data do Documento'); c.drawString(180, H - 300, 'Número do Documento')
c.drawString(60, H - 312, '13/11/2026'); c.drawString(180, H - 312, '9000000001'); c.drawString(290, H - 312, 'DM'); c.drawString(360, H - 312, '11/11/2026'); c.drawString(450, H - 312, 'N')
c.drawString(60, H - 330, 'Beneficiário Banco XP S.A. - CNPJ: 00.000.000/0001-00')
c.showPage()

# Página 2: resumo da fatura + cartões
cabecalho(c)
c.setFont('SansB', 10); c.drawString(45, H - 110, 'Resumo da sua fatura Cartão XP Visa Infinite R$')
c.setFont('Sans', 8)
c.drawString(48, H - 130, 'Total da fatura anterior'); c.drawRightString(540, H - 130, '1.500,00')
c.drawString(48, H - 145, 'Pagamentos/créditos até a emissão da fatura'); c.drawRightString(540, H - 145, '-1.500,00')
c.drawString(48, H - 160, 'Despesas até a emissão desta fatura'); c.drawRightString(540, H - 160, '2.005,57')
c.setFont('Sans', 9)
c.drawString(90, H - 195, 'Fatura fechada em'); c.drawString(260, H - 195, 'Próximo fechamento'); c.drawString(430, H - 195, 'Melhor dia de compra')
c.setFont('SansB', 9)
c.drawString(90, H - 209, '12/11/2026'); c.drawString(260, H - 209, '14/12/2026'); c.drawString(430, H - 209, '15/12/2026')
y = tabela(c, H - 250, 'MARIA EXEMPLO - 4998********1111', [
    ('14/11/25', 'STREAMING EXEMPLO BR', 'Parcela 12/12', '13,90', '0,00'),
    ('10/06/26', 'PG *LOJA DE CALCADOS', 'Parcela 5/10', '38,99', '0,00'),
    ('03/02/26', 'Parcela de Retirada Fund Visa', 'Parcela 10/12', '369,98', None),
    ('14/10/26', 'NET PGT*FATURA TELEFONE', None, '235,24', '0,00'),
    ('14/10/26', 'MERCADO ONLINE*COMPRAS', None, '1.063,71', '0,00'),
    ('15/10/26', 'POSTO CENTRAL LTDA', None, '150,00', '0,00'),
], '1.871,82')
y = tabela(c, y, 'JOAO EXEMPLO - 4998********2222', [
    ('17/10/26', 'IOF Transacoes Exterior R$', None, '3,85', None),
    ('17/10/26', 'SOFTWARE* ASSINATURA', None, '110,00', '21,73'),
    ('09/11/26', 'APPLE.COM/BILL', None, '19,90', '0,00'),
], '133,75')
y = tabela(c, y, 'MARIA EXEMPLO - 4998********3333', [
    ('20/10/26', 'Pagamento de fatura', None, '-1.500,00', None),
], '0,00')
c.showPage()

# Página 3: encargos (não pode virar lançamento)
cabecalho(c)
c.setFont('SansB', 11); c.drawString(45, H - 110, 'Encargos da fatura')
c.setFont('Sans', 8)
c.drawString(48, H - 130, 'Juros de rotativo atraso'); c.drawRightString(540, H - 130, '16,99% ao mês  13,99% ao mês')
c.drawString(48, H - 145, 'Saque crédito nacional'); c.drawRightString(540, H - 145, 'R$ 15,00 + 4,12% ao mês + IOF')
c.drawString(48, H - 160, 'Segunda via do cartão'); c.drawRightString(540, H - 160, 'R$ 0   R$ 450,00')
c.showPage()
c.save()
print('ok')
