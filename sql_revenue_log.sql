-- ============================================================
-- Скрипт: постоянное хранение данных о выручке (revenue_log)
-- ============================================================
-- Проблема: функция revenue() читает данные из Invoice, но
-- Invoice удаляется каскадно при удалении Stay (через 5 мин
-- после generate_invoice). Из-за этого данные о выручке теряются.
--
-- Решение:
-- 1. Создаём таблицу revenue_log для постоянного хранения
-- 2. Триггер на Invoice: при смене payment_status на 'оплачен'
--    записываем запись в revenue_log
-- 3. Меняем revenue() на чтение из revenue_log
-- ============================================================

-- ===== 1. Создаём таблицу revenue_log =====

DROP TABLE IF EXISTS public.revenue_log CASCADE;

CREATE TABLE public.revenue_log (
    log_id SERIAL PRIMARY KEY,
    invoice_id INTEGER NOT NULL,
    invoice_number VARCHAR(20) NOT NULL,
    stay_id INTEGER NOT NULL,
    total_amount NUMERIC(10,2) NOT NULL,
    payment_date DATE NOT NULL DEFAULT CURRENT_DATE,
    logged_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Индекс для быстрого поиска по дате оплаты
CREATE INDEX idx_revenue_log_payment_date ON public.revenue_log (payment_date);

-- Индекс для поиска по invoice_id
CREATE INDEX idx_revenue_log_invoice ON public.revenue_log (invoice_id);

COMMENT ON TABLE public.revenue_log IS 'Журнал выручки (постоянное хранение оплаченных счетов)';

-- ===== 2. Функция-триггер: логирование оплаты счёта =====

CREATE OR REPLACE FUNCTION public.trg_invoice_after_update()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    -- Если payment_status изменился на 'оплачен' — записываем в revenue_log
    IF NEW.payment_status = 'оплачен' AND (OLD.payment_status IS DISTINCT FROM 'оплачен') THEN
        INSERT INTO public.revenue_log (invoice_id, invoice_number, stay_id, total_amount, payment_date)
        VALUES (NEW.invoice_id, NEW.invoice_number, NEW.stay_id, NEW.total_amount, COALESCE(NEW.issue_date, CURRENT_DATE));
    END IF;
    RETURN NEW;
END;
$$;

-- Триггер: после обновления Invoice
DROP TRIGGER IF EXISTS trg_invoice_after_update ON public.invoice;
CREATE TRIGGER trg_invoice_after_update
    AFTER UPDATE ON public.invoice
    FOR EACH ROW
    EXECUTE FUNCTION public.trg_invoice_after_update();

-- ===== 3. Меняем функцию revenue() на чтение из revenue_log =====

CREATE OR REPLACE FUNCTION public.revenue(p_start DATE, p_end DATE)
RETURNS NUMERIC
LANGUAGE sql
AS $$
    SELECT COALESCE(SUM(total_amount), 0)
    FROM public.revenue_log
    WHERE payment_date BETWEEN p_start AND p_end;
$$;

ALTER FUNCTION public.revenue(p_start DATE, p_end DATE) OWNER TO postgres;

-- ===== 4. Права доступа =====

GRANT ALL ON TABLE public.revenue_log TO admin_role;
GRANT SELECT ON TABLE public.revenue_log TO director_role;
GRANT SELECT ON TABLE public.revenue_log TO accountant_role;
GRANT USAGE ON SEQUENCE public.revenue_log_log_id_seq TO admin_role;
GRANT USAGE ON SEQUENCE public.revenue_log_log_id_seq TO director_role;
GRANT USAGE ON SEQUENCE public.revenue_log_log_id_seq TO accountant_role;

-- ===== 5. Переносим существующие оплаченные счета в revenue_log =====

INSERT INTO public.revenue_log (invoice_id, invoice_number, stay_id, total_amount, payment_date)
SELECT invoice_id, invoice_number, stay_id, total_amount, issue_date
FROM public.invoice
WHERE payment_status = 'оплачен'
ON CONFLICT DO NOTHING;