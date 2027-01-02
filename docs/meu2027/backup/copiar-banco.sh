#!/usr/bin/env bash
# Meu 2027: a cópia de segurança do banco (só as tabelas m27_*), guardada com senha (gpg, AES-256).
# Rode no SEU computador, uma vez por mês. Veja docs/meu2027/backup.md.
#
#   M27_BANCO='postgresql://postgres.SEU_PROJETO@HOST-DO-POOLER:5432/postgres' ./copiar-banco.sh [pasta]
#
# A senha do banco e a senha da cópia você digita quando ele pedir: nenhuma das duas fica em arquivo.
# Fica com as 3 cópias mais novas na pasta (as mais velhas são apagadas). As fotos não entram (ficam no Storage).
set -euo pipefail

PASTA="${1:-$HOME/meu2027-copias}"
if [ -z "${M27_BANCO:-}" ]; then
  echo "Coloque em M27_BANCO o endereço do banco SEM a senha (Supabase > Connect > Session pooler). Veja docs/meu2027/backup.md." >&2
  exit 1
fi
if [[ "$M27_BANCO" =~ ://[^/@:]+:[^@]+@ ]]; then
  echo "Tire a senha do endereço em M27_BANCO: ela é pedida na hora, para não ficar no histórico do terminal." >&2
  exit 1
fi
for c in pg_dump gpg awk; do
  command -v "$c" >/dev/null || { echo "Falta instalar: $c (veja docs/meu2027/backup.md)" >&2; exit 1; }
done

umask 077
mkdir -p "$PASTA"
chmod 700 "$PASTA"
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

if [ -z "${PGPASSWORD:-}" ]; then
  read -rsp "Senha do banco (não aparece enquanto digita): " PGPASSWORD
  echo
  export PGPASSWORD
fi

DATA=$(date +%Y-%m-%d)
echo "Copiando as tabelas do Meu 2027…"
pg_dump "$M27_BANCO" --data-only --no-owner --no-privileges --table='public.m27_*' --file "$TMP/m27.sql"
unset PGPASSWORD

# quantas linhas de cada tabela estão dentro da cópia (o teste de restauração confere contra isso)
awk '/^COPY public\./ { t = $2; n = 0; next } /^\\\.$/ { if (t != "") print t, n; t = ""; next } t != "" { n++ }' "$TMP/m27.sql" > "$TMP/contagem.txt"
if [ ! -s "$TMP/contagem.txt" ]; then echo "A cópia veio vazia: nada foi guardado. Confira o endereço e a senha." >&2; exit 1; fi

echo "Guardando com senha (o gpg vai pedir a senha da cópia duas vezes; anote num lugar seguro)…"
# shellcheck disable=SC2086
gpg --symmetric --cipher-algo AES256 ${M27_GPG_OPCOES:-} --output "$PASTA/meu2027-banco-$DATA.sql.gpg" "$TMP/m27.sql"
cp "$TMP/contagem.txt" "$PASTA/meu2027-banco-$DATA.contagem.txt"

# fica só com as 3 mais novas
ls -1t "$PASTA"/meu2027-banco-*.sql.gpg 2>/dev/null | tail -n +4 | while read -r velho; do
  rm -f -- "$velho" "${velho%.sql.gpg}.contagem.txt"
done

echo
echo "Pronto: $PASTA/meu2027-banco-$DATA.sql.gpg"
echo "Linhas por tabela:"
sed 's/^/  /' "$TMP/contagem.txt"
echo "Guarde também uma cópia fora deste computador (um pen drive ou uma nuvem sua). A cada 3 meses, rode o testar-copia.sh."
