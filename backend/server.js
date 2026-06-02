// backend/server.js
import express from 'express';
import cors from 'cors';
import pkg from 'pg';
const { Pool } = pkg;

const app = express();
app.use(cors());
app.use(express.json());

// ===== НАСТРОЙКИ ПОДКЛЮЧЕНИЯ К БД =====
// ЗАМЕНИТЕ ЭТИ ПАРАМЕТРЫ НА СВОИ!
const pool = new Pool({
  user: 'postgres',      // ваше имя пользователя
  password: '123', // пароль
  host: 'localhost',
  port: 5432,
  database: 'kursach',  // имя вашей базы данных (скорее всего postgres)
});

// Проверка подключения при старте
pool.connect((err, client, release) => {
  if (err) {
    console.error('Ошибка подключения к БД:', err.stack);
  } else {
    console.log('✅ Подключено к PostgreSQL');
    release();
  }
});

// ===== ВСПОМОГАТЕЛЬНЫЕ ФУНКЦИИ =====

// Константа: время уборки в миллисекундах (5 минут)
const CLEANING_DURATION_MS = 5 * 60 * 1000;

// Планирует смену статуса комнаты с "уборка" на "свободен" через 5 минут
function scheduleRoomCleanup(roomId) {
  console.log(`🧹 Комната #${roomId} — уборка началась, через 5 минут станет "свободен"`);
  setTimeout(async () => {
    try {
      // Используем SQL-функцию finish_cleaning, которая меняет статус только если он всё ещё "уборка"
      await pool.query('SELECT public.finish_cleaning($1)', [roomId]);
      console.log(`✅ Комната #${roomId} — уборка завершена, статус: "свободен"`);
    } catch (err) {
      console.error(`❌ Ошибка при завершении уборки комнаты #${roomId}:`, err.message);
    }
  }, CLEANING_DURATION_MS);
}

// Восстановление таймеров уборки после перезапуска сервера
async function recoverCleaningTimers() {
  try {
    const result = await pool.query(
      `SELECT room_id FROM public.room WHERE status = 'уборка'`
    );
    for (const row of result.rows) {
      console.log(`🔄 Восстановление таймера уборки для комнаты #${row.room_id}`);
      scheduleRoomCleanup(row.room_id);
    }
    if (result.rows.length > 0) {
      console.log(`🔄 Восстановлено ${result.rows.length} таймеров уборки`);
    }
  } catch (err) {
    console.error('❌ Ошибка восстановления таймеров уборки:', err.message);
  }
}

// Удаляет брони, у которых check_in_date уже прошла
async function cleanupExpiredBookings() {
  try {
    const result = await pool.query(
      `DELETE FROM public.booking WHERE check_in_date < CURRENT_DATE RETURNING booking_id`
    );
    for (const row of result.rows) {
      console.log(`⏰ Бронь #${row.booking_id} удалена — дата заезда прошла`);
    }
    if (result.rows.length > 0) {
      console.log(`⏰ Удалено ${result.rows.length} просроченных броней`);
    }
  } catch (err) {
    console.error('❌ Ошибка при очистке просроченных броней:', err.message);
  }
}

// Запускаем восстановление после подключения к БД
recoverCleaningTimers();
cleanupExpiredBookings();

// ===== 1. Эндпоинты для просмотра таблиц =====
app.get('/api/tables/:table', async (req, res) => {
  const { table } = req.params;
  // Разрешённые таблицы (для безопасности)
  const allowedTables = [
    'category', 'guest', 'room', 'stay', 'booking',
    'invoice', 'organization', 'rendered_service', 'service',
    'archive_last_year', 'current_guests'
  ];
  if (!allowedTables.includes(table)) {
    return res.status(403).json({ error: 'Таблица недоступна' });
  }
  try {
    // Перед загрузкой броней чистим просроченные
    if (table === 'booking') {
      await cleanupExpiredBookings();
    }
    const result = await pool.query(`SELECT * FROM public.${table}`);
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

// ===== 2. CRUD эндпоинты =====

// --- INSERT ---
app.post('/api/tables/:table', async (req, res) => {
  const { table } = req.params;
  const data = req.body;
  const allowedTables = [
    'category', 'guest', 'room', 'stay', 'booking',
    'invoice', 'organization', 'rendered_service', 'service'
  ];
  if (!allowedTables.includes(table)) {
    return res.status(403).json({ error: 'Таблица недоступна' });
  }
  try {
    // Если добавляем запись в Stay — проверки ДО вставки
    if (table === 'stay') {
      const roomId = data.room_id;
      const guestId = data.guest_id;

      // Проверка 0: Дата выезда обязательна
      if (!data.check_out_date) {
        return res.status(400).json({
          error: 'При заселении обязательно указывать дату выезда (check_out_date).'
        });
      }

      // Проверка 1: Гость не должен уже иметь активное проживание
      const existingStay = await pool.query(
        `SELECT 1 FROM public.stay
         WHERE guest_id = $1 AND check_out_date IS NULL
         LIMIT 1`,
        [guestId]
      );
      if (existingStay.rows.length > 0) {
        return res.status(409).json({
          error: `Гость #${guestId} уже имеет активное проживание. Один гость не может проживать в двух номерах одновременно.`
        });
      }

      // Проверка 2: Вместимость комнаты
      const roomInfo = await pool.query(
        `SELECT capacity FROM public.room WHERE room_id = $1`,
        [roomId]
      );
      if (roomInfo.rows.length === 0) {
        return res.status(404).json({ error: `Номер #${roomId} не найден` });
      }
      const capacity = roomInfo.rows[0].capacity;

      // Считаем текущих активных проживающих в этой комнате (check_out_date IS NULL)
      const activeCount = await pool.query(
        `SELECT COUNT(*) AS cnt FROM public.stay
         WHERE room_id = $1 AND check_out_date IS NULL`,
        [roomId]
      );
      const currentGuests = parseInt(activeCount.rows[0].cnt);

      if (currentGuests >= capacity) {
        return res.status(409).json({
          error: `Номер #${roomId} (вместимость: ${capacity}) уже полностью занят (${currentGuests} чел.). Заселение невозможно.`
        });
      }

      // Проверка 3: Комната не на уборке
      const roomStatus = await pool.query(
        `SELECT status FROM public.room WHERE room_id = $1`,
        [roomId]
      );
      if (roomStatus.rows.length > 0 && roomStatus.rows[0].status === 'уборка') {
        return res.status(409).json({ error: `Номер #${roomId} находится на уборке. Заселение невозможно.` });
      }

      // Проверка 4: Если на номер есть активные брони — заселение только по этой броне
      const activeBookings = await pool.query(
        `SELECT booking_id, guest_id FROM public.booking
         WHERE room_id = $1 AND status = 'активна'
         ORDER BY check_in_date ASC`,
        [roomId]
      );
      if (activeBookings.rows.length > 0) {
        // Если есть активные брони, но booking_id не передан — запрещаем
        if (!data.booking_id) {
          return res.status(409).json({
            error: `Номер #${roomId} забронирован. Заселение возможно только через бронирование (укажите booking_id).`
          });
        }
        // Проверяем, что переданный booking_id относится к этому номеру и имеет статус 'активна'
        const matchingBooking = activeBookings.rows.find(b => b.booking_id === data.booking_id);
        if (!matchingBooking) {
          return res.status(409).json({
            error: `Бронь #${data.booking_id} не найдена для номера #${roomId} или уже подтверждена.`
          });
        }
        // Проверяем, что гость совпадает с гостем в брони
        if (matchingBooking.guest_id !== data.guest_id) {
          return res.status(409).json({
            error: `Гость #${data.guest_id} не соответствует гостю #${matchingBooking.guest_id} из брони #${data.booking_id}. Заселение возможно только для забронировавшего гостя.`
          });
        }
      }
    }

    // Если добавляем запись в Booking — проверки
    if (table === 'booking') {
      if (!data.guest_id || data.guest_id === '' || data.guest_id === null) {
        return res.status(400).json({ error: 'При создании брони обязательно указывать Гостя.' });
      }
      // Проверяем, что дата выезда указана
      if (!data.check_out_date) {
        return res.status(400).json({
          error: 'При бронировании обязательно указывать дату выезда (check_out_date).'
        });
      }
      // Проверяем, что дата заезда не в прошлом
      if (data.check_in_date) {
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const checkIn = new Date(data.check_in_date);
        if (checkIn < today) {
          return res.status(400).json({
            error: `Дата заезда (${data.check_in_date}) уже прошла. Нельзя создать просроченную бронь.`
          });
        }
      }

      // Проверяем, что на этот номер нет других активных броней с пересекающимися датами
      if (data.room_id && data.check_in_date && data.check_out_date) {
        const overlapping = await pool.query(
          `SELECT 1 FROM public.booking
           WHERE room_id = $1
             AND status = 'активна'
             AND check_in_date <= $3
             AND check_out_date >= $2
           LIMIT 1`,
          [data.room_id, data.check_in_date, data.check_out_date]
        );
        if (overlapping.rows.length > 0) {
          return res.status(409).json({
            error: `Номер #${data.room_id} уже забронирован на эти даты (${data.check_in_date} – ${data.check_out_date}). Выберите другие даты или другой номер.`
          });
        }
      }

      // При создании брони статус всегда принудительно "активна"
      data.status = 'активна';
    }

    // Если добавляем запись в Rendered_Service — проверки
    if (table === 'rendered_service') {
      const serviceId = data.service_id;
      if (serviceId) {
        const serviceInfo = await pool.query(
          `SELECT name FROM public.service WHERE service_id = $1`,
          [serviceId]
        );
        if (serviceInfo.rows.length > 0) {
          const serviceName = serviceInfo.rows[0].name;
          if ((serviceName === 'Завтрак' || serviceName === 'Обед') && data.quantity !== 1) {
            return res.status(400).json({
              error: `Услуга "${serviceName}" может быть оказана только в количестве 1.`
            });
          }
        }
      }
    }

    const columns = Object.keys(data);
    const values = Object.values(data);
    const placeholders = values.map((_, i) => `$${i + 1}`).join(', ');
    const quotedColumns = columns.map(c => `"${c}"`).join(', ');
    const result = await pool.query(
      `INSERT INTO public.${table} (${quotedColumns}) VALUES (${placeholders}) RETURNING *`,
      values
    );
    const newRecord = result.rows[0];

    // Если добавили запись в Stay — обновляем статус комнаты на "занят"
    if (table === 'stay' && newRecord) {
      await pool.query(
        `UPDATE public.room SET status = 'занят' WHERE room_id = $1`,
        [newRecord.room_id]
      );
      console.log(`🛏️ Комната #${newRecord.room_id} помечена как "занят" (заселение)`);

      // Если Stay создан через бронирование — обновляем статус брони и ставим таймер удаления
      if (newRecord.booking_id) {
        const bookingId = newRecord.booking_id;
        // Ставим статус "подтверждена"
        await pool.query(
          `UPDATE public.booking SET status = 'подтверждена' WHERE booking_id = $1`,
          [bookingId]
        );
        console.log(`📋 Бронь #${bookingId} — статус изменён на "подтверждена"`);

        // Таймер на 1 минуту: удаляем бронь
        setTimeout(async () => {
          try {
            const checkBooking = await pool.query(
              `SELECT 1 FROM public.booking WHERE booking_id = $1`,
              [bookingId]
            );
            if (checkBooking.rows.length === 0) {
              console.log(`⏭️ Бронь #${bookingId} уже удалена`);
              return;
            }
            await pool.query(
              `DELETE FROM public.booking WHERE booking_id = $1`,
              [bookingId]
            );
            console.log(`🗑️ Бронь #${bookingId} удалена через 1 минуту после заселения`);
          } catch (err) {
            console.error(`❌ Ошибка при удалении брони #${bookingId}:`, err.message);
          }
        }, 60 * 1000);
      }
    }

    res.status(201).json(newRecord);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

// --- UPDATE ---
app.put('/api/tables/:table/:id', async (req, res) => {
  const { table, id } = req.params;
  const data = req.body;
  const allowedTables = [
    'category', 'guest', 'room', 'stay', 'booking',
    'invoice', 'organization', 'rendered_service', 'service'
  ];
  if (!allowedTables.includes(table)) {
    return res.status(403).json({ error: 'Таблица недоступна' });
  }
  // Определяем имя первичного ключа для таблицы
  const pkMap = {
    category: 'category_id',
    guest: 'guest_id',
    room: 'room_id',
    stay: 'stay_id',
    booking: 'booking_id',
    invoice: 'invoice_id',
    organization: 'org_id',
    rendered_service: 'render_id',
    service: 'service_id'
  };
  const pk = pkMap[table];
  if (!pk) return res.status(400).json({ error: 'Неизвестная таблица' });
  try {
    const columns = Object.keys(data);
    const values = Object.values(data);
    const setClauses = columns.map((col, i) => `"${col}" = $${i + 1}`).join(', ');
    values.push(parseInt(id));
    const result = await pool.query(
      `UPDATE public.${table} SET ${setClauses} WHERE ${pk} = $${values.length} RETURNING *`,
      values
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'Запись не найдена' });
    const updatedRecord = result.rows[0];

    // Если обновили Booking и статус стал "отменена" — ставим таймер на удаление через 5 минут
    if (table === 'booking' && updatedRecord.status === 'отменена') {
      console.log(`❌ Бронь #${id} отменена. Будет удалена через 5 минут.`);
      setTimeout(async () => {
        try {
          const checkBooking = await pool.query(
            `SELECT 1 FROM public.booking WHERE booking_id = $1`,
            [parseInt(id)]
          );
          if (checkBooking.rows.length === 0) {
            console.log(`⏭️ Бронь #${id} уже удалена`);
            return;
          }
          await pool.query(
            `DELETE FROM public.booking WHERE booking_id = $1`,
            [parseInt(id)]
          );
          console.log(`🗑️ Отменённая бронь #${id} удалена через 5 минут`);
        } catch (err) {
          console.error(`❌ Ошибка при удалении отменённой брони #${id}:`, err.message);
        }
      }, 5 * 60 * 1000);
    }

    // Если обновили Stay и проставили check_out_date — гость выехал, комната на уборку
    if (table === 'stay' && updatedRecord.check_out_date) {
      // Проверяем, нет ли других активных проживаний в этой комнате
      const activeStays = await pool.query(
        `SELECT 1 FROM public.stay
         WHERE room_id = $1 AND stay_id <> $2 AND check_out_date IS NULL
         LIMIT 1`,
        [updatedRecord.room_id, parseInt(id)]
      );
      if (activeStays.rows.length === 0) {
        await pool.query(
          `UPDATE public.room SET status = 'уборка' WHERE room_id = $1`,
          [updatedRecord.room_id]
        );
        console.log(`🧹 Комната #${updatedRecord.room_id} — гость выехал, статус: "уборка"`);
        // Запускаем таймер на 5 минут для смены "уборка" -> "свободен"
        scheduleRoomCleanup(updatedRecord.room_id);
      }
    }

    res.json(updatedRecord);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

// --- DELETE ---
app.delete('/api/tables/:table/:id', async (req, res) => {
  const { table, id } = req.params;
  const allowedTables = [
    'category', 'guest', 'room', 'stay', 'booking',
    'invoice', 'organization', 'rendered_service', 'service'
  ];
  if (!allowedTables.includes(table)) {
    return res.status(403).json({ error: 'Таблица недоступна' });
  }
  const pkMap = {
    category: 'category_id',
    guest: 'guest_id',
    room: 'room_id',
    stay: 'stay_id',
    booking: 'booking_id',
    invoice: 'invoice_id',
    organization: 'org_id',
    rendered_service: 'render_id',
    service: 'service_id'
  };
  const pk = pkMap[table];
  if (!pk) return res.status(400).json({ error: 'Неизвестная таблица' });

  // Запрещаем удаление счетов (Invoice) — они должны храниться вечно
  if (table === 'invoice') {
    return res.status(403).json({ error: 'Удаление счетов запрещено. Счета хранятся в системе постоянно.' });
  }

  try {
    // Сначала получаем запись, чтобы знать room_id (для Stay)
    let deletedRecord = null;
    if (table === 'stay') {
      const beforeDelete = await pool.query(
        `SELECT * FROM public.stay WHERE ${pk} = $1`,
        [parseInt(id)]
      );
      if (beforeDelete.rows.length > 0) {
        deletedRecord = beforeDelete.rows[0];
      }
    }

    const result = await pool.query(
      `DELETE FROM public.${table} WHERE ${pk} = $1 RETURNING *`,
      [parseInt(id)]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'Запись не найдена' });

    // Если удалили запись из Stay — комната на уборку
    if (table === 'stay' && deletedRecord) {
      // Проверяем, нет ли других активных проживаний в этой комнате
      const activeStays = await pool.query(
        `SELECT 1 FROM public.stay
         WHERE room_id = $1 AND stay_id <> $2 AND check_out_date IS NULL
         LIMIT 1`,
        [deletedRecord.room_id, parseInt(id)]
      );
      if (activeStays.rows.length === 0) {
        await pool.query(
          `UPDATE public.room SET status = 'уборка' WHERE room_id = $1`,
          [deletedRecord.room_id]
        );
        console.log(`🧹 Комната #${deletedRecord.room_id} — проживание удалено, статус: "уборка"`);
        // Запускаем таймер на 5 минут для смены "уборка" -> "свободен"
        scheduleRoomCleanup(deletedRecord.room_id);
      }
    }

    res.json({ message: 'Запись удалена', deleted: result.rows[0] });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

// ===== 3. Хранимые функции =====

// active_bookings
app.post('/api/functions/active_bookings', async (req, res) => {
  const { p_start, p_end } = req.body;
  try {
    const result = await pool.query(
      'SELECT * FROM public.active_bookings($1, $2)',
      [p_start, p_end]
    );
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// departing_rooms
app.post('/api/functions/departing_rooms', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM public.departing_rooms()');
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// find_booking
app.post('/api/functions/find_booking', async (req, res) => {
  const { p_guest_name, p_org_name } = req.body;
  try {
    const result = await pool.query(
      'SELECT * FROM public.find_booking($1, $2)',
      [p_guest_name || null, p_org_name || null]
    );
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// free_rooms
app.post('/api/functions/free_rooms', async (req, res) => {
  const { p_date, p_category_id, p_capacity } = req.body;
  try {
    const result = await pool.query(
      'SELECT * FROM public.free_rooms($1, $2, $3)',
      [p_date, p_category_id || null, p_capacity || null]
    );
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// generate_invoice
app.post('/api/functions/generate_invoice', async (req, res) => {
  const { p_stay_id } = req.body;
  try {
    // Получаем данные Stay до вызова функции (для планирования удаления)
    const stayInfo = await pool.query(
      `SELECT room_id FROM public.stay WHERE stay_id = $1`,
      [p_stay_id]
    );
    if (stayInfo.rows.length === 0) {
      return res.status(404).json({ error: 'Проживание не найдено' });
    }
    const roomId = stayInfo.rows[0].room_id;

    // Вызываем функцию: создаёт счёт → архивирует → ставит "уборка"
    // (Stay НЕ удаляется — удаление произойдёт через 5 минут)
    const result = await pool.query(
      'SELECT public.generate_invoice($1) AS invoice_id',
      [p_stay_id]
    );
    const invoiceId = result.rows[0].invoice_id;

    // Планируем удаление Stay через 5 минут.
    // Invoice имеет ON DELETE CASCADE на stay_id, поэтому Invoice тоже удалится.
    // Комната уже помечена как "уборка" внутри generate_invoice.
    console.log(`⏳ Счёт #${invoiceId} создан. Stay #${p_stay_id} будет удалён через 5 минут...`);
    setTimeout(async () => {
      try {
        // Проверяем, существует ли ещё запись Stay
        const check = await pool.query(
          `SELECT 1 FROM public.stay WHERE stay_id = $1`,
          [parseInt(p_stay_id)]
        );
        if (check.rows.length === 0) {
          console.log(`⏭️ Stay #${p_stay_id} уже удалён`);
          return;
        }
        // Удаляем Stay — Invoice удалится каскадно (ON DELETE CASCADE)
        await pool.query(
          `DELETE FROM public.stay WHERE stay_id = $1`,
          [parseInt(p_stay_id)]
        );
        console.log(`🗑️ Stay #${p_stay_id} и связанный счёт #${invoiceId} удалены через 5 мин`);
      } catch (err) {
        console.error(`❌ Ошибка при отложенном удалении Stay #${p_stay_id}:`, err.message);
      }
    }, 5 * 60 * 1000);

    // Планируем смену статуса "уборка" → "свободен" через 5 минут
    // (параллельно с удалением Stay)
    scheduleRoomCleanup(roomId);

    res.json({ invoice_id: invoiceId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// occupancy
app.post('/api/functions/occupancy', async (req, res) => {
  const { p_date } = req.body;
  try {
    const result = await pool.query(
      'SELECT public.occupancy($1) AS occupancy',
      [p_date]
    );
    res.json({ occupancy: parseFloat(result.rows[0].occupancy) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// revenue
app.post('/api/functions/revenue', async (req, res) => {
  const { p_start, p_end } = req.body;
  try {
    const result = await pool.query(
      'SELECT public.revenue($1, $2) AS revenue',
      [p_start, p_end]
    );
    res.json({ revenue: parseFloat(result.rows[0].revenue) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// room_history
app.post('/api/functions/room_history', async (req, res) => {
  const { p_room_id } = req.body;
  try {
    const result = await pool.query(
      'SELECT * FROM public.room_history($1)',
      [p_room_id]
    );
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// room_info
app.post('/api/functions/room_info', async (req, res) => {
  const { p_room_id } = req.body;
  try {
    const result = await pool.query(
      'SELECT * FROM public.room_info($1)',
      [p_room_id]
    );
    // Преобразуем в массив объектов, как ожидает фронтенд
    const rows = result.rows.map(row => ({ attribute: row.attribute, value: row.value }));
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ===== Запуск сервера =====
const PORT = 3000;
app.listen(PORT, () => {
  console.log(`🚀 Бэкенд запущен на http://localhost:${PORT}`);
});