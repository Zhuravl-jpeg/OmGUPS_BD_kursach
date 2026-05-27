// Типы данных, соответствующие структуре БД
export type Role = 'admin_role' | 'booking_mgr_role' | 'accountant_role' | 'director_role';

export interface Guest {
  guest_id: number;
  full_name: string;
  passport_series: string;
  passport_number: string;
  phone: string | null;
  email: string | null;
  citizenship: string | null;
}

export interface Category {
  category_id: number;
  name: string;
  capacity: number;
  base_price_per_night: number;
  description: string | null;
}

export interface Room {
  room_id: number;
  category_id: number;
  room_number: string;
  capacity: number;
  status: 'свободен' | 'занят' | 'уборка' | 'не готов';
  floor: number | null;
}

export interface Booking {
  booking_id: number;
  check_in_date: string;
  check_out_date: string;
  guest_id: number | null;
  org_id: number | null;
  status: 'активна' | 'подтверждена' | 'отменена';
  room_id: number;
}

export interface Stay {
  stay_id: number;
  guest_id: number;
  room_id: number;
  check_in_date: string;
  check_out_date: string | null;
  booking_id: number | null;
}

export interface Invoice {
  invoice_id: number;
  stay_id: number;
  invoice_number: string;
  issue_date: string;
  total_amount: number | null;
  payment_status: 'не оплачен' | 'оплачен';
}

export interface Organization {
  org_id: number;
  name: string;
  inn: string | null;
  contact_phone: string | null;
  email: string | null;
}

export interface RenderedService {
  render_id: number;
  stay_id: number;
  service_id: number;
  render_date: string;
  quantity: number;
}

export interface Service {
  service_id: number;
  name: string;
  unit_price: number;
  unit: 'шт' | 'сут' | 'порция';
  description: string | null;
}

// Типы результатов функций
export interface ActiveBookingRow {
  booking_id: number;
  check_in: string;
  check_out: string;
  guest_name: string | null;
  org_name: string | null;
  room_number: string;
  category_name: string;
  status: string;
}

export interface DepartingRoomRow {
  room_number: string;
  category_name: string;
  check_out_date: string;
  guest_name: string;
}

export interface FindBookingRow extends ActiveBookingRow {}

export interface FreeRoomRow {
  room_id: number;
  room_number: string;
  category_name: string;
  capacity: number;
  base_price: number;
}

export interface RoomHistoryRow {
  check_in: string;
  check_out: string | null;
  guest_name: string;
}

export interface RoomInfoRow {
  attribute: string;
  value: string;
}