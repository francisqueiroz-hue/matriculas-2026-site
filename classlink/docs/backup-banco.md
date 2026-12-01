# Backup diário do banco

Rotina: `.github/workflows/backup-banco.yml` (GitHub Actions), todo dia às 03h00 de Brasília.

- Faz `pg_dump` (versão 18, a mesma do Neon) do banco de produção.
- Confere que a cópia abre e tem as tabelas, antes de seguir.
- Criptografa com AES-256 (gpg, senha `BACKUP_PASSPHRASE`). O arquivo sem criptografia nunca sai da máquina da Action.
- Guarda 30 dias como artefato da execução (repositório privado). Cada cópia tem poucos MB.

## Por que existe

O Neon deste projeto só permite voltar **6 horas** no tempo (restauração por ponto no tempo do plano atual).
Um contrato, nota ou ficha apagada por engano e percebida no dia seguinte não teria volta sem esta cópia.

## Como ligar (uma vez)

1. No GitHub: **Settings > Secrets and variables > Actions > New repository secret**.
2. `BACKUP_DATABASE_URL`: a conexão do Neon (Neon > projeto classlink > Connect). De preferência, um papel só de leitura.
3. `BACKUP_PASSPHRASE`: uma senha longa (20+ caracteres). **Guarde também fora do GitHub** (ex.: gerenciador de senhas). Sem ela, a cópia não abre.
4. Em **Actions > Backup diário do banco > Run workflow**, rode uma vez e confira "Backup feito" no resumo.

Sem os dois segredos, a rotina só deixa um aviso e não faz nada.

## Como restaurar

1. Em **Actions > Backup diário do banco**, abra a execução do dia desejado e baixe o artefato `classlink-AAAA-MM-DD.dump.gpg`.
2. Descriptografe:
   ```sh
   gpg --decrypt --output classlink.dump classlink-AAAA-MM-DD.dump.gpg
   ```
3. Restaure **num ramo novo do Neon** (nunca direto em produção), para conferir antes:
   ```sh
   pg_restore --no-owner --no-privileges --dbname="URL_DO_RAMO_NOVO" classlink.dump
   ```
4. Para recuperar só um registro, copie do ramo restaurado para produção. Para trocar tudo, promova o ramo no Neon.

Teste de restauração sugerido: uma vez por mês, num ramo descartável.
