-- Customer approval requests with a short conversation (FR-26, FR-29).
-- The customer can approve or decline from the tracking page, so a status change may have no staff actor.

-- CreateEnum
CREATE TYPE "ApprovalStatus" AS ENUM ('PENDING', 'APPROVED', 'DECLINED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "ApprovalDecider" AS ENUM ('CUSTOMER', 'STAFF');

-- CreateEnum
CREATE TYPE "MessageSender" AS ENUM ('CUSTOMER', 'STAFF');

-- DropForeignKey
ALTER TABLE "status_history" DROP CONSTRAINT "status_history_actor_id_fkey";

-- AlterTable
ALTER TABLE "status_history" ALTER COLUMN "actor_id" DROP NOT NULL;

-- CreateTable
CREATE TABLE "approval_requests" (
    "id" UUID NOT NULL,
    "shop_id" UUID NOT NULL,
    "ticket_id" UUID NOT NULL,
    "requested_by" UUID NOT NULL,
    "title" VARCHAR(150) NOT NULL,
    "details" VARCHAR(1000),
    "estimated_cost" INTEGER,
    "status" "ApprovalStatus" NOT NULL DEFAULT 'PENDING',
    "decided_by" "ApprovalDecider",
    "decided_by_id" UUID,
    "decision_note" VARCHAR(500),
    "decided_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "approval_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approval_messages" (
    "id" UUID NOT NULL,
    "shop_id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "sender" "MessageSender" NOT NULL,
    "staff_id" UUID,
    "body" VARCHAR(1000) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "approval_messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "approval_requests_ticket_id_created_at_idx" ON "approval_requests"("ticket_id", "created_at");

-- CreateIndex
CREATE INDEX "approval_messages_request_id_created_at_idx" ON "approval_messages"("request_id", "created_at");

-- AddForeignKey
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "repair_tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_requested_by_fkey" FOREIGN KEY ("requested_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_decided_by_id_fkey" FOREIGN KEY ("decided_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_messages" ADD CONSTRAINT "approval_messages_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_messages" ADD CONSTRAINT "approval_messages_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "approval_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_messages" ADD CONSTRAINT "approval_messages_staff_id_fkey" FOREIGN KEY ("staff_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "status_history" ADD CONSTRAINT "status_history_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
