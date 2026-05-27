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
    const result = await pool.query(`SELECT * FROM public.${table}`);
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

// ===== 2. Хранимые функции =====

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
    const result = await pool.query(
      'SELECT public.generate_invoice($1) AS invoice_id',
      [p_stay_id]
    );
    res.json({ invoice_id: result.rows[0].invoice_id });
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