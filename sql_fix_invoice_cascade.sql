-- Исправление: счета (Invoice) не должны удаляться при удалении проживания (Stay)
-- 1. Снимаем NOT NULL с stay_id в invoice (чтобы ON DELETE SET NULL мог работать)
-- 2. Меняем ON DELETE CASCADE на ON DELETE SET NULL
-- 3. Снимаем NOT NULL с stay_id в revenue_log (для триггера trg_invoice_after_update)

-- 1. Invoice: снимаем NOT NULL с stay_id
ALTER TABLE ONLY public.invoice
    ALTER COLUMN stay_id DROP NOT NULL;

-- 2. Invoice: меняем внешний ключ с CASCADE на SET NULL
ALTER TABLE ONLY public.invoice
    DROP CONSTRAINT IF EXISTS invoice_stay_id_fkey;

ALTER TABLE ONLY public.invoice
    ADD CONSTRAINT invoice_stay_id_fkey
    FOREIGN KEY (stay_id)
    REFERENCES public.stay(stay_id)
    ON DELETE SET NULL;

-- 3. Revenue_log: снимаем NOT NULL с stay_id (триггер может записать NULL, если Stay удалён)
ALTER TABLE ONLY public.revenue_log
    ALTER COLUMN stay_id DROP NOT NULL;