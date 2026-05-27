import React, { useState, useEffect } from 'react';
import type { Role, Guest, Category, Room, Booking, Stay, Invoice, Organization, RenderedService, Service } from './types.ts';
import * as api from './api';
import './App.css';

// Компонент для отображения таблицы с данными
function DataTable({ columns, data }: { columns: string[]; data: any[] }) {
  if (!data.length) return <p>Нет данных</p>;
  return (
    <table className="data-table">
      <thead>
        <tr>{columns.map(col => <th key={col}>{col}</th>)}</tr>
      </thead>
      <tbody>
        {data.map((row, idx) => (
          <tr key={idx}>
            {columns.map(col => <td key={col}>{String(row[col])}</td>)}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// Главный компонент приложения
function App() {
  const [role, setRole] = useState<Role | null>(null);
  const [activeTab, setActiveTab] = useState<string>('tables');

  // Состояния для просмотра таблиц
  const [tableName, setTableName] = useState<string>('guest');
  const [tableData, setTableData] = useState<any[]>([]);

  // Состояния для функций
  const [funcResult, setFuncResult] = useState<any>(null);
  const [funcLoading, setFuncLoading] = useState(false);

  // Параметры для разных функций
  const [activeBookingsDates, setActiveBookingsDates] = useState({ start: '', end: '' });
  const [findBookingNames, setFindBookingNames] = useState({ guest: '', org: '' });
  const [freeRoomsParams, setFreeRoomsParams] = useState({ date: '', categoryId: '', capacity: '' });
  const [generateInvoiceStayId, setGenerateInvoiceStayId] = useState('');
  const [occupancyDate, setOccupancyDate] = useState('');
  const [revenueDates, setRevenueDates] = useState({ start: '', end: '' });
  const [roomHistoryId, setRoomHistoryId] = useState('');
  const [roomInfoId, setRoomInfoId] = useState('');

  // При смене роли перезагружаем интерфейс
  useEffect(() => {
    if (role) {
      api.login(role);
      loadTableData();
    }
  }, [role, tableName]);

  async function loadTableData() {
    if (!role) return;
    try {
      const data = await api.getTableData(tableName);
      setTableData(data);
    } catch (err) {
      console.error(err);
      setTableData([]);
    }
  }

  async function callFunction(funcName: string, params?: any) {
    setFuncLoading(true);
    setFuncResult(null);
    try {
      let result;
      switch (funcName) {
        case 'activeBookings':
          result = await api.activeBookings(activeBookingsDates.start, activeBookingsDates.end);
          break;
        case 'departingRooms':
          result = await api.departingRooms();
          break;
        case 'findBooking':
          result = await api.findBooking(findBookingNames.guest || undefined, findBookingNames.org || undefined);
          break;
        case 'freeRooms':
          result = await api.freeRooms(
            freeRoomsParams.date,
            freeRoomsParams.categoryId ? parseInt(freeRoomsParams.categoryId) : undefined,
            freeRoomsParams.capacity ? parseInt(freeRoomsParams.capacity) : undefined
          );
          break;
        case 'generateInvoice':
          result = await api.generateInvoice(parseInt(generateInvoiceStayId));
          break;
        case 'occupancy':
          result = await api.occupancy(occupancyDate);
          break;
        case 'revenue':
          result = await api.revenue(revenueDates.start, revenueDates.end);
          break;
        case 'roomHistory':
          result = await api.roomHistory(parseInt(roomHistoryId));
          break;
        case 'roomInfo':
          result = await api.roomInfo(parseInt(roomInfoId));
          break;
        default:
          return;
      }
      setFuncResult(result);
    } catch (err) {
      console.error(err);
      setFuncResult({ error: String(err) });
    } finally {
      setFuncLoading(false);
    }
  }

  // Рендер панели входа (выбор роли)
  if (!role) {
    return (
      <div className="login-container">
        <h2>Вход в систему управления гостиницей</h2>
        <div className="role-buttons">
          {(['admin_role', 'booking_mgr_role', 'accountant_role', 'director_role'] as Role[]).map(r => (
            <button key={r} onClick={() => setRole(r)}>{r}</button>
          ))}
        </div>
      </div>
    );
  }

  // Права на просмотр таблиц для каждой роли
  const allowedTables: Record<Role, string[]> = {
    admin_role: ['category', 'guest', 'room', 'stay', 'booking', 'invoice', 'organization', 'rendered_service', 'service'],
    booking_mgr_role: ['category', 'guest', 'booking', 'organization'],
    accountant_role: ['guest', 'stay', 'invoice', 'rendered_service', 'service'],
    director_role: ['category', 'guest', 'room', 'stay', 'booking', 'invoice', 'organization', 'rendered_service', 'service', 'archive_last_year', 'current_guests'],
  };

  const canViewTable = (table: string) => allowedTables[role].includes(table);

  return (
    <div className="app">
      <header>
        <h1>Гостиница – Панель управления</h1>
        <div className="role-info">Роль: {role} <button onClick={() => setRole(null)}>Сменить роль</button></div>
      </header>

      <div className="tabs">
        <button onClick={() => setActiveTab('tables')}>Таблицы</button>
        <button onClick={() => setActiveTab('functions')}>Функции</button>
      </div>

      {activeTab === 'tables' && (
        <div className="tab-content">
          <div className="table-selector">
            <label>Выберите таблицу: </label>
            <select value={tableName} onChange={e => setTableName(e.target.value)}>
              {allowedTables[role].map(t => <option key={t} value={t}>{t}</option>)}
            </select>
            <button onClick={loadTableData}>Загрузить</button>
          </div>
          {tableData.length > 0 && (
            <DataTable columns={Object.keys(tableData[0])} data={tableData} />
          )}
        </div>
      )}

      {activeTab === 'functions' && (
        <div className="tab-content functions-grid">
          {/* Функция active_bookings */}
          {role !== 'accountant_role' && ( // accountant не имеет права по дампу, но можно разрешить?
            <div className="func-card">
              <h3>active_bookings(даты)</h3>
              <input type="date" value={activeBookingsDates.start} onChange={e => setActiveBookingsDates({...activeBookingsDates, start: e.target.value})} placeholder="Начало" />
              <input type="date" value={activeBookingsDates.end} onChange={e => setActiveBookingsDates({...activeBookingsDates, end: e.target.value})} placeholder="Конец" />
              <button onClick={() => callFunction('activeBookings')}>Выполнить</button>
            </div>
          )}

          {/* departing_rooms */}
          <div className="func-card">
            <h3>departing_rooms()</h3>
            <button onClick={() => callFunction('departingRooms')}>Выполнить</button>
          </div>

          {/* find_booking */}
          {role !== 'accountant_role' && (
            <div className="func-card">
              <h3>find_booking(гость, организация)</h3>
              <input type="text" placeholder="Имя гостя" value={findBookingNames.guest} onChange={e => setFindBookingNames({...findBookingNames, guest: e.target.value})} />
              <input type="text" placeholder="Название организации" value={findBookingNames.org} onChange={e => setFindBookingNames({...findBookingNames, org: e.target.value})} />
              <button onClick={() => callFunction('findBooking')}>Искать</button>
            </div>
          )}

          {/* free_rooms */}
          {role !== 'accountant_role' && (
            <div className="func-card">
              <h3>free_rooms(дата, категория, вместимость)</h3>
              <input type="date" value={freeRoomsParams.date} onChange={e => setFreeRoomsParams({...freeRoomsParams, date: e.target.value})} placeholder="Дата" />
              <input type="number" placeholder="ID категории" value={freeRoomsParams.categoryId} onChange={e => setFreeRoomsParams({...freeRoomsParams, categoryId: e.target.value})} />
              <input type="number" placeholder="Мин. вместимость" value={freeRoomsParams.capacity} onChange={e => setFreeRoomsParams({...freeRoomsParams, capacity: e.target.value})} />
              <button onClick={() => callFunction('freeRooms')}>Найти</button>
            </div>
          )}

          {/* generate_invoice - доступ бухгалтеру и админу */}
          {(role === 'accountant_role' || role === 'admin_role') && (
            <div className="func-card">
              <h3>generate_invoice(stay_id)</h3>
              <input type="number" placeholder="ID проживания" value={generateInvoiceStayId} onChange={e => setGenerateInvoiceStayId(e.target.value)} />
              <button onClick={() => callFunction('generateInvoice')}>Сформировать счёт</button>
            </div>
          )}

          {/* occupancy - доступ директору */}
          {role === 'director_role' && (
            <div className="func-card">
              <h3>occupancy(дата)</h3>
              <input type="date" value={occupancyDate} onChange={e => setOccupancyDate(e.target.value)} />
              <button onClick={() => callFunction('occupancy')}>Рассчитать загрузку</button>
            </div>
          )}

          {/* revenue - доступ директору и бухгалтеру */}
          {(role === 'director_role' || role === 'accountant_role') && (
            <div className="func-card">
              <h3>revenue(период)</h3>
              <input type="date" value={revenueDates.start} onChange={e => setRevenueDates({...revenueDates, start: e.target.value})} placeholder="Начало" />
              <input type="date" value={revenueDates.end} onChange={e => setRevenueDates({...revenueDates, end: e.target.value})} placeholder="Конец" />
              <button onClick={() => callFunction('revenue')}>Выручка</button>
            </div>
          )}

          {/* room_history - доступ всем, кроме бухгалтера? по дампу director и admin, оставим для всех */}
          <div className="func-card">
            <h3>room_history(room_id)</h3>
            <input type="number" placeholder="ID номера" value={roomHistoryId} onChange={e => setRoomHistoryId(e.target.value)} />
            <button onClick={() => callFunction('roomHistory')}>История</button>
          </div>

          {/* room_info - доступ всем */}
          <div className="func-card">
            <h3>room_info(room_id)</h3>
            <input type="number" placeholder="ID номера" value={roomInfoId} onChange={e => setRoomInfoId(e.target.value)} />
            <button onClick={() => callFunction('roomInfo')}>Информация</button>
          </div>

          {funcLoading && <p>Загрузка...</p>}
          {funcResult && (
            <div className="func-result">
              <h4>Результат:</h4>
              <pre>{JSON.stringify(funcResult, null, 2)}</pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default App;