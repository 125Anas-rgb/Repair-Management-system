-- Technicians accept or decline assigned jobs; the shop can ask the customer for parts.

-- AlterEnum
ALTER TYPE "ApprovalStatus" ADD VALUE 'PROVIDED';

-- CreateEnum
CREATE TYPE "CustomerRequestKind" AS ENUM ('APPROVAL', 'PARTS');

-- CreateEnum
CREATE TYPE "AssignmentStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED');

-- AlterTable
ALTER TABLE "approval_requests" ADD COLUMN     "kind" "CustomerRequestKind" NOT NULL DEFAULT 'APPROVAL';

-- AlterTable
ALTER TABLE "assignments" ADD COLUMN     "decline_reason" VARCHAR(500),
ADD COLUMN     "responded_at" TIMESTAMPTZ(6),
ADD COLUMN     "status" "AssignmentStatus" NOT NULL DEFAULT 'ACCEPTED';
