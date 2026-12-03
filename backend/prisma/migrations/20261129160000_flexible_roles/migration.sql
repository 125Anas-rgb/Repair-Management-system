-- Flexible roles (FR-70 updated):
-- * one shop admin per shop = shops.primary_admin_id
-- * every member's work roles: front desk, technician, or both
-- Existing data is converted before the old "role" column is removed.

-- AlterTable
ALTER TABLE "shop_members" ADD COLUMN     "is_front_desk" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "is_technician" BOOLEAN NOT NULL DEFAULT false;

-- Convert old single roles into the new flags
UPDATE "shop_members" SET "is_front_desk" = true WHERE "role" = 'FRONT_DESK';
UPDATE "shop_members" SET "is_technician" = true WHERE "role" = 'TECHNICIAN';

-- Shops without a recorded admin: the earliest SHOP_ADMIN member becomes the admin
UPDATE "shops" s SET "primary_admin_id" = (
  SELECT m."user_id" FROM "shop_members" m
  WHERE m."shop_id" = s."id" AND m."role" = 'SHOP_ADMIN'
  ORDER BY m."created_at" LIMIT 1
) WHERE s."primary_admin_id" IS NULL;

-- Any other SHOP_ADMIN members (only one admin is allowed now) become front desk
UPDATE "shop_members" m SET "is_front_desk" = true
FROM "shops" s
WHERE m."shop_id" = s."id" AND m."role" = 'SHOP_ADMIN' AND s."primary_admin_id" IS DISTINCT FROM m."user_id";

-- AlterTable
ALTER TABLE "shop_members" DROP COLUMN "role";

-- DropEnum
DROP TYPE "ShopRole";
