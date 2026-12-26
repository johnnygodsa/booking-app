export type Status = 'confirmed' | 'completed' | 'cancelled' | 'no_show';

export interface Service {
  id: number;
  name: string;
  durationMin: number;
  priceCents: number;
  active: boolean;
}

export interface Staff {
  id: number;
  name: string;
}

export interface Hours {
  weekday: number;
  openMin: number;
  closeMin: number;
}

export interface Shop {
  name: string;
  timezone: string;
  today: string;
  services: Service[];
  staff: Staff[];
  days: { date: string; open: boolean }[];
}

export interface SlotView {
  start: string;
  minutes: number;
}

export interface BookingView {
  id: number;
  serviceId: number;
  serviceName: string;
  staffId: number;
  staffName: string;
  start: string;
  date: string;
  startMin: number;
  endMin: number;
  status: Status;
  name: string;
  email: string;
  phone: string;
  notes: string;
}

export interface BlockView {
  id: number;
  staffId: number | null;
  date: string;
  startMin: number;
  endMin: number;
  reason: string;
}

export interface CalendarData {
  dates: string[];
  hours: Hours[];
  staff: Staff[];
  bookings: BookingView[];
  blocks: BlockView[];
}

export interface Mail {
  id: number;
  to: string;
  subject: string;
  body: string;
  createdAt: string;
}
