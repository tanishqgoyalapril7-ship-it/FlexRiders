/**
 * Demonstration data used inside product mockups.
 * These are illustrative UI examples only — not real riders, brands or payments.
 */

export const demoPayments: {
  date: string;
  brand: string;
  amount: number;
  status: "PAID" | "PROCESSING";
  txn: string;
}[] = [
  { date: "24 Sep", brand: "Brand A", amount: 50, status: "PROCESSING", txn: "TXN123456790" },
  { date: "23 Sep", brand: "Brand A", amount: 50, status: "PAID", txn: "TXN123456789" },
  { date: "22 Sep", brand: "Brand A", amount: 50, status: "PAID", txn: "TXN123456731" },
  { date: "21 Sep", brand: "Brand A", amount: 50, status: "PAID", txn: "TXN123456702" },
  { date: "20 Sep", brand: "Brand A", amount: 50, status: "PAID", txn: "TXN123456655" },
];

export const inr = (n: number) =>
  "₹" + n.toLocaleString("en-IN", { maximumFractionDigits: 0 });

/** Campaign cards for the rider-app mockups (Near You / Opening Soon / My Areas mirror the app's real filters). */
export type DemoCampaign = {
  name: string;
  brand: string;
  k: string;
  distance: string;
  rate: number;
  slots: number;
  vehicles: string;
  filter: "near" | "soon" | "areas";
  opensIn?: string;
};

export const demoCampaigns: DemoCampaign[] = [
  { name: "Café Launch Week", brand: "Brand A", k: "A", distance: "1.2 km", rate: 50, slots: 6, vehicles: "Bike · Cycle", filter: "near" },
  { name: "Store Opening Drive", brand: "Brand B", k: "B", distance: "3.8 km", rate: 50, slots: 3, vehicles: "Auto · Three Wheeler", filter: "soon", opensIn: "18h" },
  { name: "Neighbourhood Promo", brand: "Brand C", k: "C", distance: "Working area", rate: 50, slots: 9, vehicles: "All vehicles", filter: "areas" },
];

export const demoStreak = { current: 6, longest: 11, rate: 50 };
