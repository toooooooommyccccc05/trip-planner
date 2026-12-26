import type { Place, Trip } from "@/types";
import { weeklyHours } from "./hours";

/**
 * 示範行程。餐廳都是虛構的（名稱開頭有「示範」），避免網站對真實店家亮出假的公休燈號；
 * 景點是真實地標，座標為大約位置。
 */
const base = { city: "沖繩", url: "", note: "", slot: "any" as const };

const places: Place[] = [
  {
    ...base, id: "p-tonkatsu", name: "示範豬排店", city: "那霸", category: "restaurant", stayMin: 60, slot: "lunch",
    location: { lat: 26.2165, lng: 127.676 }, note: "週一、週二公休，所以只能排週末",
    hours: { source: "mock", weekly: weeklyHours([["11:30", "14:00"], ["17:00", "20:30"]], [1, 2]) },
  },
  {
    ...base, id: "p-izakaya", name: "示範深夜居酒屋", city: "那霸", category: "restaurant", stayMin: 90, slot: "dinner",
    location: { lat: 26.2155, lng: 127.6823 }, lastOrderMin: 60, note: "營業到隔天 02:00",
    hours: { source: "mock", weekly: weeklyHours([["18:00", "02:00"]], [3]) },
  },
  {
    ...base, id: "p-kouri", name: "古宇利島", city: "今歸仁", category: "attraction", stayMin: 75,
    location: { lat: 26.7043, lng: 128.0181 },
    hours: { source: "mock", weekly: weeklyHours([["00:00", "00:00"]]) },
  },
  {
    ...base, id: "p-cafe", name: "示範海景咖啡", city: "今歸仁", category: "restaurant", stayMin: 45,
    location: { lat: 26.698, lng: 128.021 }, note: "週一公休",
    hours: { source: "mock", weekly: weeklyHours([["12:00", "17:00"]], [1]) },
  },
  {
    ...base, id: "p-seafood", name: "示範海鮮餐廳", city: "恩納", category: "restaurant", stayMin: 75, slot: "dinner",
    location: { lat: 26.4475, lng: 127.8077 },
    hours: { source: "mock", weekly: weeklyHours([["17:00", "21:00"]]) },
  },
  {
    ...base, id: "p-manza", name: "萬座毛", city: "恩納", category: "attraction", stayMin: 40,
    location: { lat: 26.505, lng: 127.8503 },
    hours: { source: "mock", weekly: weeklyHours([["08:00", "19:00"]]) },
  },
  {
    ...base, id: "p-zanpa", name: "殘波岬", city: "讀谷", category: "attraction", stayMin: 40,
    location: { lat: 26.4413, lng: 127.7128 }, note: "天黑前到，時段設到日落",
    hours: { source: "mock", weekly: weeklyHours([["08:00", "18:00"]]) },
  },
  {
    ...base, id: "p-mall", name: "示範購物中心", city: "北中城", category: "shopping", stayMin: 90,
    location: { lat: 26.3135, lng: 127.796 },
    hours: { source: "mock", weekly: weeklyHours([["10:00", "22:00"]]) },
  },
  {
    ...base, id: "p-chatan", name: "美國村", city: "北谷", category: "shopping", stayMin: 90,
    location: { lat: 26.3163, lng: 127.7575 },
    hours: { source: "mock", weekly: weeklyHours([["11:00", "21:00"]]) },
  },
  {
    ...base, id: "p-toast", name: "示範吐司專門店", city: "浦添", category: "restaurant", stayMin: 45, slot: "lunch",
    location: { lat: 26.2642, lng: 127.7162 }, note: "示範臨時公休：按「查核營業」後會建議改排別天",
    hours: { source: "mock", weekly: weeklyHours([["11:00", "17:00"]], [3]) },
  },
  {
    ...base, id: "p-senaga", name: "瀨長島", city: "豐見城", category: "attraction", stayMin: 60,
    location: { lat: 26.176, lng: 127.6415 },
    hours: { source: "mock", weekly: weeklyHours([["00:00", "00:00"]]) },
  },
];

export const SAMPLE_TRIP: Trip = {
  version: 1,
  name: "示範：沖繩四天自駕",
  startDate: "2027-03-06",
  endDate: "2027-03-09",
  timezone: "Asia/Tokyo",
  mode: "drive",
  dayStart: "09:00",
  dayEnd: "21:30",
  travelBufferPct: 15,
  anchors: [
    { id: "a-arrive", kind: "flight", direction: "arrive", label: "抵達那霸機場", date: "2027-03-06", time: "15:30", bufferMin: 60, location: { lat: 26.2107, lng: 127.652 }, note: "" },
    { id: "a-hotel1", kind: "hotel", label: "那霸市區飯店", checkInDate: "2027-03-06", checkInTime: "15:00", checkInUntil: "00:00", checkOutDate: "2027-03-07", checkOutTime: "11:00", location: { lat: 26.2234, lng: 127.6827 }, note: "" },
    { id: "a-pickup", kind: "car", action: "pickup", label: "機場旁租車營業所", date: "2027-03-07", time: "10:00", bufferMin: 30, location: { lat: 26.1673, lng: 127.6587 }, note: "" },
    { id: "a-hotel2", kind: "hotel", label: "金武町飯店", checkInDate: "2027-03-07", checkInTime: "15:00", checkInUntil: "21:00", checkOutDate: "2027-03-09", checkOutTime: "10:00", location: { lat: 26.4535, lng: 127.9405 }, note: "" },
    { id: "a-return", kind: "car", action: "return", label: "機場旁租車營業所", date: "2027-03-09", time: "18:00", bufferMin: 20, location: { lat: 26.1673, lng: 127.6587 }, note: "" },
    { id: "a-depart", kind: "flight", direction: "depart", label: "那霸機場起飛", date: "2027-03-09", time: "21:00", bufferMin: 120, location: { lat: 26.2107, lng: 127.652 }, note: "" },
  ],
  places,
  plan: {
    "2027-03-06": ["a-arrive", "p-senaga", "p-izakaya"],
    "2027-03-07": ["a-pickup", "p-tonkatsu", "p-kouri", "p-cafe"],
    "2027-03-08": ["p-manza", "p-zanpa", "p-seafood"],
    "2027-03-09": ["p-mall", "p-chatan", "p-toast", "a-return", "a-depart"],
  },
  closures: {},
  confirmed: {},
};

export function emptyTrip(today: string): Trip {
  return { ...SAMPLE_TRIP, name: "我的旅程", startDate: today, endDate: today, anchors: [], places: [], plan: {}, closures: {}, confirmed: {} };
}
