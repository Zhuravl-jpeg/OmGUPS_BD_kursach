import React, { useState, useEffect, useCallback } from 'react';

// Форматирование даты/времени для отображения
function formatValue(val: any): string {
  if (val === null || val === undefined) return '';
  const str = String(val);

  // Проверяем, похоже ли значение на дату (YYYY-MM-DD) или timestamp (YYYY-MM-DDTHH:mm:ss)
  const dateRegex = /^(\d{4})-(\d{2})-(\d{2})(T(\d{2}):(\d{2}):(\d{2}))?/;
  const match = str.match(dateRegex);
  if (match) {
    const [, year, month, day, hasTime, hour, minute, second] = match;
    // UTC+6 (Asia/Omsk)
    let d = new Date(str);
    if (isNaN(d.getTime())) return str;
    // Если это просто дата без времени, не сдвигаем
    if (!hasTime) {
      return `${day}-${month}-${year.slice(2)}`;
    }
    // Для timestamp: конвертируем в UTC+6
    const utc6 = new Date(d.getTime() + 6 * 60 * 60 * 1000);
    const y = utc6.getUTCFullYear();
    const mo = String(utc6.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(utc6.getUTCDate()).padStart(2, '0');
    const h = String(utc6.getUTCHours()).padStart(2, '0');
    const mi = String(utc6.getUTCMinutes()).padStart(2, '0');
    const s = String(utc6.getUTCSeconds()).padStart(2, '0');
    return `${dd}-${mo}-${String(y).slice(2)} ${h}:${mi}:${s}`;
  }

  return str;
}
import type { Role, Guest, Category, Room, Booking, Stay, Invoice, Organization, RenderedService, Service } from './types.ts';
import * as api from './api';
import './App.css';

// ===== ВСПОМОГАТЕЛЬНЫЕ КОМПОНЕНТЫ =====

// Компонент для отображения таблицы с данными
function DataTable({ columns, data, onEdit, onDelete, canEdit, canDelete }: {
  columns: string[];
  data: any[];
  onEdit?: (row: any) => void;
  onDelete?: (row: any) => void;
  canEdit?: boolean;
  canDelete?: boolean;
}) {
  const [sortAsc, setSortAsc] = useState(true);

  if (!data.length) return <p>Нет данных</p>;

  // Сортируем по первому столбцу (ID)
  const sortedData = [...data].sort((a, b) => {
    const aVal = a[columns[0]];
    const bVal = b[columns[0]];
    if (typeof aVal === 'number' && typeof bVal === 'number') {
      return sortAsc ? aVal - bVal : bVal - aVal;
    }
    // Для строковых ID
    const aStr = String(aVal ?? '');
    const bStr = String(bVal ?? '');
    return sortAsc ? aStr.localeCompare(bStr) : bStr.localeCompare(aStr);
  });

  const toggleSort = () => setSortAsc(prev => !prev);

  return (
    <div className="table-wrapper">
      <table className="data-table">
        <thead>
          <tr>
            {columns.map((col, idx) => (
              <th key={col} onClick={idx === 0 ? toggleSort : undefined} className={idx === 0 ? 'sortable' : ''}>
                {col} {idx === 0 && (sortAsc ? ' ▲' : ' ▼')}
              </th>
            ))}
            {(canEdit || canDelete) && <th>Действия</th>}
          </tr>
        </thead>
        <tbody>
          {sortedData.map((row, idx) => (
            <tr key={row[columns[0]] ?? idx}>
              {columns.map(col => <td key={col}>{formatValue(row[col])}</td>)}
              {(canEdit || canDelete) && (
                <td className="actions-cell">
                  {canEdit && <button className="btn-edit" onClick={() => onEdit?.(row)}>✏️</button>}
                  {canDelete && <button className="btn-delete" onClick={() => onDelete?.(row)}>🗑️</button>}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Компонент динамической формы для CRUD
function CrudForm({ table, initialData, onSubmit, onCancel }: {
  table: string;
  initialData?: Record<string, any>;
  onSubmit: (data: Record<string, any>) => void;
  onCancel: () => void;
}) {
  // Состояние для данных выбранной брони (для таблицы stay)
  const [selectedBooking, setSelectedBooking] = useState<any>(null);
  // Определяем поля формы для каждой таблицы
  const fieldConfigs: Record<string, { name: string; label: string; type: string; required?: boolean; options?: string[]; refTable?: string; refLabel?: string }[]> = {
    category: [
      { name: 'name', label: 'Название', type: 'text', required: true },
      { name: 'capacity', label: 'Вместимость', type: 'number', required: true },
      { name: 'base_price_per_night', label: 'Цена за ночь', type: 'number', required: true },
      { name: 'description', label: 'Описание', type: 'text' },
    ],
    guest: [
      { name: 'full_name', label: 'ФИО', type: 'text', required: true },
      { name: 'passport_series', label: 'Серия паспорта', type: 'text', required: true },
      { name: 'passport_number', label: 'Номер паспорта', type: 'text', required: true },
      { name: 'phone', label: 'Телефон', type: 'text' },
      { name: 'email', label: 'Email', type: 'email' },
      { name: 'citizenship', label: 'Гражданство', type: 'text' },
    ],
    room: [
      { name: 'category_id', label: 'Категория', type: 'select', required: true, refTable: 'category', refLabel: 'name' },
      { name: 'room_number', label: 'Номер комнаты', type: 'text', required: true },
      { name: 'capacity', label: 'Вместимость', type: 'number', required: true },
      { name: 'status', label: 'Статус', type: 'select', required: true, options: ['свободен', 'занят', 'уборка', 'не готов'] },
      { name: 'floor', label: 'Этаж', type: 'number' },
    ],
    booking: [
      { name: 'check_in_date', label: 'Дата заезда', type: 'date', required: true },
      { name: 'check_out_date', label: 'Дата выезда', type: 'date', required: true },
      { name: 'guest_id', label: 'Гость', type: 'select', required: true, refTable: 'guest', refLabel: 'full_name' },
      { name: 'org_id', label: 'Организация', type: 'select', refTable: 'organization', refLabel: 'name' },
      { name: 'status', label: 'Статус', type: 'select', required: true, options: ['активна', 'подтверждена', 'отменена'] },
      { name: 'room_id', label: 'Номер', type: 'select', required: true, refTable: 'room', refLabel: 'room_number' },
    ],
    stay: [
      { name: 'guest_id', label: 'Гость', type: 'select', required: true, refTable: 'guest', refLabel: 'full_name' },
      { name: 'room_id', label: 'Номер', type: 'select', required: true, refTable: 'room', refLabel: 'room_number' },
      { name: 'check_in_date', label: 'Дата заезда', type: 'date', required: true },
      { name: 'check_out_date', label: 'Дата выезда', type: 'date', required: true },
      { name: 'booking_id', label: 'Бронь', type: 'select', refTable: 'booking', refLabel: 'booking_id' },
    ],
    invoice: [
      { name: 'stay_id', label: 'Проживание', type: 'select', required: true, refTable: 'stay', refLabel: 'stay_id' },
      { name: 'invoice_number', label: 'Номер счёта', type: 'text', required: true },
      { name: 'total_amount', label: 'Сумма', type: 'number' },
      { name: 'payment_status', label: 'Статус оплаты', type: 'select', required: true, options: ['не оплачен', 'оплачен'] },
    ],
    organization: [
      { name: 'name', label: 'Название', type: 'text', required: true },
      { name: 'inn', label: 'ИНН', type: 'text' },
      { name: 'contact_phone', label: 'Телефон', type: 'text' },
      { name: 'email', label: 'Email', type: 'email' },
    ],
    rendered_service: [
      { name: 'stay_id', label: 'Проживание', type: 'select', required: true, refTable: 'stay', refLabel: 'stay_id' },
      { name: 'service_id', label: 'Услуга', type: 'select', required: true, refTable: 'service', refLabel: 'name' },
      { name: 'render_date', label: 'Дата', type: 'date', required: true },
      { name: 'quantity', label: 'Количество', type: 'number', required: true },
    ],
    service: [
      { name: 'name', label: 'Название', type: 'text', required: true },
      { name: 'unit_price', label: 'Цена', type: 'number', required: true },
      { name: 'unit', label: 'Ед. изм.', type: 'select', required: true, options: ['шт', 'сут', 'порция'] },
      { name: 'description', label: 'Описание', type: 'text' },
    ],
  };

  const fields = fieldConfigs[table] || [];

  // Загружаем справочные данные для полей-ссылок (refTable)
  const [refData, setRefData] = useState<Record<string, any[]>>({});
  useEffect(() => {
    const refTables = [...new Set(fields.filter(f => f.refTable).map(f => f.refTable!))];
    for (const refTable of refTables) {
      api.getTableData(refTable).then(data => {
        setRefData(prev => ({ ...prev, [refTable]: data }));
      }).catch(err => console.error(`Ошибка загрузки ${refTable}:`, err));
    }
    // Сбрасываем выбранную бронь при смене таблицы
    setSelectedBooking(null);
  }, [table]);

  const [formData, setFormData] = useState<Record<string, any>>(() => {
    if (initialData) {
      const data: Record<string, any> = {};
      for (const f of fields) {
        data[f.name] = initialData[f.name] ?? '';
      }
      return data;
    }
    const data: Record<string, any> = {};
    for (const f of fields) {
      data[f.name] = '';
    }
    return data;
  });

  // При выборе брони в форме Stay — автозаполняем и блокируем поля
  const handleBookingSelect = (bookingId: string) => {
    if (!bookingId || !refData['booking']) {
      setSelectedBooking(null);
      // Восстанавливаем поля для ручного ввода
      setFormData(prev => ({
        ...prev,
        booking_id: bookingId,
        guest_id: prev.guest_id || '',
        room_id: prev.room_id || '',
        check_in_date: prev.check_in_date || '',
        check_out_date: prev.check_out_date || '',
      }));
      return;
    }
    const booking = refData['booking'].find((b: any) => String(b.booking_id) === bookingId);
    if (booking) {
      setSelectedBooking(booking);
      setFormData(prev => ({
        ...prev,
        booking_id: bookingId,
        guest_id: booking.guest_id ?? '',
        room_id: booking.room_id ?? '',
        check_in_date: booking.check_in_date ? booking.check_in_date.slice(0, 10) : '',
        check_out_date: booking.check_out_date ? booking.check_out_date.slice(0, 10) : '',
      }));
    }
  };

  // Названия услуг, для которых quantity всегда = 1
  const MEAL_SERVICE_NAMES = ['Завтрак', 'Обед'];

  // При выборе услуги в rendered_service — автозаполняем quantity для "Завтрак"/"Обед"
  const handleServiceSelect = (serviceId: string) => {
    setFormData((prev: Record<string, any>) => {
      const newData: Record<string, any> = { ...prev, service_id: serviceId };
      if (serviceId && refData['service']) {
        const service = refData['service'].find((s: any) => String(s.service_id) === serviceId);
        if (service && MEAL_SERVICE_NAMES.includes(service.name)) {
          newData.quantity = '1';
        }
      }
      return newData;
    });
  };

  const handleChange = (name: string, value: string) => {
    // Если выбрана бронь, поля guest_id, room_id, check_in_date, check_out_date блокируются
    if (selectedBooking && ['guest_id', 'room_id', 'check_in_date', 'check_out_date'].includes(name)) {
      return; // игнорируем изменения
    }
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    // Преобразуем пустые строки в null для nullable полей
    const cleaned: Record<string, any> = {};
    for (const f of fields) {
      const val = formData[f.name];
      if (val === '' || val === undefined || val === null) {
        if (f.required) {
          cleaned[f.name] = val;
        } else {
          cleaned[f.name] = null;
        }
      } else if (f.type === 'number' || f.refTable) {
        cleaned[f.name] = Number(val);
      } else {
        cleaned[f.name] = val;
      }
    }
    onSubmit(cleaned);
  };

  // Получаем отображаемое значение для элемента справочника
  const getRefOptionLabel = (refTable: string, refLabel: string | undefined, item: any): string => {
    if (refLabel === 'booking_id' || refLabel === 'stay_id' || refLabel === 'room_number') {
      // Для таблиц без явного названия показываем ID + доп.инфо
      if (refTable === 'booking') return `#${item.booking_id} (${item.status || ''})`;
      if (refTable === 'stay') return `#${item.stay_id} (гость #${item.guest_id})`;
      if (refTable === 'room') return `#${item.room_id} — ${item.room_number}`;
    }
    return item[refLabel || 'name'] || `#${item[Object.keys(item)[0]]}`;
  };

  // Определяем, выбрана ли "Завтрак" или "Обед" (для блокировки quantity)
  const isMealServiceSelected = (() => {
    if (table !== 'rendered_service' || !formData.service_id || !refData['service']) return false;
    const service = refData['service'].find((s: any) => String(s.service_id) === formData.service_id);
    return service && MEAL_SERVICE_NAMES.includes(service.name);
  })();

  return (
    <form className="crud-form" onSubmit={handleSubmit}>
      <h3>{initialData ? 'Редактировать запись' : 'Добавить запись'}</h3>
      {fields.map(f => (
        <div className="form-field" key={f.name}>
          <label>{f.label}{f.required ? ' *' : ''}</label>
          {f.type === 'select' && !f.refTable ? (
            <select
              value={formData[f.name] || ''}
              onChange={e => handleChange(f.name, e.target.value)}
              required={f.required}
            >
              <option value="">-- Выберите --</option>
              {f.options?.map(opt => <option key={opt} value={opt}>{opt}</option>)}
            </select>
          ) : f.refTable ? (
            <select
              value={formData[f.name] || ''}
              onChange={e => {
                // Если это поле booking_id в таблице stay — вызываем специальный обработчик
                if (table === 'stay' && f.name === 'booking_id') {
                  handleBookingSelect(e.target.value);
                } else if (table === 'rendered_service' && f.name === 'service_id') {
                  handleServiceSelect(e.target.value);
                } else {
                  handleChange(f.name, e.target.value);
                }
              }}
              required={f.required}
              disabled={selectedBooking && ['guest_id', 'room_id', 'check_in_date', 'check_out_date'].includes(f.name)}
            >
              <option value="">-- Выберите {f.label.toLowerCase()} --</option>
              {(refData[f.refTable] || []).map(item => {
                const pk = Object.keys(item)[0]; // первый ключ = ID
                const id = item[pk];
                const label = getRefOptionLabel(f.refTable!, f.refLabel, item);
                return <option key={id} value={id}>{label}</option>;
              })}
            </select>
          ) : (
            <input
              type={f.type}
              value={formData[f.name] || ''}
              onChange={e => handleChange(f.name, e.target.value)}
              required={f.required}
              placeholder={f.label}
              disabled={
                (selectedBooking && ['guest_id', 'room_id', 'check_in_date', 'check_out_date'].includes(f.name)) ||
                (table === 'rendered_service' && f.name === 'quantity' && isMealServiceSelected)
              }
            />
          )}
        </div>
      ))}
      {selectedBooking && (
        <div className="form-info">
          ⚡ Поля заблокированы: данные взяты из брони #{selectedBooking.booking_id}
          {selectedBooking.status === 'отменена' && (
            <span style={{ color: 'red' }}> (бронь отменена!)</span>
          )}
        </div>
      )}
      <div className="form-actions">
        <button type="submit" className="btn-save">{initialData ? 'Сохранить' : 'Создать'}</button>
        <button type="button" className="btn-cancel" onClick={onCancel}>Отмена</button>
      </div>
    </form>
  );
}

// ===== ГЛАВНЫЙ КОМПОНЕНТ =====

function App() {
  const [role, setRole] = useState<Role | null>(null);
  const [activeTab, setActiveTab] = useState<string>('tables');

  // Состояния для просмотра таблиц
  const [tableName, setTableName] = useState<string>('guest');
  const [tableData, setTableData] = useState<any[]>([]);

  // Состояния для CRUD
  const [showForm, setShowForm] = useState(false);
  const [editingRecord, setEditingRecord] = useState<any>(null);
  const [message, setMessage] = useState<{ text: string; type: 'success' | 'error' } | null>(null);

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

  // ===== CRUD операции =====

  // Права на модификацию таблиц для каждой роли (основано на ACL из дампа БД)
  const crudPermissions: Record<Role, { table: string; canInsert: boolean; canUpdate: boolean; canDelete: boolean }[]> = {
    admin_role: [
      { table: 'category', canInsert: true, canUpdate: true, canDelete: true },
      { table: 'guest', canInsert: true, canUpdate: true, canDelete: true },
      { table: 'room', canInsert: true, canUpdate: true, canDelete: true },
      { table: 'stay', canInsert: true, canUpdate: true, canDelete: true },
      { table: 'booking', canInsert: true, canUpdate: true, canDelete: true },
      { table: 'invoice', canInsert: false, canUpdate: true, canDelete: true },
      { table: 'organization', canInsert: true, canUpdate: true, canDelete: true },
      { table: 'rendered_service', canInsert: true, canUpdate: true, canDelete: true },
      { table: 'service', canInsert: true, canUpdate: true, canDelete: true },
    ],
    booking_mgr_role: [
      { table: 'room', canInsert: true, canUpdate: true, canDelete: false },
      { table: 'guest', canInsert: true, canUpdate: true, canDelete: false },
      { table: 'booking', canInsert: true, canUpdate: true, canDelete: false },
      { table: 'organization', canInsert: true, canUpdate: true, canDelete: false },
    ],
    accountant_role: [
      { table: 'invoice', canInsert: false, canUpdate: true, canDelete: false },
      { table: 'service', canInsert: false, canUpdate: true, canDelete: false },
    ],
    director_role: [],
  };

  const getTablePerms = (table: string) => {
    if (!role) return null;
    return crudPermissions[role]?.find(p => p.table === table) || null;
  };

  const canModifyTable = (table: string) => {
    const perms = getTablePerms(table);
    return perms && (perms.canInsert || perms.canUpdate || perms.canDelete);
  };

  const showMessage = (text: string, type: 'success' | 'error') => {
    setMessage({ text, type });
    setTimeout(() => setMessage(null), 3000);
  };

  const handleAdd = () => {
    setEditingRecord(null);
    setShowForm(true);
  };

  const handleEdit = (row: any) => {
    setEditingRecord(row);
    setShowForm(true);
  };

  const handleDelete = async (row: any) => {
    const pkMap: Record<string, string> = {
      category: 'category_id',
      guest: 'guest_id',
      room: 'room_id',
      stay: 'stay_id',
      booking: 'booking_id',
      invoice: 'invoice_id',
      organization: 'org_id',
      rendered_service: 'render_id',
      service: 'service_id',
    };
    const pk = pkMap[tableName];
    const id = row[pk];
    if (!confirm(`Вы уверены, что хотите удалить запись #${id}?`)) return;
    try {
      await api.deleteRecord(tableName, id);
      showMessage('Запись успешно удалена', 'success');
      loadTableData();
    } catch (err: any) {
      showMessage(`Ошибка удаления: ${err.message}`, 'error');
    }
  };

  const handleFormSubmit = async (data: Record<string, any>) => {
    try {
      if (editingRecord) {
        const pkMap: Record<string, string> = {
          category: 'category_id',
          guest: 'guest_id',
          room: 'room_id',
          stay: 'stay_id',
          booking: 'booking_id',
          invoice: 'invoice_id',
          organization: 'org_id',
          rendered_service: 'render_id',
          service: 'service_id',
        };
        const pk = pkMap[tableName];
        const id = editingRecord[pk];
        await api.updateRecord(tableName, id, data);
        showMessage('Запись успешно обновлена', 'success');
      } else {
        await api.createRecord(tableName, data);
        showMessage('Запись успешно создана', 'success');
      }
      setShowForm(false);
      setEditingRecord(null);
      loadTableData();
    } catch (err: any) {
      showMessage(`Ошибка: ${err.message}`, 'error');
    }
  };

  const handleFormCancel = () => {
    setShowForm(false);
    setEditingRecord(null);
  };

  // ===== Функции =====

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
    booking_mgr_role: ['room', 'guest', 'booking', 'organization'],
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
        <button className={activeTab === 'tables' ? 'active' : ''} onClick={() => setActiveTab('tables')}>Таблицы</button>
        <button className={activeTab === 'crud' ? 'active' : ''} onClick={() => setActiveTab('crud')}>Управление данными</button>
        <button className={activeTab === 'functions' ? 'active' : ''} onClick={() => setActiveTab('functions')}>Функции</button>
      </div>

      {message && (
        <div className={`message message-${message.type}`}>
          {message.text}
        </div>
      )}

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

      {activeTab === 'crud' && (
        <div className="tab-content">
          <div className="table-selector">
            <label>Выберите таблицу: </label>
            <select value={tableName} onChange={e => { setTableName(e.target.value); setShowForm(false); setEditingRecord(null); }}>
              {allowedTables[role].map(t => <option key={t} value={t}>{t}</option>)}
            </select>
            <button onClick={loadTableData}>Загрузить</button>
            {getTablePerms(tableName)?.canInsert && (
              <button className="btn-add" onClick={handleAdd}>+ Добавить</button>
            )}
          </div>

          {showForm && (
            <CrudForm
              table={tableName}
              initialData={editingRecord || undefined}
              onSubmit={handleFormSubmit}
              onCancel={handleFormCancel}
            />
          )}

          {tableData.length > 0 && (
            <DataTable
              columns={Object.keys(tableData[0])}
              data={tableData}
              onEdit={handleEdit}
              onDelete={handleDelete}
              canEdit={getTablePerms(tableName)?.canUpdate ?? false}
              canDelete={getTablePerms(tableName)?.canDelete ?? false}
            />
          )}
        </div>
      )}

      {activeTab === 'functions' && (
        <div className="tab-content functions-grid">
          {/* Функция active_bookings */}
          {role !== 'accountant_role' && (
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