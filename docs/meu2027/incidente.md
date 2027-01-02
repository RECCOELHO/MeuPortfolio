# Meu 2027: plano para vazamento ou incidente (1 página)

Incidente é qualquer coisa que exponha, apague ou mude dados de alguém sem querer. Alguns exemplos: uma chave vazada, uma regra do banco aberta por engano, um acesso que ninguém reconhece, uma cópia do banco perdida, um aparelho com a conta aberta roubado. No Meu 2027 quase tudo é **dado de saúde**, que a LGPD trata como sensível. Na dúvida, trate como grave.

Isto não é parecer jurídico. É o passo a passo para não esquecer nada no susto.

## 1. Perceber (hora zero)

Anote no registro (item 5) a data e a hora em que você **soube**. O prazo conta a partir daí.

Onde olhar:
- Supabase > Logs (API, Auth, Storage).
- Supabase > Advisors (segurança).
- Ajustes > Acessos à conta, se a pessoa avisou.
- Vercel > Deployments.
- GitHub > Security.

## 2. Conter (primeiras horas)

Faça o que couber, do mais rápido para o mais lento:
- **Chave vazada:** troque a chave no serviço. A do Gemini fica em Supabase > Edge Functions > Secrets (`M27_GEMINI_API_KEY`). A publicável e a service role ficam em Supabase > Settings > API. Nunca cole chave nenhuma em chat ou print.
- **Regra do banco aberta:** volte o arquivo `supabase/meu2027*.sql` que estava certo e confira com o Advisors.
- **Sessões suspeitas:** em Supabase > Authentication > Users, na conta da pessoa afetada, encerre as sessões ou, em último caso, bloqueie o usuário por um tempo. Lembre que o login é o mesmo do RabbitFin e da Fazendinha.
- **Publicação com erro:** volte o site para a versão anterior em Vercel > Deployments > Promote.
- **Cópia do banco perdida:** sem a senha ela não abre. Se a senha também pode ter vazado, conte como incidente grave.

Guarde as provas (prints sem dados de ninguém, horários, logs) antes de apagar qualquer coisa.

## 3. Avaliar (no mesmo dia)

Responda por escrito:
- Quais dados foram afetados? Registros, fotos do corpo, Cocô bonito, e-mail?
- De quantas pessoas, e quem são?
- Alguém de fora viu ou copiou, ou o risco foi só a exposição?
- O problema já está contido?

Se pode causar **risco ou dano relevante** às pessoas, siga o item 4. Dado de saúde exposto para terceiros, em geral, causa.

## 4. Avisar (em até 3 dias úteis)

A regra da ANPD (Resolução CD/ANPD nº 15/2024) dá **3 dias úteis** para avisar, contados de quando você soube.

- **A ANPD:** pelo formulário de comunicação de incidente no site gov.br/anpd. Dá para mandar um primeiro aviso e completar depois.
- **Cada pessoa afetada:** direto, pelo e-mail da conta. Um modelo:

> Assunto: Aviso de segurança sobre os seus dados no Meu 2027
>
> Olá. No dia [data], percebemos [o que aconteceu, em uma frase simples]. Isso afetou [quais dados seus: por exemplo, os registros de peso e as fotos do corpo] entre [data] e [data].
>
> O que já fizemos: [troca de chave, regra corrigida, sessões encerradas].
> O que você pode fazer: [por exemplo, conferir Ajustes > Acessos à conta, trocar a senha da conta Google, baixar ou apagar os seus dados em Ajustes].
>
> Para qualquer dúvida, responda este e-mail ou use o Contato de jessecoelho.com.br. Você também pode falar com a ANPD, em gov.br/anpd.

## 5. Registrar (sempre, mesmo sem aviso)

Guarde por pelo menos 5 anos, num lugar só seu e fora do repositório público, um registro com:
- data e hora em que soube;
- o que aconteceu;
- quais dados e quantas pessoas foram afetados;
- o que foi feito e quando;
- se avisou a ANPD e as pessoas (e quando), ou por que não precisou.

Depois, anote aqui embaixo **só a lição** (sem dados de ninguém), para não repetir.

### Lições

- (nenhuma até agora)
