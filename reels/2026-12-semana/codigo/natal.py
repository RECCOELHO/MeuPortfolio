#!/usr/bin/env python3
# Reels de Natal (sex 11/12): "Site pronto antes do Natal"
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from motor import gerar, final_cta
from roteiros_natal import ROTEIROS
from medidas import ALT_PLANOS, ALT_CONTATO, PL
from tipografia import numero_grande
RAIZ = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'natal')
PAINEL = (PL['banco'][0], PL['banco'][1] + 84, PL['banco'][2], PL['banco'][3])    # os itens do plano vêm de 84 em 84 px
DOMINIO = (PL['banco'][0], PL['banco'][1] + 168, PL['banco'][2], PL['banco'][3])
cfg = dict(
    titulo='Reels: site pronto antes do Natal',
    falas=[(f, leg) for f, _, leg in ROTEIROS['natal']],
    poses=[(0.0, 'surpreso'), (('vo1', 0.6), 'afirmativo'), (('vo2', 0), 'foto'), (('vo3', 0), 'pensativo'), (('vo3', 0.55), 'surpreso'),
           (('vo4', 0), 'sorriso'), (('vo4', 0.55), 'afirmativo'), (('vo5', 0), 'sorriso'), (('vo5', 0.6), 'rindo'), (('vo6', 0), 'afirmativo'),
           (('vo7', 0), 'foto'), (('vo7', 0.55), 'afirmativo')],
    pequeno_em=('vo2', 0, -0.2),
    sfx=[('impact-bass-1', ('vo1', 0, 0.1), 0.34), ('impact-bass-1', ('vo4', 0.6), 0.28)],
    cenas=[
        dict(id='s1', de=0.0, extra=numero_grande('25/12', 'FALTAM 14 DIAS'),
             placas=[(0, 'fim', 'SITE PRONTO<br>ANTES DO <span class="acento">NATAL</span>', 180, 124)]),
        # o cliente procurando no celular: um site de verdade rolando
        dict(id='s2', de=('vo2', 0, -0.1),
             shots=[dict(tipo='video', src='site-cenas.mp4', corte=8.2, cam=[(0, 540, 960, 1.04), ('fim', 540, 960, 1.1, 'none')])],
             placas=[(('vo3', 0.05), ('vo3', 1, 0.1), 'SEU NEGÓCIO<br><span class="acento">APARECE?</span>', 190, 124)]),
        # ainda dá tempo: os projetos
        dict(id='s3', de=('vo4', 0, -0.1),
             shots=[dict(tipo='video', src='site-projetos.mp4', cam=[(0, 540, 960, 1.0), ('fim', 540, 900, 1.12, 'none')])],
             placas=[(('vo4', 0.5), 'fim', 'ENTREGO ANTES<br>DO <span class="acento">NATAL</span>', 190, 124)]),
        # os planos: WhatsApp, pagamento, e o que vem junto
        dict(id='s4', de=('vo5', 0, -0.1), fundo='#2a0f13',
             shots=[dict(tipo='img', src='site-planos.png', alt=ALT_PLANOS, alt_txt='Os planos do site jessecoelho.com.br',
                         cam=[(0, 540, PL['zap'][1] - 200, 1.06), (('vo5', 0.1), 540, PL['zap'][1] + 30, 1.14), (('vo5', 0.5), 540, PL['pag'][1] + 40, 1.14),
                              (('vo6', 0.05), 540, PAINEL[1] + 60, 1.12), (('vo6', 0.7), 540, PL['sup'][1] + 30, 1.14), ('fim', 540, PL['sup'][1] + 50, 1.16)],
                         molduras=[(('vo5', 0.15), ('vo5', 0.48), tuple(PL['zap'])), (('vo5', 0.6), ('vo5', 1, 0.1), tuple(PL['pag'])),
                                   (('vo6', 0.1), ('vo6', 0.4), DOMINIO), (('vo6', 0.4), ('vo6', 0.68), PAINEL), (('vo6', 0.7), 'fim', tuple(PL['sup']))])]),
        dict(id='s5', de=('vo7', 0, -0.1), fundo='#e7e3e1',
             shots=[dict(tipo='img', src='site-contato.png', alt=ALT_CONTATO, livre=True, foco=(540, 620), alt_txt='Vamos construir juntos? O contato no site',
                         cam=[(0, 540, 640, 0.75), ('fim', 540, 640, 0.79, 'none')])],
             extra=final_cta(marca=False, top=180)),
    ])
if __name__ == '__main__':
    gerar(RAIZ, cfg)
