# Meu 2027: cópia de segurança do banco

Este roteiro é para o Carlos rodar no computador dele. Ninguém mais precisa da senha do banco.

## Por que

No plano gratuito do Supabase não há cópias diárias que dê para baixar ou restaurar. Se uma tabela for apagada por engano, ou o projeto tiver um problema, só volta o que tiver uma cópia. E as fotos (Storage) nunca entram nas cópias do banco, nem nas do próprio Supabase.

Há duas cópias, que se completam:

| Cópia | Quem faz | O que leva | Onde |
| --- | --- | --- | --- |
| **Baixar meus dados** (no app) | cada pessoa, em Ajustes | os registros **e as fotos** dela | no aparelho dela; volta com **Restaurar de um arquivo** |
| **Cópia do banco** (este roteiro) | o Carlos, uma vez por mês | as tabelas `m27_*` de todo mundo, **sem as fotos** | no computador do Carlos, com senha |

A política de privacidade promete o que está aqui: uma cópia por mês, com senha, e cada uma apagada em até 90 dias (ficam as 3 mais novas).

## O que precisa, uma vez só

1. **PostgreSQL 17 ou mais novo**, só as ferramentas (`pg_dump` e `psql`). O banco do Supabase está na versão 17, e um `pg_dump` mais velho recusa.
   - Mac: `brew install libpq` (ou o Postgres.app).
   - Windows: o instalador do PostgreSQL 17, marcando só "Command Line Tools". Rode os scripts pelo Git Bash.
   - Linux: o pacote `postgresql-client-17`.
2. **gpg**, para pôr senha na cópia.
   - Mac: `brew install gnupg`. Windows: Gpg4win. Linux: já vem, ou o pacote `gnupg`.
3. **O endereço do banco, sem a senha.** No Supabase: projeto RabbitFin > **Connect** > **Session pooler** > copie o endereço e **tire o `:[YOUR-PASSWORD]`**. Fica assim:
   `postgresql://postgres.SEU_PROJETO@aws-0-REGIAO.pooler.supabase.com:5432/postgres`
4. **A senha do banco** (Database password). Ela é digitada na hora e não fica salva.
   - Esqueceu a senha? Antes de trocar em Settings > Database, confira se algum outro sistema (RabbitFin, Fazendinha, Apoio SGH) usa conexão direta ao banco com ela. Trocar a senha derruba quem usa.

## Todo mês: fazer a cópia

```bash
cd caminho/do/MeuPortfolio/docs/meu2027/backup
M27_BANCO='postgresql://postgres.SEU_PROJETO@aws-0-REGIAO.pooler.supabase.com:5432/postgres' ./copiar-banco.sh ~/meu2027-copias
```

O script faz isto:
1. Pede a senha do banco.
2. Copia só os dados das tabelas `m27_*`, sem mexer em nada.
3. Pede a senha da cópia duas vezes. Use uma senha nova, longa, e guarde num gerenciador de senhas. Sem ela, a cópia não abre.
4. Salva a cópia e mostra quantas linhas de cada tabela foram.
5. Apaga as cópias mais velhas e deixa só as 3 mais novas.

Depois, copie o arquivo `.sql.gpg` para fora do computador, num pen drive ou numa nuvem só sua. Com a senha, ele pode ficar até numa nuvem, porque sem ela não abre.

## A cada 3 meses: testar se a cópia restaura

Uma cópia que nunca foi restaurada não vale como cópia. O teste abre a cópia e restaura num Postgres **do seu computador**, nunca no Supabase. Depois confere tabela por tabela se o número de linhas bate.

Um Postgres local, se você não tiver um:

```bash
docker run --rm -d --name m27-teste -e POSTGRES_HOST_AUTH_METHOD=trust -p 127.0.0.1:55432:5432 postgres:17
```

O teste:

```bash
M27_TESTE='postgresql://postgres@127.0.0.1:55432/postgres' ./testar-copia.sh ~/meu2027-copias/meu2027-banco-AAAA-MM-DD.sql.gpg
docker stop m27-teste
```

O script cria um banco `m27_restauro_teste`, monta as tabelas a partir de `supabase/meu2027*.sql`, restaura a cópia, confere e apaga o banco de teste no fim. Se o endereço for do Supabase, ele se recusa a rodar.

### Registro dos testes

| Data | Cópia testada | Resultado |
| --- | --- | --- |
| 02/01/2027 | teste do roteiro, com dados fictícios no banco de teste local (não é uma cópia de produção) | todas as 9 tabelas bateram; senha errada não abre; ficam só as 3 mais novas |
| | primeira cópia de produção | (o Carlos anota aqui) |

## Se precisar restaurar de verdade

Só numa emergência, com calma e de preferência com uma segunda pessoa olhando:

1. Teste antes a cópia com o `testar-copia.sh`.
2. As tabelas `m27_*` de destino precisam estar **vazias**, senão dá conflito. Se o projeto é novo, rode antes `supabase/meu2027.sql`, `meu2027_fase2.sql` e `meu2027_fase3.sql`.
3. Abra a cópia: `gpg --decrypt --output m27.sql meu2027-banco-AAAA-MM-DD.sql.gpg`.
4. Restaure:
   `psql "$M27_BANCO" -v ON_ERROR_STOP=1 --single-transaction -c "set session_replication_role = replica" -f m27.sql`
   (é o jeito que a documentação do Supabase indica).
5. As pessoas precisam ter a mesma conta de login (o mesmo `user_id`). As fotos voltam pelo "Restaurar de um arquivo" de cada uma, com o arquivo que ela baixou.
6. Apague o `m27.sql` aberto quando terminar.

## Cuidados

- A cópia tem **dados de saúde** de todo mundo que usa o Meu 2027. Sem senha, ela nunca sai do computador.
- Nunca ponha a cópia, a senha do banco ou a senha da cópia no GitHub, no chat ou num print.
- Se a cópia se perder (um pen drive perdido, por exemplo), siga o [plano de incidente](incidente.md).
