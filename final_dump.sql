--
-- PostgreSQL database dump
--

\restrict T2Tf5B5Focul88PMLWklSuJujX4hb2whPJ9csVYl365xp7Jaf24o3Zg3QnrTfMW

-- Dumped from database version 18.4
-- Dumped by pg_dump version 18.4

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: booking_status; Type: TYPE; Schema: public; Owner: postgres
--

CREATE TYPE public.booking_status AS ENUM (
    'активна',
    'подтверждена',
    'отменена'
);


ALTER TYPE public.booking_status OWNER TO postgres;

--
-- Name: payment_status; Type: TYPE; Schema: public; Owner: postgres
--

CREATE TYPE public.payment_status AS ENUM (
    'не оплачен',
    'оплачен'
);


ALTER TYPE public.payment_status OWNER TO postgres;

--
-- Name: room_status; Type: TYPE; Schema: public; Owner: postgres
--

CREATE TYPE public.room_status AS ENUM (
    'свободен',
    'занят',
    'уборка',
    'не готов'
);


ALTER TYPE public.room_status OWNER TO postgres;

--
-- Name: unit_type; Type: TYPE; Schema: public; Owner: postgres
--

CREATE TYPE public.unit_type AS ENUM (
    'шт',
    'сут',
    'порция'
);


ALTER TYPE public.unit_type OWNER TO postgres;

--
-- Name: active_bookings(date, date); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.active_bookings(p_start date, p_end date) RETURNS TABLE(booking_id integer, check_in date, check_out date, guest_name character varying, org_name character varying, room_number character varying, category_name character varying, status public.booking_status)
    LANGUAGE sql
    AS $$
    SELECT b.booking_id, b.check_in_date, b.check_out_date,
           g.full_name, o.name, r.room_number, c.name, b.status
    FROM Booking b
    LEFT JOIN Guest g ON b.guest_id = g.guest_id
    LEFT JOIN Organization o ON b.org_id = o.org_id
    JOIN Room r ON b.room_id = r.room_id
    JOIN Category c ON r.category_id = c.category_id
    WHERE b.status <> 'отменена'
      AND b.check_in_date <= p_end
      AND b.check_out_date >= p_start
    ORDER BY b.check_in_date;
$$;


ALTER FUNCTION public.active_bookings(p_start date, p_end date) OWNER TO postgres;

--
-- Name: departing_rooms(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.departing_rooms() RETURNS TABLE(room_number character varying, category_name character varying, check_out_date date, guest_name character varying)
    LANGUAGE sql
    AS $$
    SELECT r.room_number, c.name, s.check_out_date, g.full_name
    FROM Stay s
    JOIN Room r ON s.room_id = r.room_id
    JOIN Category c ON r.category_id = c.category_id
    JOIN Guest g ON s.guest_id = g.guest_id
    WHERE s.check_out_date IN (CURRENT_DATE, CURRENT_DATE + 1)
    ORDER BY s.check_out_date, r.room_number;
$$;


ALTER FUNCTION public.departing_rooms() OWNER TO postgres;

--
-- Name: find_booking(character varying, character varying); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.find_booking(p_guest_name character varying DEFAULT NULL::character varying, p_org_name character varying DEFAULT NULL::character varying) RETURNS TABLE(booking_id integer, check_in date, check_out date, guest_name character varying, org_name character varying, room_number character varying, category_name character varying, status public.booking_status)
    LANGUAGE sql
    AS $$
    SELECT b.booking_id, b.check_in_date, b.check_out_date,
           g.full_name, o.name, r.room_number, c.name, b.status
    FROM Booking b
    LEFT JOIN Guest g ON b.guest_id = g.guest_id
    LEFT JOIN Organization o ON b.org_id = o.org_id
    JOIN Room r ON b.room_id = r.room_id
    JOIN Category c ON r.category_id = c.category_id
    WHERE (p_guest_name IS NOT NULL AND g.full_name ILIKE '%' || p_guest_name || '%')
       OR (p_org_name IS NOT NULL AND o.name ILIKE '%' || p_org_name || '%')
    ORDER BY b.check_in_date;
$$;


ALTER FUNCTION public.find_booking(p_guest_name character varying, p_org_name character varying) OWNER TO postgres;

--
-- Name: free_rooms(date, integer, integer); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.free_rooms(p_date date, p_category_id integer DEFAULT NULL::integer, p_capacity integer DEFAULT NULL::integer) RETURNS TABLE(room_id integer, room_number character varying, category_name character varying, capacity integer, base_price numeric)
    LANGUAGE sql
    AS $$
    SELECT r.room_id, r.room_number, c.name, r.capacity, c.base_price_per_night
    FROM Room r
    JOIN Category c ON r.category_id = c.category_id
    WHERE r.status = 'свободен'
      AND (p_category_id IS NULL OR r.category_id = p_category_id)
      AND (p_capacity IS NULL OR r.capacity >= p_capacity)
      -- Исключаем номера, занятые проживающими
      AND r.room_id NOT IN (
          SELECT s.room_id FROM Stay s
          WHERE s.check_in_date <= p_date AND (s.check_out_date IS NULL OR s.check_out_date > p_date)
      )
      -- Исключаем номера, которые забронированы на эту дату
      AND r.room_id NOT IN (
          SELECT b.room_id FROM Booking b
          WHERE b.status IN ('активна','подтверждена')
            AND b.check_in_date <= p_date AND b.check_out_date > p_date
      )
    ORDER BY r.room_number;
$$;


ALTER FUNCTION public.free_rooms(p_date date, p_category_id integer, p_capacity integer) OWNER TO postgres;

--
-- Name: generate_invoice(integer); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.generate_invoice(p_stay_id integer) RETURNS integer
    LANGUAGE plpgsql
    AS $$
DECLARE
    v_nights INTEGER;
    v_price_per_night NUMERIC(10,2);
    v_services_total NUMERIC(10,2);
    v_total NUMERIC(10,2);
    v_invoice_number VARCHAR(20);
    v_invoice_id INTEGER;
BEGIN
    -- Проверяем, не выставлен ли уже счёт
    IF EXISTS (SELECT 1 FROM Invoice WHERE stay_id = p_stay_id) THEN
        RAISE EXCEPTION 'Счёт для проживания % уже существует', p_stay_id;
    END IF;

    -- Количество ночей
    SELECT COALESCE(s.check_out_date, CURRENT_DATE) - s.check_in_date
    INTO v_nights
    FROM Stay s WHERE s.stay_id = p_stay_id;

    -- Цена за ночь (через номер и категорию)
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

    INSERT INTO Invoice (stay_id, invoice_number, total_amount)
    VALUES (p_stay_id, v_invoice_number, v_total)
    RETURNING invoice_id INTO v_invoice_id;

    RETURN v_invoice_id;
END;
$$;


ALTER FUNCTION public.generate_invoice(p_stay_id integer) OWNER TO postgres;

--
-- Name: occupancy(date); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.occupancy(p_date date) RETURNS numeric
    LANGUAGE sql
    AS $$
    SELECT ROUND(
        COUNT(DISTINCT s.room_id)::NUMERIC /
        NULLIF((SELECT COUNT(*) FROM Room), 0) * 100, 2
    )
    FROM Stay s
    WHERE s.check_in_date <= p_date
      AND (s.check_out_date IS NULL OR s.check_out_date > p_date);
$$;


ALTER FUNCTION public.occupancy(p_date date) OWNER TO postgres;

--
-- Name: revenue(date, date); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.revenue(p_start date, p_end date) RETURNS numeric
    LANGUAGE sql
    AS $$
    SELECT COALESCE(SUM(total_amount), 0)
    FROM Invoice
    WHERE payment_status = 'оплачен'
      AND issue_date BETWEEN p_start AND p_end;
$$;


ALTER FUNCTION public.revenue(p_start date, p_end date) OWNER TO postgres;

--
-- Name: room_history(integer); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.room_history(p_room_id integer) RETURNS TABLE(check_in date, check_out date, guest_name character varying)
    LANGUAGE sql
    AS $$
    SELECT s.check_in_date, s.check_out_date, g.full_name
    FROM Stay s
    JOIN Guest g ON s.guest_id = g.guest_id
    WHERE s.room_id = p_room_id
    ORDER BY s.check_in_date DESC;
$$;


ALTER FUNCTION public.room_history(p_room_id integer) OWNER TO postgres;

--
-- Name: room_info(integer); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.room_info(p_room_id integer) RETURNS TABLE(attribute text, value text)
    LANGUAGE sql
    AS $$
    SELECT 'Номер комнаты'::TEXT, r.room_number::TEXT FROM Room r WHERE r.room_id = p_room_id
    UNION ALL
    SELECT 'Категория', c.name FROM Room r JOIN Category c ON r.category_id = c.category_id WHERE r.room_id = p_room_id
    UNION ALL
    SELECT 'Вместимость', r.capacity::TEXT FROM Room r WHERE r.room_id = p_room_id
    UNION ALL
    SELECT 'Статус', r.status::TEXT FROM Room r WHERE r.room_id = p_room_id
    UNION ALL
    SELECT 'Цена за сутки', c.base_price_per_night::TEXT FROM Room r JOIN Category c ON r.category_id = c.category_id WHERE r.room_id = p_room_id;
$$;


ALTER FUNCTION public.room_info(p_room_id integer) OWNER TO postgres;

SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: category; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.category (
    category_id integer NOT NULL,
    name character varying(50) NOT NULL,
    capacity smallint DEFAULT 1 NOT NULL,
    base_price_per_night numeric(10,2) NOT NULL,
    description text,
    CONSTRAINT category_base_price_per_night_check CHECK ((base_price_per_night > (0)::numeric)),
    CONSTRAINT category_capacity_check CHECK ((capacity > 0))
);


ALTER TABLE public.category OWNER TO postgres;

--
-- Name: guest; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.guest (
    guest_id integer NOT NULL,
    full_name character varying(150) NOT NULL,
    passport_series character varying(4) NOT NULL,
    passport_number character varying(6) NOT NULL,
    phone character varying(20),
    email character varying(100),
    citizenship character varying(50)
);


ALTER TABLE public.guest OWNER TO postgres;

--
-- Name: room; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.room (
    room_id integer NOT NULL,
    category_id integer NOT NULL,
    room_number character varying(10) NOT NULL,
    capacity smallint NOT NULL,
    status public.room_status DEFAULT 'свободен'::public.room_status NOT NULL,
    floor smallint
);


ALTER TABLE public.room OWNER TO postgres;

--
-- Name: stay; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.stay (
    stay_id integer NOT NULL,
    guest_id integer NOT NULL,
    room_id integer NOT NULL,
    check_in_date date NOT NULL,
    check_out_date date,
    booking_id integer,
    CONSTRAINT chk_stay_dates CHECK (((check_out_date IS NULL) OR (check_out_date > check_in_date)))
);


ALTER TABLE public.stay OWNER TO postgres;

--
-- Name: archive_last_year; Type: VIEW; Schema: public; Owner: postgres
--

CREATE VIEW public.archive_last_year AS
 SELECT g.full_name,
    g.passport_series,
    g.passport_number,
    r.room_number,
    c.name AS category,
    s.check_in_date,
    s.check_out_date
   FROM (((public.stay s
     JOIN public.guest g ON ((s.guest_id = g.guest_id)))
     JOIN public.room r ON ((s.room_id = r.room_id)))
     JOIN public.category c ON ((r.category_id = c.category_id)))
  WHERE ((s.check_out_date >= (CURRENT_DATE - '1 year'::interval)) AND (s.check_out_date <= CURRENT_DATE))
  ORDER BY s.check_out_date DESC;


ALTER VIEW public.archive_last_year OWNER TO postgres;

--
-- Name: booking; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.booking (
    booking_id integer NOT NULL,
    check_in_date date NOT NULL,
    check_out_date date NOT NULL,
    guest_id integer,
    org_id integer,
    status public.booking_status DEFAULT 'активна'::public.booking_status NOT NULL,
    room_id integer NOT NULL,
    CONSTRAINT chk_dates CHECK ((check_out_date > check_in_date))
);


ALTER TABLE public.booking OWNER TO postgres;

--
-- Name: booking_booking_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

CREATE SEQUENCE public.booking_booking_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.booking_booking_id_seq OWNER TO postgres;

--
-- Name: booking_booking_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: postgres
--

ALTER SEQUENCE public.booking_booking_id_seq OWNED BY public.booking.booking_id;


--
-- Name: category_category_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

CREATE SEQUENCE public.category_category_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.category_category_id_seq OWNER TO postgres;

--
-- Name: category_category_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: postgres
--

ALTER SEQUENCE public.category_category_id_seq OWNED BY public.category.category_id;


--
-- Name: current_guests; Type: VIEW; Schema: public; Owner: postgres
--

CREATE VIEW public.current_guests AS
 SELECT g.full_name,
    r.room_number,
    c.name AS category,
    s.check_in_date
   FROM (((public.stay s
     JOIN public.guest g ON ((s.guest_id = g.guest_id)))
     JOIN public.room r ON ((s.room_id = r.room_id)))
     JOIN public.category c ON ((r.category_id = c.category_id)))
  WHERE ((s.check_out_date IS NULL) OR (s.check_out_date > CURRENT_DATE));


ALTER VIEW public.current_guests OWNER TO postgres;

--
-- Name: guest_guest_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

CREATE SEQUENCE public.guest_guest_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.guest_guest_id_seq OWNER TO postgres;

--
-- Name: guest_guest_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: postgres
--

ALTER SEQUENCE public.guest_guest_id_seq OWNED BY public.guest.guest_id;


--
-- Name: invoice; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.invoice (
    invoice_id integer NOT NULL,
    stay_id integer NOT NULL,
    invoice_number character varying(20) NOT NULL,
    issue_date date DEFAULT CURRENT_DATE NOT NULL,
    total_amount numeric(10,2),
    payment_status public.payment_status DEFAULT 'не оплачен'::public.payment_status NOT NULL
);


ALTER TABLE public.invoice OWNER TO postgres;

--
-- Name: invoice_invoice_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

CREATE SEQUENCE public.invoice_invoice_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.invoice_invoice_id_seq OWNER TO postgres;

--
-- Name: invoice_invoice_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: postgres
--

ALTER SEQUENCE public.invoice_invoice_id_seq OWNED BY public.invoice.invoice_id;


--
-- Name: organization; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.organization (
    org_id integer NOT NULL,
    name character varying(200) NOT NULL,
    inn character varying(12),
    contact_phone character varying(20),
    email character varying(100)
);


ALTER TABLE public.organization OWNER TO postgres;

--
-- Name: organization_org_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

CREATE SEQUENCE public.organization_org_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.organization_org_id_seq OWNER TO postgres;

--
-- Name: organization_org_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: postgres
--

ALTER SEQUENCE public.organization_org_id_seq OWNED BY public.organization.org_id;


--
-- Name: rendered_service; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.rendered_service (
    render_id integer NOT NULL,
    stay_id integer NOT NULL,
    service_id integer NOT NULL,
    render_date date DEFAULT CURRENT_DATE NOT NULL,
    quantity smallint DEFAULT 1 NOT NULL,
    CONSTRAINT rendered_service_quantity_check CHECK ((quantity > 0))
);


ALTER TABLE public.rendered_service OWNER TO postgres;

--
-- Name: rendered_service_render_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

CREATE SEQUENCE public.rendered_service_render_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.rendered_service_render_id_seq OWNER TO postgres;

--
-- Name: rendered_service_render_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: postgres
--

ALTER SEQUENCE public.rendered_service_render_id_seq OWNED BY public.rendered_service.render_id;


--
-- Name: room_room_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

CREATE SEQUENCE public.room_room_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.room_room_id_seq OWNER TO postgres;

--
-- Name: room_room_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: postgres
--

ALTER SEQUENCE public.room_room_id_seq OWNED BY public.room.room_id;


--
-- Name: service; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.service (
    service_id integer NOT NULL,
    name character varying(100) NOT NULL,
    unit_price numeric(10,2) NOT NULL,
    unit public.unit_type DEFAULT 'шт'::public.unit_type NOT NULL,
    description text,
    CONSTRAINT service_unit_price_check CHECK ((unit_price > (0)::numeric))
);


ALTER TABLE public.service OWNER TO postgres;

--
-- Name: service_service_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

CREATE SEQUENCE public.service_service_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.service_service_id_seq OWNER TO postgres;

--
-- Name: service_service_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: postgres
--

ALTER SEQUENCE public.service_service_id_seq OWNED BY public.service.service_id;


--
-- Name: stay_stay_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

CREATE SEQUENCE public.stay_stay_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.stay_stay_id_seq OWNER TO postgres;

--
-- Name: stay_stay_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: postgres
--

ALTER SEQUENCE public.stay_stay_id_seq OWNED BY public.stay.stay_id;


--
-- Name: booking booking_id; Type: DEFAULT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.booking ALTER COLUMN booking_id SET DEFAULT nextval('public.booking_booking_id_seq'::regclass);


--
-- Name: category category_id; Type: DEFAULT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.category ALTER COLUMN category_id SET DEFAULT nextval('public.category_category_id_seq'::regclass);


--
-- Name: guest guest_id; Type: DEFAULT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.guest ALTER COLUMN guest_id SET DEFAULT nextval('public.guest_guest_id_seq'::regclass);


--
-- Name: invoice invoice_id; Type: DEFAULT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.invoice ALTER COLUMN invoice_id SET DEFAULT nextval('public.invoice_invoice_id_seq'::regclass);


--
-- Name: organization org_id; Type: DEFAULT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.organization ALTER COLUMN org_id SET DEFAULT nextval('public.organization_org_id_seq'::regclass);


--
-- Name: rendered_service render_id; Type: DEFAULT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.rendered_service ALTER COLUMN render_id SET DEFAULT nextval('public.rendered_service_render_id_seq'::regclass);


--
-- Name: room room_id; Type: DEFAULT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.room ALTER COLUMN room_id SET DEFAULT nextval('public.room_room_id_seq'::regclass);


--
-- Name: service service_id; Type: DEFAULT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.service ALTER COLUMN service_id SET DEFAULT nextval('public.service_service_id_seq'::regclass);


--
-- Name: stay stay_id; Type: DEFAULT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.stay ALTER COLUMN stay_id SET DEFAULT nextval('public.stay_stay_id_seq'::regclass);


--
-- Data for Name: booking; Type: TABLE DATA; Schema: public; Owner: postgres
--

COPY public.booking (booking_id, check_in_date, check_out_date, guest_id, org_id, status, room_id) FROM stdin;
1	2026-05-25	2026-05-28	1	\N	подтверждена	1
2	2026-05-24	2026-05-26	2	1	подтверждена	5
3	2026-05-26	2026-05-30	\N	2	активна	8
4	2026-05-20	2026-05-22	3	\N	отменена	2
5	2026-05-27	2026-05-29	4	\N	активна	9
\.


--
-- Data for Name: category; Type: TABLE DATA; Schema: public; Owner: postgres
--

COPY public.category (category_id, name, capacity, base_price_per_night, description) FROM stdin;
1	Эконом	1	1500.00	Одноместный номер эконом-класса
2	Стандарт	2	2500.00	Двухместный номер стандартной планировки
3	Люкс	2	5000.00	Двухместный номер повышенной комфортности
4	Апартаменты	4	9000.00	Четырёхместные апартаменты с кухней
\.


--
-- Data for Name: guest; Type: TABLE DATA; Schema: public; Owner: postgres
--

COPY public.guest (guest_id, full_name, passport_series, passport_number, phone, email, citizenship) FROM stdin;
1	Иванов Иван Иванович	1234	567890	+79001002030	ivanov@example.com	РФ
2	Петрова Анна Сергеевна	2345	678901	+79002003040	petrova@example.com	РФ
3	Сидоров Павел Николаевич	3456	789012	+79003004050	sidorov@example.com	РФ
4	Смирнова Ольга Викторовна	4567	890123	+79004005060	smirnova@example.com	РФ
5	Козлов Дмитрий Андреевич	5678	901234	+79005006070	kozlov@example.com	РФ
6	Морозова Екатерина Игоревна	6789	012345	+79006007080	morozova@example.com	РФ
7	Новиков Александр Романович	7890	123456	+79007008090	novikov@example.com	РФ
8	Фёдорова Мария Павловна	8901	234567	+79008009010	fedorova@example.com	РФ
\.


--
-- Data for Name: invoice; Type: TABLE DATA; Schema: public; Owner: postgres
--

COPY public.invoice (invoice_id, stay_id, invoice_number, issue_date, total_amount, payment_status) FROM stdin;
6	7	INV-20260523-7	2026-05-23	24600.00	не оплачен
4	5	INV-20260523-5	2026-05-23	11500.00	оплачен
5	6	INV-20260523-6	2026-05-23	6700.00	оплачен
7	3	INV-20260526-3	2026-05-26	30000.00	не оплачен
8	2	INV-20260526-2	2026-05-26	5000.00	не оплачен
9	1	INV-20260526-1	2026-05-26	6000.00	не оплачен
10	4	INV-20260527-4	2026-05-27	36000.00	не оплачен
\.


--
-- Data for Name: organization; Type: TABLE DATA; Schema: public; Owner: postgres
--

COPY public.organization (org_id, name, inn, contact_phone, email) FROM stdin;
1	ООО "Технопром"	7701123456	+7495102030	info@tehnoprom.ru
2	АО "БизнесЛогистика"	7702234567	+7495203040	office@bizlog.ru
3	ИП "Ромашка"	\N	+79099009090	romashka@example.com
\.


--
-- Data for Name: rendered_service; Type: TABLE DATA; Schema: public; Owner: postgres
--

COPY public.rendered_service (render_id, stay_id, service_id, render_date, quantity) FROM stdin;
1	5	1	2026-05-11	5
2	5	4	2026-05-15	1
3	6	2	2026-05-19	2
4	6	5	2026-05-20	1
5	7	1	2026-04-02	3
6	7	3	2026-04-05	2
\.


--
-- Data for Name: room; Type: TABLE DATA; Schema: public; Owner: postgres
--

COPY public.room (room_id, category_id, room_number, capacity, status, floor) FROM stdin;
1	1	101	1	свободен	1
2	1	102	1	занят	1
3	1	103	1	уборка	1
4	2	201	2	занят	2
5	2	202	2	свободен	2
6	2	203	2	свободен	2
7	3	301	2	занят	3
8	3	302	2	свободен	3
9	3	303	2	не готов	3
10	4	401	4	занят	4
11	4	402	4	свободен	4
12	4	403	4	уборка	4
\.


--
-- Data for Name: service; Type: TABLE DATA; Schema: public; Owner: postgres
--

COPY public.service (service_id, name, unit_price, unit, description) FROM stdin;
1	Завтрак	500.00	порция	Континентальный завтрак
2	Обед	800.00	порция	Бизнес-ланч
3	Прачечная	300.00	шт	Стирка и глажка
4	Трансфер	1500.00	шт	Трансфер до аэропорта
5	Мини-бар	100.00	шт	Напиток из мини-бара
\.


--
-- Data for Name: stay; Type: TABLE DATA; Schema: public; Owner: postgres
--

COPY public.stay (stay_id, guest_id, room_id, check_in_date, check_out_date, booking_id) FROM stdin;
1	2	2	2026-05-22	\N	\N
3	6	7	2026-05-20	\N	\N
4	7	10	2026-05-23	\N	\N
5	1	1	2026-05-10	2026-05-15	\N
6	3	5	2026-05-18	2026-05-20	\N
7	8	6	2026-04-01	2026-04-10	\N
2	5	4	2026-05-24	\N	2
\.


--
-- Name: booking_booking_id_seq; Type: SEQUENCE SET; Schema: public; Owner: postgres
--

SELECT pg_catalog.setval('public.booking_booking_id_seq', 5, true);


--
-- Name: category_category_id_seq; Type: SEQUENCE SET; Schema: public; Owner: postgres
--

SELECT pg_catalog.setval('public.category_category_id_seq', 4, true);


--
-- Name: guest_guest_id_seq; Type: SEQUENCE SET; Schema: public; Owner: postgres
--

SELECT pg_catalog.setval('public.guest_guest_id_seq', 8, true);


--
-- Name: invoice_invoice_id_seq; Type: SEQUENCE SET; Schema: public; Owner: postgres
--

SELECT pg_catalog.setval('public.invoice_invoice_id_seq', 10, true);


--
-- Name: organization_org_id_seq; Type: SEQUENCE SET; Schema: public; Owner: postgres
--

SELECT pg_catalog.setval('public.organization_org_id_seq', 3, true);


--
-- Name: rendered_service_render_id_seq; Type: SEQUENCE SET; Schema: public; Owner: postgres
--

SELECT pg_catalog.setval('public.rendered_service_render_id_seq', 6, true);


--
-- Name: room_room_id_seq; Type: SEQUENCE SET; Schema: public; Owner: postgres
--

SELECT pg_catalog.setval('public.room_room_id_seq', 12, true);


--
-- Name: service_service_id_seq; Type: SEQUENCE SET; Schema: public; Owner: postgres
--

SELECT pg_catalog.setval('public.service_service_id_seq', 5, true);


--
-- Name: stay_stay_id_seq; Type: SEQUENCE SET; Schema: public; Owner: postgres
--

SELECT pg_catalog.setval('public.stay_stay_id_seq', 7, true);


--
-- Name: booking booking_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.booking
    ADD CONSTRAINT booking_pkey PRIMARY KEY (booking_id);


--
-- Name: category category_name_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.category
    ADD CONSTRAINT category_name_key UNIQUE (name);


--
-- Name: category category_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.category
    ADD CONSTRAINT category_pkey PRIMARY KEY (category_id);


--
-- Name: guest guest_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.guest
    ADD CONSTRAINT guest_pkey PRIMARY KEY (guest_id);


--
-- Name: invoice invoice_invoice_number_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.invoice
    ADD CONSTRAINT invoice_invoice_number_key UNIQUE (invoice_number);


--
-- Name: invoice invoice_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.invoice
    ADD CONSTRAINT invoice_pkey PRIMARY KEY (invoice_id);


--
-- Name: invoice invoice_stay_id_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.invoice
    ADD CONSTRAINT invoice_stay_id_key UNIQUE (stay_id);


--
-- Name: organization organization_inn_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.organization
    ADD CONSTRAINT organization_inn_key UNIQUE (inn);


--
-- Name: organization organization_name_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.organization
    ADD CONSTRAINT organization_name_key UNIQUE (name);


--
-- Name: organization organization_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.organization
    ADD CONSTRAINT organization_pkey PRIMARY KEY (org_id);


--
-- Name: rendered_service rendered_service_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.rendered_service
    ADD CONSTRAINT rendered_service_pkey PRIMARY KEY (render_id);


--
-- Name: room room_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.room
    ADD CONSTRAINT room_pkey PRIMARY KEY (room_id);


--
-- Name: room room_room_number_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.room
    ADD CONSTRAINT room_room_number_key UNIQUE (room_number);


--
-- Name: service service_name_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.service
    ADD CONSTRAINT service_name_key UNIQUE (name);


--
-- Name: service service_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.service
    ADD CONSTRAINT service_pkey PRIMARY KEY (service_id);


--
-- Name: stay stay_booking_id_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.stay
    ADD CONSTRAINT stay_booking_id_key UNIQUE (booking_id);


--
-- Name: stay stay_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.stay
    ADD CONSTRAINT stay_pkey PRIMARY KEY (stay_id);


--
-- Name: guest uq_guest_passport; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.guest
    ADD CONSTRAINT uq_guest_passport UNIQUE (passport_series, passport_number);


--
-- Name: idx_booking_dates; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_booking_dates ON public.booking USING btree (check_in_date, check_out_date);


--
-- Name: idx_booking_guest; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_booking_guest ON public.booking USING btree (guest_id);


--
-- Name: idx_booking_org; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_booking_org ON public.booking USING btree (org_id);


--
-- Name: idx_booking_room; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_booking_room ON public.booking USING btree (room_id);


--
-- Name: idx_booking_status; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_booking_status ON public.booking USING btree (status);


--
-- Name: idx_invoice_status; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_invoice_status ON public.invoice USING btree (payment_status);


--
-- Name: idx_invoice_stay; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_invoice_stay ON public.invoice USING btree (stay_id);


--
-- Name: idx_rendered_service; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_rendered_service ON public.rendered_service USING btree (service_id);


--
-- Name: idx_rendered_stay; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_rendered_stay ON public.rendered_service USING btree (stay_id);


--
-- Name: idx_room_category; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_room_category ON public.room USING btree (category_id);


--
-- Name: idx_room_status; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_room_status ON public.room USING btree (status);


--
-- Name: idx_stay_active; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_stay_active ON public.stay USING btree (check_out_date) WHERE (check_out_date IS NULL);


--
-- Name: idx_stay_dates; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_stay_dates ON public.stay USING btree (check_in_date, check_out_date);


--
-- Name: idx_stay_guest; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_stay_guest ON public.stay USING btree (guest_id);


--
-- Name: idx_stay_room; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_stay_room ON public.stay USING btree (room_id);


--
-- Name: booking booking_guest_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.booking
    ADD CONSTRAINT booking_guest_id_fkey FOREIGN KEY (guest_id) REFERENCES public.guest(guest_id) ON DELETE SET NULL;


--
-- Name: booking booking_org_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.booking
    ADD CONSTRAINT booking_org_id_fkey FOREIGN KEY (org_id) REFERENCES public.organization(org_id) ON DELETE SET NULL;


--
-- Name: booking booking_room_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.booking
    ADD CONSTRAINT booking_room_id_fkey FOREIGN KEY (room_id) REFERENCES public.room(room_id) ON DELETE RESTRICT;


--
-- Name: invoice invoice_stay_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.invoice
    ADD CONSTRAINT invoice_stay_id_fkey FOREIGN KEY (stay_id) REFERENCES public.stay(stay_id) ON DELETE CASCADE;


--
-- Name: rendered_service rendered_service_service_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.rendered_service
    ADD CONSTRAINT rendered_service_service_id_fkey FOREIGN KEY (service_id) REFERENCES public.service(service_id) ON DELETE RESTRICT;


--
-- Name: rendered_service rendered_service_stay_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.rendered_service
    ADD CONSTRAINT rendered_service_stay_id_fkey FOREIGN KEY (stay_id) REFERENCES public.stay(stay_id) ON DELETE CASCADE;


--
-- Name: room room_category_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.room
    ADD CONSTRAINT room_category_id_fkey FOREIGN KEY (category_id) REFERENCES public.category(category_id) ON DELETE RESTRICT;


--
-- Name: stay stay_booking_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.stay
    ADD CONSTRAINT stay_booking_id_fkey FOREIGN KEY (booking_id) REFERENCES public.booking(booking_id) ON DELETE SET NULL;


--
-- Name: stay stay_guest_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.stay
    ADD CONSTRAINT stay_guest_id_fkey FOREIGN KEY (guest_id) REFERENCES public.guest(guest_id) ON DELETE RESTRICT;


--
-- Name: stay stay_room_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.stay
    ADD CONSTRAINT stay_room_id_fkey FOREIGN KEY (room_id) REFERENCES public.room(room_id) ON DELETE RESTRICT;


--
-- Name: TABLE category; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.category TO admin_role;
GRANT SELECT,INSERT,UPDATE ON TABLE public.category TO booking_mgr_role;
GRANT SELECT ON TABLE public.category TO director_role;


--
-- Name: TABLE guest; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.guest TO admin_role;
GRANT SELECT,INSERT,UPDATE ON TABLE public.guest TO booking_mgr_role;
GRANT SELECT ON TABLE public.guest TO accountant_role;
GRANT SELECT ON TABLE public.guest TO director_role;


--
-- Name: TABLE room; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.room TO admin_role;
GRANT SELECT ON TABLE public.room TO director_role;


--
-- Name: TABLE stay; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.stay TO admin_role;
GRANT SELECT ON TABLE public.stay TO accountant_role;
GRANT SELECT ON TABLE public.stay TO director_role;


--
-- Name: TABLE archive_last_year; Type: ACL; Schema: public; Owner: postgres
--

GRANT SELECT ON TABLE public.archive_last_year TO director_role;


--
-- Name: TABLE booking; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.booking TO admin_role;
GRANT SELECT,INSERT,UPDATE ON TABLE public.booking TO booking_mgr_role;
GRANT SELECT ON TABLE public.booking TO director_role;


--
-- Name: TABLE current_guests; Type: ACL; Schema: public; Owner: postgres
--

GRANT SELECT ON TABLE public.current_guests TO director_role;


--
-- Name: TABLE invoice; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.invoice TO admin_role;
GRANT SELECT,UPDATE ON TABLE public.invoice TO accountant_role;
GRANT SELECT ON TABLE public.invoice TO director_role;


--
-- Name: TABLE organization; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.organization TO admin_role;
GRANT SELECT,INSERT,UPDATE ON TABLE public.organization TO booking_mgr_role;
GRANT SELECT ON TABLE public.organization TO director_role;


--
-- Name: TABLE rendered_service; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.rendered_service TO admin_role;
GRANT SELECT ON TABLE public.rendered_service TO accountant_role;
GRANT SELECT ON TABLE public.rendered_service TO director_role;


--
-- Name: TABLE service; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.service TO admin_role;
GRANT SELECT,UPDATE ON TABLE public.service TO accountant_role;
GRANT SELECT ON TABLE public.service TO director_role;


--
-- PostgreSQL database dump complete
--

\unrestrict T2Tf5B5Focul88PMLWklSuJujX4hb2whPJ9csVYl365xp7Jaf24o3Zg3QnrTfMW

