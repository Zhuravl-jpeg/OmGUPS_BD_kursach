import type { ActiveBookingRow, DepartingRoomRow, FindBookingRow, FreeRoomRow, Role, RoomHistoryRow, RoomInfoRow } from './types.ts';

const API_BASE = '/api'; // замените на реальный URL

// Имитация хранения выбранной роли (в реальном приложении – через контекст или localStorage)
let currentRole: Role | null = null;

export async function login(role: Role): Promise<void> {
  // В реальном проекте здесь был бы POST /api/login с телом { role }
  currentRole = role;
  // localStorage.setItem('role', role);
}

export function getCurrentRole(): Role | null {
  return currentRole;
  // return localStorage.getItem('role') as Role | null;
}

// Универсальная функция запроса к API
async function request<T>(endpoint: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options?.headers || {}),
    },
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

// --- Таблицы (READ) ---
export async function getTableData(table: string): Promise<any[]> {
  return request(`/tables/${table}`);
}

// --- CRUD операции ---

// CREATE (INSERT)
export async function createRecord(table: string, data: Record<string, any>): Promise<any> {
  return request(`/tables/${table}`, {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

// UPDATE
export async function updateRecord(table: string, id: number, data: Record<string, any>): Promise<any> {
  return request(`/tables/${table}/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
}

// DELETE
export async function deleteRecord(table: string, id: number): Promise<any> {
  return request(`/tables/${table}/${id}`, {
    method: 'DELETE',
  });
}

// --- Функции ---
export async function activeBookings(start: string, end: string) {
  return request<ActiveBookingRow[]>('/functions/active_bookings', {
    method: 'POST',
    body: JSON.stringify({ p_start: start, p_end: end }),
  });
}

export async function departingRooms() {
  return request<DepartingRoomRow[]>('/functions/departing_rooms', { method: 'POST' });
}

export async function findBooking(guestName?: string, orgName?: string) {
  return request<FindBookingRow[]>('/functions/find_booking', {
    method: 'POST',
    body: JSON.stringify({ p_guest_name: guestName, p_org_name: orgName }),
  });
}

export async function freeRooms(date: string, categoryId?: number, capacity?: number) {
  return request<FreeRoomRow[]>('/functions/free_rooms', {
    method: 'POST',
    body: JSON.stringify({ p_date: date, p_category_id: categoryId, p_capacity: capacity }),
  });
}

export async function generateInvoice(stayId: number) {
  return request<{ invoice_id: number }>('/functions/generate_invoice', {
    method: 'POST',
    body: JSON.stringify({ p_stay_id: stayId }),
  });
}

export async function occupancy(date: string) {
  return request<{ occupancy: number }>('/functions/occupancy', {
    method: 'POST',
    body: JSON.stringify({ p_date: date }),
  });
}

export async function revenue(start: string, end: string) {
  return request<{ revenue: number }>('/functions/revenue', {
    method: 'POST',
    body: JSON.stringify({ p_start: start, p_end: end }),
  });
}

export async function roomHistory(roomId: number) {
  return request<RoomHistoryRow[]>('/functions/room_history', {
    method: 'POST',
    body: JSON.stringify({ p_room_id: roomId }),
  });
}

export async function roomInfo(roomId: number) {
  return request<RoomInfoRow[]>('/functions/room_info', {
    method: 'POST',
    body: JSON.stringify({ p_room_id: roomId }),
  });
}