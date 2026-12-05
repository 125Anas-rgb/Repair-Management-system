-- Quality-check test reports (FR-47, FR-48).
-- Written when a ticket leaves Quality check: each checklist item passed, failed or not applicable.

-- CreateEnum
CREATE TYPE "QcResult" AS ENUM ('PASSED', 'FAILED');

-- CreateTable
CREATE TABLE "quality_checks" (
    "id" UUID NOT NULL,
    "shop_id" UUID NOT NULL,
    "ticket_id" UUID NOT NULL,
    "tested_by" UUID NOT NULL,
    "result" "QcResult" NOT NULL,
    "items" JSONB NOT NULL,
    "comments" VARCHAR(1000),
    "next_status" "TicketStatus" NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "quality_checks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "quality_checks_ticket_id_created_at_idx" ON "quality_checks"("ticket_id", "created_at");

-- AddForeignKey
ALTER TABLE "quality_checks" ADD CONSTRAINT "quality_checks_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quality_checks" ADD CONSTRAINT "quality_checks_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "repair_tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quality_checks" ADD CONSTRAINT "quality_checks_tested_by_fkey" FOREIGN KEY ("tested_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
