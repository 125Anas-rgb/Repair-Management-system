-- Store phone numbers in international E.164 format (+923001234567).
-- Converts existing Pakistani local numbers (03001234567, 0421234567) by replacing the leading 0 with +92.
-- Numbers already starting with + are left as they are.

UPDATE "users"     SET "phone" = '+92' || substring("phone" FROM 2) WHERE "phone" ~ '^0[1-9][0-9]{8,10}$';
UPDATE "shops"     SET "phone" = '+92' || substring("phone" FROM 2) WHERE "phone" ~ '^0[1-9][0-9]{8,10}$';
UPDATE "customers" SET "phone" = '+92' || substring("phone" FROM 2) WHERE "phone" ~ '^0[1-9][0-9]{8,10}$';
