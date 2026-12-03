# Migrações de banco

O TDC usa SQLite com esquema **idempotente e aditivo**: `src/db.js` e `src/schema3.js` aplicam `CREATE TABLE/INDEX IF NOT EXISTS` na abertura; não há remoção nem renomeação de colunas. `migrations/schema-snapshot.sql` é o DDL exato produzido por um banco novo desta versão (extraído de `sqlite_master`), para revisão e comparação.

Procedimento: (1) backup verificado; (2) subir a nova versão (a migração acontece na abertura); (3) `GET /api/infra/data` e `PRAGMA integrity_check`/`foreign_key_check` (Data Center) devem estar OK; (4) em caso de falha, restaurar o backup (ROLLBACK.md).
