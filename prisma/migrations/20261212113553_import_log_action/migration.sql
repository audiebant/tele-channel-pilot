-- Import writes an IMPORT PostLog row. Add-only: Postgres cannot drop an enum value.
-- AlterEnum
ALTER TYPE "LogAction" ADD VALUE 'IMPORT';
