-- Corpus cleaning is applied when the transcript is built, never on the pool: the
-- report records what was left out and why, so the audit follows the rules that ran.
-- AlterTable
ALTER TABLE "GroupReport" ADD COLUMN     "excludedJson" JSONB;
