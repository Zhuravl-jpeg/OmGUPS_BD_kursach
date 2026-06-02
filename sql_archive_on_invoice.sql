-- ============================================================
-- Скрипт: архивное хранение выписанных гостей + авто-выселение
-- ============================================================
-- 1. Преобразуем VIEW archive_last_year в реальную таблицу
-- 2. Модифицируем generate_invoice: создаёт счёт → архивирует → помечает комнату
--    (удаление Stay происходит через 5 минут на стороне бэкенда,
--     чтобы Invoice был виден пользователю какое-то время)
-- ============================================================

-- ===== 1. Создаём таблицу archive_last_year вместо представления =====

-- Удаляем существующую таблицу/представление (если скрипт запускается повторно)
DROP TABLE IF EXISTS public.archive_last_year CASCADE;

-- Создаём таблицу для хранения архива выписанных гостей
CREATE TABLE public.archive_last_year (
    archive_id SERIAL PRIMARY KEY,
    full_name VARCHAR(150) NOT NULL,
    passport_series VARCHAR(10) NOT NULL,
    passport_number VARCHAR(20) NOT NULL,
    room_number VARCHAR(10) NOT NULL,
    category VARCHAR(50) NOT NULL,
    check_in_date DATE NOT NULL,
    check_out_date DATE NOT NULL,
    archived_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Индекс для быстрого поиска по дате выезда
CREATE INDEX idx_archive_check_out ON public.archive_last_year (check_out_date);

-- Комментарий
COMMENT ON TABLE public.archive_last_year IS 'Архив выписанных гостей (заполняется при формировании счёта)';

-- Права: директор может просматривать архив
GRANT SELECT ON TABLE public.archive_last_year TO director_role;
GRANT USAGE ON SEQUENCE public.archive_last_year_archive_id_seq TO director_role;

-- ===== 2. Модифицируем функцию generate_invoice =====
-- Функция ТОЛЬКО создаёт счёт + архивирует данные + ставит комнату на уборку.
-- Удаление Stay (и каскадное удаление Invoice) происходит через 5 минут
-- на стороне бэкенда, чтобы пользователь успел увидеть созданный счёт.

CREATE OR REPLACE FUNCTION public.generate_invoice(p_stay_id INTEGER)
RETURNS INTEGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_nights INTEGER;
    v_price_per_night NUMERIC(10,2);
    v_services_total NUMERIC(10,2);
    v_total NUMERIC(10,2);
    v_invoice_number VARCHAR(20);
    v_invoice_id INTEGER;
    v_guest_id INTEGER;
    v_room_id INTEGER;
    v_check_in DATE;
    v_check_out DATE;
    v_guest_full_name VARCHAR(150);
    v_guest_passport_series VARCHAR(10);
    v_guest_passport_number VARCHAR(20);
    v_room_number VARCHAR(10);
    v_category_name VARCHAR(50);
BEGIN
    -- Проверяем, не выставлен ли уже счёт
    IF EXISTS (SELECT 1 FROM Invoice WHERE stay_id = p_stay_id) THEN
        RAISE EXCEPTION 'Счёт для проживания % уже существует', p_stay_id;
    END IF;

    -- Получаем данные проживания для архивации
    SELECT s.guest_id, s.room_id, s.check_in_date, COALESCE(s.check_out_date, CURRENT_DATE),
           g.full_name, g.passport_series, g.passport_number,
           r.room_number, c.name
    INTO v_guest_id, v_room_id, v_check_in, v_check_out,
         v_guest_full_name, v_guest_passport_series, v_guest_passport_number,
         v_room_number, v_category_name
    FROM Stay s
    JOIN Guest g ON s.guest_id = g.guest_id
    JOIN Room r ON s.room_id = r.room_id
    JOIN Category c ON r.category_id = c.category_id
    WHERE s.stay_id = p_stay_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Проживание с ID % не найдено', p_stay_id;
    END IF;

    -- Количество ночей
    v_nights := v_check_out - v_check_in;

    -- Цена за ночь
    SELECT c.base_price_per_night INTO v_price_per_night
    FROM Stay s
    JOIN Room r ON s.room_id = r.room_id
    JOIN Category c ON r.category_id = c.category_id
    WHERE s.stay_id = p_stay_id;

    -- Сумма за услуги
    SELECT COALESCE(SUM(rs.quantity * srv.unit_price), 0)
    INTO v_services_total
    FROM Rendered_Service rs
    JOIN Service srv ON rs.service_id = srv.service_id
    WHERE rs.stay_id = p_stay_id;

    v_total := v_nights * v_price_per_night + v_services_total;
    v_invoice_number := 'INV-' || TO_CHAR(CURRENT_DATE, 'YYYYMMDD') || '-' || p_stay_id;

    -- 1. Создаём счёт
    INSERT INTO Invoice (stay_id, invoice_number, total_amount)
    VALUES (p_stay_id, v_invoice_number, v_total)
    RETURNING invoice_id INTO v_invoice_id;

    -- 2. Архивируем данные гостя
    INSERT INTO public.archive_last_year
        (full_name, passport_series, passport_number, room_number, category, check_in_date, check_out_date)
    VALUES
        (v_guest_full_name, v_guest_passport_series, v_guest_passport_number,
         v_room_number, v_category_name, v_check_in, v_check_out);

    -- 3. Помечаем комнату на уборку
    UPDATE public.room SET status = 'уборка' WHERE room_id = v_room_id;

    -- НЕ удаляем Stay! Бэкенд сделает это через 5 минут,
    -- чтобы Invoice был виден пользователю.
    -- (Invoice имеет ON DELETE CASCADE на stay_id, поэтому
    --  удаление Stay мгновенно удалит и Invoice)

    RETURN v_invoice_id;
END;
$$;

ALTER FUNCTION public.generate_invoice(p_stay_id INTEGER) OWNER TO postgres;