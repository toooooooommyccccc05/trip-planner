/** 當地日期，格式 YYYY-MM-DD */
export type DateStr = string;
/** 當地時間，格式 HH:mm */
export type TimeStr = string;
/** 從當天 00:00 起算的分鐘數；超過 1440 代表隔天凌晨 */
export type Minutes = number;

export interface LatLng {
  lat: number;
  lng: number;
}

export type TravelMode = "drive" | "transit";
export type Category = "restaurant" | "attraction" | "shopping";
export type MealSlot = "any" | "breakfast" | "lunch" | "dinner";

export interface Interval {
  open: Minutes;
  /** 跨午夜時大於 1440，例如 18:00–02:00 是 { open: 1080, close: 1560 } */
  close: Minutes;
}

/** google / manual 是可信來源；assumed 是沒有資料時的假設，永遠不會亮綠燈 */
export type HoursSource = "google" | "manual" | "mock" | "assumed";

export interface OpeningHours {
  source: HoursSource;
  /** 索引 0 = 週日 … 6 = 週六；空陣列 = 公休 */
  weekly: Interval[][];
  /** 特定日期的例外（Google currentOpeningHours，只涵蓋未來 7 天） */
  overrides?: Record<DateStr, Interval[]>;
  checkedAt?: string;
}

export type BusinessStatus = "operational" | "closed_temporarily" | "closed_permanently";

export interface Place {
  id: string;
  name: string;
  /** 店家原文名稱。名稱改成中文時，搜尋和導航用這個 */
  originalName?: string;
  city: string;
  category: Category;
  stayMin: number;
  slot: MealSlot;
  url: string;
  note: string;
  location: LatLng | null;
  address?: string;
  googlePlaceId?: string;
  mapsUrl?: string;
  hours: OpeningHours | null;
  businessStatus?: BusinessStatus;
  /** 最後點餐比打烊早幾分鐘 */
  lastOrderMin?: number;
  /** 指定只能排在這一天 */
  fixedDate?: DateStr;
  /** 已訂位的時間；要搭配 fixedDate */
  reservedTime?: TimeStr;
}

interface AnchorBase {
  id: string;
  label: string;
  location: LatLng | null;
  note: string;
}

export interface FlightAnchor extends AnchorBase {
  kind: "flight";
  direction: "arrive" | "depart";
  date: DateStr;
  time: TimeStr;
  /** 抵達：落地到離開機場；出發：最晚要提早多久到機場 */
  bufferMin: number;
}

export interface CarAnchor extends AnchorBase {
  kind: "car";
  action: "pickup" | "return";
  date: DateStr;
  time: TimeStr;
  /** 辦手續的時間 */
  bufferMin: number;
}

export interface HotelAnchor extends AnchorBase {
  kind: "hotel";
  checkInDate: DateStr;
  checkInTime: TimeStr;
  /** 最晚入住時間，選填 */
  checkInUntil?: TimeStr;
  checkOutDate: DateStr;
  checkOutTime: TimeStr;
}

export type Anchor = FlightAnchor | CarAnchor | HotelAnchor;

export interface Trip {
  version: 1;
  name: string;
  startDate: DateStr;
  endDate: DateStr;
  timezone: string;
  mode: TravelMode;
  dayStart: TimeStr;
  /** 早於 dayStart 時視為隔天凌晨 */
  dayEnd: TimeStr;
  /** 車程加成，例如 15 代表估算值再加 15% */
  travelBufferPct: number;
  anchors: Anchor[];
  places: Place[];
  /** 每天的順序，內容是地點 id 與固定行程的事件 id */
  plan: Record<DateStr, string[]>;
  closures: Record<string, ClosureCheck>;
  /** 人工確認，key 與 closures 相同 */
  confirmed: Record<string, boolean>;
}

export type ClosureStatus = "open" | "closed" | "suspected_closure" | "unknown";
export type Confidence = "high" | "medium" | "low";

export interface ClosureResult {
  status: ClosureStatus;
  summary: string;
  confidence: Confidence;
  sources: { title: string; url: string }[];
}

export interface ClosureCheck extends ClosureResult {
  origin: "gemini" | "mock" | "none";
  checkedAt: string;
  /** Google 規定要一起顯示的搜尋建議，只保留查詢字串 */
  queries?: string[];
}

export interface PlaceCheck {
  found: boolean;
  source: HoursSource | "none";
  location: LatLng | null;
  address?: string;
  googlePlaceId?: string;
  mapsUrl?: string;
  matchedName?: string;
  hours: OpeningHours | null;
  businessStatus?: BusinessStatus;
  message?: string;
}

export type TravelSource = "google" | "osrm" | "estimate" | "unknown";

export interface TravelTime {
  minutes: number;
  km: number;
  source: TravelSource;
}

/** 由座標查車程；沒有資料時由排程器自行估算 */
export type TravelLookup = (from: LatLng | null, to: LatLng | null) => TravelTime;

export type Light = "green" | "yellow" | "red";

export interface Capabilities {
  places: boolean;
  routes: boolean;
  gemini: boolean;
}
