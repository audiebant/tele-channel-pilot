-- Cancelling a schedule writes an UNSCHEDULE PostLog row. Add-only: Postgres cannot drop an enum value.
-- AlterEnum
ALTER TYPE "LogAction" ADD VALUE 'UNSCHEDULE';
