-- ============================================================
-- Триггер: проверка вместимости номера + уникальность гостя
-- ============================================================
-- 1. Запрещает заселение в номер, если количество активных
--    проживающих (check_out_date IS NULL) >= capacity номера
-- 2. Запрещает создание второго активного проживания для одного гостя
-- ============================================================

CREATE OR REPLACE FUNCTION public.check_room_capacity()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_capacity INTEGER;
    v_current_guests INTEGER;
    v_existing_guest INTEGER;
BEGIN
    -- Проверка 1: Гость не должен уже иметь активное проживание
    SELECT 1 INTO v_existing_guest
    FROM public.stay
    WHERE guest_id = NEW.guest_id
      AND check_out_date IS NULL
      AND (TG_OP = 'INSERT' OR stay_id <> NEW.stay_id)
    LIMIT 1;

    IF FOUND THEN
        RAISE EXCEPTION 'Гость #% уже имеет активное проживание. Один гость не может проживать в двух номерах одновременно.',
            NEW.guest_id;
    END IF;

    -- Проверка 2: Вместимость номера
    SELECT capacity INTO v_capacity
    FROM public.room
    WHERE room_id = NEW.room_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Номер с ID % не найден', NEW.room_id;
    END IF;

    -- Считаем текущих активных проживающих (исключая текущую запись при UPDATE)
    SELECT COUNT(*) INTO v_current_guests
    FROM public.stay
    WHERE room_id = NEW.room_id
      AND check_out_date IS NULL
      AND (TG_OP = 'INSERT' OR stay_id <> NEW.stay_id);

    IF v_current_guests >= v_capacity THEN
        RAISE EXCEPTION 'Номер #% (вместимость: %) уже полностью занят (% чел.). Заселение невозможно.',
            NEW.room_id, v_capacity, v_current_guests;
    END IF;

    RETURN NEW;
END;
$$;

ALTER FUNCTION public.check_room_capacity() OWNER TO postgres;

-- Вешаем триггер на INSERT и UPDATE таблицы Stay
DROP TRIGGER IF EXISTS trg_stay_check_capacity ON public.stay;
CREATE TRIGGER trg_stay_check_capacity
    BEFORE INSERT OR UPDATE ON public.stay
    FOR EACH ROW
    EXECUTE FUNCTION public.check_room_capacity();