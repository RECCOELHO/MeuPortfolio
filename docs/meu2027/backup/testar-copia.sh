#!/usr/bin/env bash
# Meu 2027: testa uma cópia de verdade. Abre a cópia, restaura num Postgres do SEU computador (vazio, de teste)
# e confere tabela por tabela se o número de linhas bate com o que foi copiado. Veja docs/meu2027/backup.md.
#
#   M27_TESTE='postgresql://postgres@localhost:5432/postgres' ./testar-copia.sh ~/meu2027-copias/meu2027-banco-AAAA-MM-DD.sql.gpg
#
# Cria um banco chamado m27_restauro_teste nesse Postgres e apaga no fim. Nunca aponte para o Supabase.
set -euo pipefail

ARQ="${1:-}"
if [ -z "$ARQ" ] || [ ! -f "$ARQ" ]; then echo "Diga qual cópia testar (o arquivo .sql.gpg)." >&2; exit 1; fi
if [ -z "${M27_TESTE:-}" ]; then echo "Coloque em M27_TESTE o endereço de um Postgres do seu computador (veja docs/meu2027/backup.md)." >&2; exit 1; fi
case "$M27_TESTE" in
  *supabase.co*|*supabase.com*|*pooler*) echo "Esse endereço é do Supabase. O teste é só num Postgres do seu computador." >&2; exit 1 ;;
esac
for c in psql gpg awk; do
  command -v "$c" >/dev/null || { echo "Falta instalar: $c" >&2; exit 1; }
done

AQUI=$(cd "$(dirname "$0")" && pwd)
RAIZ=$(cd "$AQUI/../../.." && pwd)
BASE="${M27_TESTE%%\?*}"
PARAMS=""
if [[ "$M27_TESTE" == *\?* ]]; then PARAMS="?${M27_TESTE#*\?}"; fi
TESTE_URL="${BASE%/*}/m27_restauro_teste$PARAMS"

umask 077
TMP=$(mktemp -d)
limpar() { rm -rf "$TMP"; psql "$M27_TESTE" -qc "drop database if exists m27_restauro_teste" >/dev/null 2>&1 || true; }
trap limpar EXIT

echo "Abrindo a cópia (o gpg pede a senha da cópia)…"
# shellcheck disable=SC2086
gpg --quiet --decrypt ${M27_GPG_OPCOES:-} --output "$TMP/m27.sql" "$ARQ"

echo "Criando o banco de teste e as tabelas do Meu 2027…"
psql "$M27_TESTE" -v ON_ERROR_STOP=1 -q -c "drop database if exists m27_restauro_teste" -c "create database m27_restauro_teste"
psql "$TESTE_URL" -v ON_ERROR_STOP=1 -q -o /dev/null \
  -f "$AQUI/imitar-supabase.sql" \
  -f "$RAIZ/supabase/meu2027.sql" -f "$RAIZ/supabase/meu2027_fase2.sql" -f "$RAIZ/supabase/meu2027_fase3.sql"

echo "Restaurando…"
# como na documentação do Supabase: com session_replication_role = replica, a ordem das tabelas não importa
psql "$TESTE_URL" -v ON_ERROR_STOP=1 -q -o /dev/null --single-transaction -c "set session_replication_role = replica" -f "$TMP/m27.sql"

echo "Conferindo tabela por tabela:"
awk '/^COPY public\./ { t = $2; n = 0; next } /^\\\.$/ { if (t != "") print t, n; t = ""; next } t != "" { n++ }' "$TMP/m27.sql" > "$TMP/esperado.txt"
erros=0
while read -r tabela esperado; do
  veio=$(psql "$TESTE_URL" -tAqc "select count(*) from $tabela")
  if [ "$veio" = "$esperado" ]; then echo "  ok        $tabela: $veio"; else echo "  DIFERENTE $tabela: na cópia $esperado, restaurou $veio"; erros=$((erros + 1)); fi
done < "$TMP/esperado.txt"

echo
if [ "$erros" -eq 0 ]; then
  echo "A cópia restaura: todas as tabelas bateram. Anote a data deste teste em docs/meu2027/backup.md (ou onde preferir)."
else
  echo "A cópia NÃO restaurou igual ($erros tabela(s) diferente(s)). Faça uma cópia nova e teste de novo." >&2
  exit 1
fi
