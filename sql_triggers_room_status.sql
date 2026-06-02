-- ============================================================
-- Триггеры для автоматического обновления статуса комнаты
-- ============================================================
-- 1. При заселении (INSERT в Stay) -> комната становится "занят"
-- 2. При выезде (UPDATE check_out_date в Stay) -> комната "уборка"
--    (через 5 минут бэкенд сменит на "свободен")
-- 3. При удалении записи проживания (DELETE из Stay) -> комната "уборка"
-- ============================================================

-- Функция триггера: при вставке в Stay
CREATE OR REPLACE FUNCTION public.trg_stay_after_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    -- Устанавливаем статус комнаты на "занят"
    UPDATE public.room
    SET status = 'занят'
    WHERE room_id = NEW.room_id;
    RETURN NEW;
END;
$$;

-- Триггер: после вставки записи проживания
DROP TRIGGER IF EXISTS trg_stay_after_insert ON public.stay;
CREATE TRIGGER trg_stay_after_insert
    AFTER INSERT ON public.stay
    FOR EACH ROW
    EXECUTE FUNCTION public.trg_stay_after_insert();


-- Функция триггера: при обновлении Stay (выезд)
CREATE OR REPLACE FUNCTION public.trg_stay_after_update()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    -- Если проставлена дата выезда (check_out_date) — гость выехал
    IF NEW.check_out_date IS NOT NULL THEN
        -- Проверяем, нет ли других активных проживаний в этой комнате
        IF NOT EXISTS (
            SELECT 1 FROM public.stay
            WHERE room_id = NEW.room_id
              AND stay_id <> NEW.stay_id
              AND check_out_date IS NULL
        ) THEN
            UPDATE public.room
            SET status = 'уборка'
            WHERE room_id = NEW.room_id;
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

-- Триггер: после обновления записи проживания
DROP TRIGGER IF EXISTS trg_stay_after_update ON public.stay;
CREATE TRIGGER trg_stay_after_update
    AFTER UPDATE ON public.stay
    FOR EACH ROW
    EXECUTE FUNCTION public.trg_stay_after_update();


-- Функция триггера: при удалении из Stay
CREATE OR REPLACE FUNCTION public.trg_stay_after_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    -- Проверяем, нет ли других активных проживаний в этой комнате
    IF NOT EXISTS (
        SELECT 1 FROM public.stay
        WHERE room_id = OLD.room_id
          AND stay_id <> OLD.stay_id
          AND check_out_date IS NULL
    ) THEN
        UPDATE public.room
        SET status = 'уборка'
        WHERE room_id = OLD.room_id;
    END IF;
    RETURN OLD;
END;
$$;

-- Триггер: после удаления записи проживания
DROP TRIGGER IF EXISTS trg_stay_after_delete ON public.stay;
CREATE TRIGGER trg_stay_after_delete
    AFTER DELETE ON public.stay
    FOR EACH ROW
    EXECUTE FUNCTION public.trg_stay_after_delete();


-- ============================================================
-- Функция для ручного сброса статуса "уборка" -> "свободен"
-- (используется бэкендом после таймера 5 минут)
-- ============================================================
CREATE OR REPLACE FUNCTION public.finish_cleaning(p_room_id INTEGER)
RETURNS VOID
LANGUAGE plpgsql
AS $$
BEGIN
    UPDATE public.room
    SET status = 'свободен'
    WHERE room_id = p_room_id AND status = 'уборка';
END;
$$;