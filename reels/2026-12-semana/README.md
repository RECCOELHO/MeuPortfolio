# Reels da semana de 7 a 11/12/2026

| Dia | Reels | Pasta do vídeo |
| --- | --- | --- |
| seg 7 | GTA A: "Meu site parece abertura de GTA 6" | `instagram/2026-12-07-gta-a` |
| ter 8 | GTA B: "Seus clientes sumiram pro GTA" | `instagram/2026-12-08-gta-b` |
| qua 9 | GTA C: "Milhares de pessoas contra uma" | `instagram/2026-12-09-gta-c` |
| qui 10 | Pedruu: a 1ª live e o selo | `instagram/2026-12-10-pedruu` |
| sex 11 | Natal: "Site pronto antes do Natal" | `instagram/2026-12-11-natal` |

Voz: Kokoro `pm_alex` (local), velocidade 1.12 (o Jessé pediu a voz do Claude nesses).

- `codigo/vitrine.sql`: monta a fazenda "de vitrine" do Jesse no banco local de teste (canteiros, oficinas, cercados com bichos,
  pomar, enfeites e a expedição da ilha). Rodar numa cópia (`createdb -T dreels dreels3`), nunca no Supabase.
- `codigo/gravar_reels.js`: grava as telas (relógio virtual, 1080x1920). No ranking só fica a linha do Pedruu com o nível
  (posição, XP, moedas e a linha do Jesse são do banco de teste e ficam escondidos).
- `codigo/natal.py` + `roteiros_natal.py`, `codigo/pedruu.py`: as cenas (motor da receita `reels-jesse`).
